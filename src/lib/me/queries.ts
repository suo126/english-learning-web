import { and, desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { attempts, vocabEntries, wrongQuestions } from "@/lib/db/schema";
import { listPaperSummaries } from "@/lib/papers/loader";
import { computeStudyStats } from "@/lib/scoring/stats";
import { isVocabDue } from "@/lib/vocab/sm2";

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

/**
 * Aggregates personal overview stats, due review counts, continue-practicing
 * pointer, and the 20 most recent attempts for a user.
 */
export async function getUserOverviewData(userId: string) {
  const db = await ensureDbReady();
  const [userAttempts, userWrongs, userVocab] = await Promise.all([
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

  const papers = listPaperSummaries();
  const defaultPaperId = papers[0]?.id ?? "sample-cet4";
  const fullStats = await computeStudyStats(
    userAttempts,
    userWrongs,
    userVocab,
    defaultPaperId
  );

  const now = new Date();
  const dueWrong = userWrongs.filter(
    (w) => w.status === "unresolved" && isDueTimestamp(w.nextReviewAt, now)
  ).length;
  const dueVocab = userVocab.filter(
    (v) => v.mastered === 0 && isVocabDue(v, now)
  ).length;

  const latest = userAttempts[0] ?? null;

  return {
    stats: {
      totalAttempts: fullStats.totalAttempts,
      totalUnresolvedWrongs: fullStats.totalUnresolvedWrongs,
      totalVocab: fullStats.totalVocab,
      masteredVocab: fullStats.masteredVocab,
      practicedPapersCount: fullStats.practicedPapersCount,
    },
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
