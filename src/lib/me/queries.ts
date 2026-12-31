import { and, desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import {
  attempts,
  users,
  vocabEntries,
  wrongQuestions,
  type AttemptRow,
  type VocabEntryRow,
  type WrongQuestionRow,
} from "@/lib/db/schema";
import { listPaperSummaries } from "@/lib/papers/loader";
import { computeStudyStats } from "@/lib/scoring/stats";
import { isVocabDue } from "@/lib/vocab/sm2";

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** Formats a Date or ISO string into a YYYY-MM-DD key in Asia/Shanghai (UTC+8). */
export function toBeijingDateKey(input: string | Date): string | null {
  const ms = typeof input === "string" ? Date.parse(input) : input.getTime();
  if (Number.isNaN(ms)) return null;
  const shifted = new Date(ms + BEIJING_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Computes consecutive study streak days (UTC+8) and active date keys within
 * the trailing 28-day window.
 */
export function computeActivitySummary(
  timestamps: Array<string | null | undefined>,
  now: Date = new Date()
): {
  streakDays: number;
  todayActive: boolean;
  recentActivityDates: string[];
} {
  const activeSet = new Set<string>();
  for (const ts of timestamps) {
    if (!ts) continue;
    const key = toBeijingDateKey(ts);
    if (key) activeSet.add(key);
  }

  const todayMs = now.getTime();
  const todayKey = toBeijingDateKey(now);
  const todayActive = todayKey ? activeSet.has(todayKey) : false;

  // Streak counts backwards from today if active today, otherwise from yesterday
  let streakDays = 0;
  let offset = todayActive ? 0 : 1;
  while (offset < 3650) {
    const key = toBeijingDateKey(new Date(todayMs - offset * ONE_DAY_MS));
    if (key && activeSet.has(key)) {
      streakDays += 1;
      offset += 1;
    } else {
      break;
    }
  }

  const recentActivityDates: string[] = [];
  for (let i = 27; i >= 0; i -= 1) {
    const key = toBeijingDateKey(new Date(todayMs - i * ONE_DAY_MS));
    if (key && activeSet.has(key)) {
      recentActivityDates.push(key);
    }
  }

  return { streakDays, todayActive, recentActivityDates };
}

function isDueTimestamp(
  nextReviewAt: string | null | undefined,
  now: Date
): boolean {
  if (!nextReviewAt) return true;
  const dueMs = Date.parse(nextReviewAt);
  if (Number.isNaN(dueMs)) return true;
  return dueMs <= now.getTime();
}

/**
 * Queries a user's recent attempts and wrong questions for a specific paper.
 * Shared by `/api/papers/[paperId]` and `/api/me/paper` so both stay in sync.
 */
export async function getUserPaperProgress(userId: string, paperId: string) {
  const db = await ensureDbReady();
  const [recentAttempts, paperWrongs] = await Promise.all([
    db
      .select()
      .from(attempts)
      .where(and(eq(attempts.userId, userId), eq(attempts.paperId, paperId)))
      .orderBy(desc(attempts.submittedAt))
      .limit(20),
    db
      .select({
        id: wrongQuestions.id,
        questionId: wrongQuestions.questionId,
        unitId: wrongQuestions.unitId,
        status: wrongQuestions.status,
        errorTags: wrongQuestions.errorTags,
      })
      .from(wrongQuestions)
      .where(
        and(
          eq(wrongQuestions.userId, userId),
          eq(wrongQuestions.paperId, paperId)
        )
      ),
  ]);

  return {
    recentAttempts,
    paperWrongs,
    unresolvedWrongs: paperWrongs.filter((w) => w.status === "unresolved"),
  };
}

export interface OverviewProfileRow {
  targetExamDate: string | null;
  displayName: string | null;
}

/**
 * Pure (DB-free) overview payload builder shared by authenticated and anonymous
 * overview paths so both shapes stay strictly identical.
 */
export async function buildOverviewPayload(params: {
  profileRow: OverviewProfileRow | null;
  userAttempts: AttemptRow[];
  userWrongs: WrongQuestionRow[];
  userVocab: VocabEntryRow[];
  now?: Date;
}) {
  const {
    profileRow,
    userAttempts,
    userWrongs,
    userVocab,
    now = new Date(),
  } = params;

  const papers = listPaperSummaries();
  const defaultPaperId = papers[0]?.id ?? "sample-cet4";
  const fullStats = await computeStudyStats(
    userAttempts,
    userWrongs,
    userVocab,
    defaultPaperId
  );

  const dueWrong = userWrongs.filter(
    (w) => w.status === "unresolved" && isDueTimestamp(w.nextReviewAt, now)
  ).length;
  const dueVocab = userVocab.filter(
    (v) => v.mastered === 0 && isVocabDue(v, now)
  ).length;

  const activityTimestamps: Array<string | null | undefined> = [
    ...userAttempts.map((a) => a.submittedAt),
    ...userVocab.map((v) => v.updatedAt),
    ...userWrongs.map((w) => w.lastAnsweredAt ?? w.updatedAt),
  ];
  const activity = computeActivitySummary(activityTimestamps, now);
  const latest = userAttempts[0] ?? null;

  return {
    profile: {
      targetExamDate: profileRow?.targetExamDate ?? null,
      displayName: profileRow?.displayName ?? null,
    },
    stats: {
      totalAttempts: fullStats.totalAttempts,
      totalUnresolvedWrongs: fullStats.totalUnresolvedWrongs,
      totalVocab: fullStats.totalVocab,
      masteredVocab: fullStats.masteredVocab,
      practicedPapersCount: fullStats.practicedPapersCount,
    },
    streakDays: activity.streakDays,
    todayActive: activity.todayActive,
    recentActivityDates: activity.recentActivityDates,
    weakestCategory: fullStats.weakestCategory
      ? {
          key: fullStats.weakestCategory.key,
          label: fullStats.weakestCategory.label,
          accuracyPercent: fullStats.weakestCategory.accuracyPercent,
          unresolvedWrongs: fullStats.weakestCategory.unresolvedWrongs,
        }
      : null,
    recommendedPracticeHref: fullStats.recommendedPracticeHref,
    recommendedPracticeLabel: fullStats.recommendedPracticeLabel,
    continue: latest
      ? {
          paperId: latest.paperId,
          scope: latest.scope,
          mode: latest.mode,
          updatedAt: latest.submittedAt,
        }
      : null,
    dueWrong,
    dueVocab,
    recent: userAttempts.slice(0, 20).map((a) => ({
      paperId: a.paperId,
      scope: a.scope,
      objectiveCorrect: a.objectiveCorrect,
      objectiveTotal: a.objectiveTotal,
      submittedAt: a.submittedAt,
      estimatedScore: a.estimatedScore,
    })),
  };
}

/**
 * Returns the empty overview shape for an anonymous visitor without touching DB.
 */
export async function getAnonymousOverviewData() {
  return buildOverviewPayload({
    profileRow: null,
    userAttempts: [],
    userWrongs: [],
    userVocab: [],
  });
}

/**
 * Aggregates personal overview stats, due review counts, continue-practicing
 * pointer, and the 20 most recent attempts for a user.
 */
export async function getUserOverviewData(userId: string) {
  const db = await ensureDbReady();
  const [userRows, userAttempts, userWrongs, userVocab] = await Promise.all([
    db
      .select({
        targetExamDate: users.targetExamDate,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select()
      .from(attempts)
      .where(eq(attempts.userId, userId))
      .orderBy(desc(attempts.submittedAt)),
    db
      .select()
      .from(wrongQuestions)
      .where(eq(wrongQuestions.userId, userId)),
    db
      .select()
      .from(vocabEntries)
      .where(eq(vocabEntries.userId, userId)),
  ]);

  return buildOverviewPayload({
    profileRow: userRows[0] ?? null,
    userAttempts,
    userWrongs,
    userVocab,
  });
}
