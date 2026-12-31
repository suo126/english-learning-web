import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { applySessionCookies, peekIdentity, resolveIdentity } from "@/lib/auth/session";
import { ensureDbReady, getClient } from "@/lib/db";
import { attempts, subjectiveGrades, wrongQuestions } from "@/lib/db/schema";
import { verifySameOrigin } from "@/lib/http/origin";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import { getCachedPaperContentHash, loadPaperById } from "@/lib/papers/loader";
import type { Paper } from "@/lib/schema/paper";
import { gradeObjectiveSubmission } from "@/lib/scoring/cet4";
import {
  analyzeTranslationOffline,
  analyzeWritingOffline,
} from "@/lib/scoring/subjective";
import { computeSubjectiveTextHash } from "@/lib/scoring/subjective-hash";

export const dynamic = "force-dynamic";

const SubmitAttemptSchema = z.object({
  paperId: z.string().min(1).max(100),
  scope: z.string().max(100).default("full"),
  mode: z.enum(["practice", "exam"]).default("practice"),
  answers: z.record(z.string().max(64), z.string().max(64)).default({}),
  eliminated: z.record(z.string().max(64), z.array(z.string().max(16)).max(16)).default({}),
  subjective: z
    .object({
      writingText: z.string().max(20_000).optional(),
      translationText: z.string().max(20_000).optional(),
    })
    .optional(),
  skippedParts: z
    .array(z.enum(["listening", "writing", "translation"]))
    .optional()
    .default([]),
  durationSec: z.number().int().nonnegative().max(86_400).default(0),
});

/** Duplicate identical submissions inside this window collapse into one attempt. */
const DEDUPE_WINDOW_MS = 60_000;

interface BankedClozeDuplicate {
  unitId: string;
  unitLabel: string;
  letter: string;
  questionNumbers: number[];
}

function findBankedClozeDuplicates(
  paper: Paper,
  scopedAnswers: Record<string, string>,
  scopedQuestionIds: Set<string>
): BankedClozeDuplicate[] {
  const duplicates: BankedClozeDuplicate[] = [];
  for (const unit of paper.parts.reading?.units ?? []) {
    if (unit.type !== "banked_cloze") continue;
    const byLetter = new Map<string, number[]>();
    for (const question of unit.questions) {
      if (!scopedQuestionIds.has(question.id)) continue;
      const answer = scopedAnswers[question.id]?.trim().toUpperCase() ?? "";
      if (!answer) continue;
      const numbers = byLetter.get(answer) ?? [];
      numbers.push(question.number);
      byLetter.set(answer, numbers);
    }
    for (const [letter, questionNumbers] of byLetter) {
      if (questionNumbers.length > 1) {
        duplicates.push({
          unitId: unit.id,
          unitLabel: `${unit.sectionLabel} · ${unit.title}`,
          letter,
          questionNumbers: questionNumbers.sort((a, b) => a - b),
        });
      }
    }
  }
  return duplicates;
}

function normalizeAnswerMap(map: Record<string, string> | undefined): string {
  if (!map) return "";
  return Object.keys(map)
    .sort()
    .map((key) => `${key}=${map[key]}`)
    .join("&");
}

function isSameAnswerPayload(
  storedJson: string | null,
  next: {
    objective: Record<string, string>;
    subjective: { writingText?: string; translationText?: string };
    skippedParts: string[];
  }
): boolean {
  if (!storedJson) return false;
  try {
    const prev = JSON.parse(storedJson) as {
      objective?: Record<string, string>;
      subjective?: { writingText?: string; translationText?: string };
      metadata?: { skippedParts?: string[] };
    };
    if (normalizeAnswerMap(prev.objective) !== normalizeAnswerMap(next.objective)) {
      return false;
    }
    if (
      (prev.subjective?.writingText ?? "") !== (next.subjective.writingText ?? "")
    ) {
      return false;
    }
    if (
      (prev.subjective?.translationText ?? "") !==
      (next.subjective.translationText ?? "")
    ) {
      return false;
    }
    const prevSkipped = [...(prev.metadata?.skippedParts ?? [])].sort().join(",");
    const nextSkipped = [...next.skippedParts].sort().join(",");
    return prevSkipped === nextSkipped;
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const identity = await peekIdentity(req);
  if (!identity) {
    return NextResponse.json(
      { attempts: [] },
      { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
    );
  }
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId");
  const db = await ensureDbReady();

  const rows = paperId
    ? await db
        .select()
        .from(attempts)
        .where(
          and(
            eq(attempts.userId, identity.userId),
            eq(attempts.paperId, paperId)
          )
        )
        .orderBy(desc(attempts.submittedAt))
        .limit(20)
    : await db
        .select()
        .from(attempts)
        .where(eq(attempts.userId, identity.userId))
        .orderBy(desc(attempts.submittedAt))
        .limit(30);

  return NextResponse.json(
    { attempts: rows },
    { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;
  const identity = await resolveIdentity(req);
  const body = await req.json().catch(() => null);
  const parsed = SubmitAttemptSchema.safeParse(body);
  if (!parsed.success) {
    return applySessionCookies(
      NextResponse.json(
        { error: "提交数据不完整或格式不正确，请刷新页面后重试。", details: parsed.error.issues },
        { status: 400 }
      ),
      identity
    );
  }

  const {
    paperId,
    scope,
    mode,
    answers,
    eliminated,
    subjective,
    skippedParts,
    durationSec,
  } = parsed.data;

  const paper = await loadPaperById(paperId);
  if (!paper) {
    return applySessionCookies(
      NextResponse.json({ error: "未找到该试卷，请刷新页面后重试。" }, { status: 404 }),
      identity
    );
  }

  const validUnitIds = new Set<string>([
    ...(paper.parts.listening?.units.map((u) => u.id) ?? []),
    ...(paper.parts.reading?.units.map((u) => u.id) ?? []),
  ]);
  const isValidScope =
    scope === "full" ||
    (scope === "listening" && (paper.parts.listening?.units.length ?? 0) > 0) ||
    (scope === "reading" && (paper.parts.reading?.units.length ?? 0) > 0) ||
    (scope === "writing" && Boolean(paper.parts.writing)) ||
    (scope === "translation" && Boolean(paper.parts.translation)) ||
    validUnitIds.has(scope);
  if (!isValidScope) {
    return applySessionCookies(
      NextResponse.json(
        { error: "本次提交范围无效：该模块或篇目不存在，请刷新页面后重试。" },
        { status: 400 }
      ),
      identity
    );
  }

  const effectiveSkippedParts =
    scope === "full" ? Array.from(new Set(skippedParts)) : [];

  const report = gradeObjectiveSubmission(paper, answers, scope, {
    skippedParts: effectiveSkippedParts,
    subjective,
  });
  const scopedQuestionIds = new Set(report.items.map((item) => item.questionId));
  const scopedObjectiveAnswers: Record<string, string> = {};
  for (const [qId, val] of Object.entries(answers)) {
    if (scopedQuestionIds.has(qId) && val.trim().length > 0) {
      scopedObjectiveAnswers[qId] = val.trim().toUpperCase();
    }
  }

  // Issue #38-5: a word-bank letter may only fill one blank. Detect duplicates
  // server-side and explain exactly which letters / questions clash.
  const bankedClozeDuplicates = findBankedClozeDuplicates(
    paper,
    scopedObjectiveAnswers,
    scopedQuestionIds
  );
  if (bankedClozeDuplicates.length > 0) {
    const summary = bankedClozeDuplicates
      .map(
        (dup) =>
          `字母 ${dup.letter} 同时用在了第 ${dup.questionNumbers.join("、")} 题（${dup.unitLabel}）`
      )
      .join("；");
    return applySessionCookies(
      NextResponse.json(
        {
          error: `选词填空存在重复填词：${summary}。每个字母只能使用一次，请修改后再交卷。`,
          code: "BANKED_CLOZE_DUPLICATE",
          duplicates: bankedClozeDuplicates,
        },
        { status: 400 }
      ),
      identity
    );
  }

  const allowsSubjectiveOnly =
    scope === "full" || scope === "writing" || scope === "translation";
  const hasSubjectiveText = Boolean(
    (scope === "writing"
      ? subjective?.writingText?.trim()
      : scope === "translation"
        ? subjective?.translationText?.trim()
        : subjective?.writingText?.trim() || subjective?.translationText?.trim())
  );
  if (
    Object.keys(scopedObjectiveAnswers).length === 0 &&
    (!allowsSubjectiveOnly || !hasSubjectiveText)
  ) {
    return applySessionCookies(
      NextResponse.json(
        {
          error:
            scope === "full"
              ? "本次提交没有任何有效作答：客观题全部为空，也没有写作或翻译文本。请至少作答 1 题后再交卷。"
              : "本篇还没有作答任何题目，无法提交判分。请至少作答 1 题后再交卷。",
        },
        { status: 400 }
      ),
      identity
    );
  }

  const now = new Date().toISOString();
  let attemptId: string = crypto.randomUUID();
  const db = await ensureDbReady();

  // Enrich full-paper report with actual subjective (writing / translation) scores
  // from cached AI grades when available, falling back to offline CET-4 rule scoring.
  if (scope === "full") {
    const resolveSubjectiveScore = async (
      kind: "writing" | "translation",
      rawText: string | undefined
    ): Promise<{ score106: number; source: "ai" | "offline" } | null> => {
      const trimmed = rawText?.trim() ?? "";
      if (trimmed.length < 15) return null;
      const section =
        kind === "writing" ? paper.parts.writing : paper.parts.translation;
      if (!section) return null;

      const textHash = computeSubjectiveTextHash(paperId, kind, trimmed);
      const cached = await db
        .select({
          score106: subjectiveGrades.score106,
          source: subjectiveGrades.source,
        })
        .from(subjectiveGrades)
        .where(
          and(
            eq(subjectiveGrades.userId, identity.userId),
            eq(subjectiveGrades.paperId, paperId),
            eq(subjectiveGrades.kind, kind),
            eq(subjectiveGrades.textHash, textHash)
          )
        )
        .limit(1);

      if (cached[0]) {
        return {
          score106: Number(cached[0].score106.toFixed(1)),
          source: cached[0].source === "ai" ? "ai" : "offline",
        };
      }

      const offline =
        kind === "writing"
          ? analyzeWritingOffline(paper.parts.writing!, trimmed)
          : analyzeTranslationOffline(paper.parts.translation!, trimmed);
      return { score106: offline.score106, source: "offline" };
    };

    const [writingGrade, translationGrade] = await Promise.all([
      resolveSubjectiveScore("writing", subjective?.writingText),
      resolveSubjectiveScore("translation", subjective?.translationText),
    ]);

    if (writingGrade) {
      report.writingScore106 = writingGrade.score106;
      report.writingScoreSource = writingGrade.source;
    }
    if (translationGrade) {
      report.translationScore106 = translationGrade.score106;
      report.translationScoreSource = translationGrade.source;
    }
    if (
      (writingGrade || translationGrade) &&
      (report.listeningScore248 !== null || report.readingScore248 !== null)
    ) {
      report.combinedTotal710 = Math.round(
        (report.listeningScore248 ?? 0) +
          (report.readingScore248 ?? 0) +
          (writingGrade?.score106 ?? 0) +
          (translationGrade?.score106 ?? 0)
      );
    }
  }

  const answersPayload = {
    objective: scopedObjectiveAnswers,
    subjective: subjective ?? {},
    metadata: {
      skippedParts: report.skippedParts,
      missingParts: report.missingParts,
    },
  };
  const answersJson = JSON.stringify(answersPayload);

  // Issue #39-4: double-click / retry submits with identical answers inside a
  // short window overwrite the most recent same-source attempt instead of
  // creating a duplicate record.
  const recent = await db
    .select()
    .from(attempts)
    .where(
      and(
        eq(attempts.userId, identity.userId),
        eq(attempts.paperId, paperId),
        eq(attempts.scope, scope)
      )
    )
    .orderBy(desc(attempts.submittedAt))
    .limit(1);

  const recentSubmittedAtMs = recent[0] ? Date.parse(recent[0].submittedAt) : NaN;
  const isDuplicate =
    recent.length > 0 &&
    Number.isFinite(recentSubmittedAtMs) &&
    Date.now() - recentSubmittedAtMs <= DEDUPE_WINDOW_MS &&
    isSameAnswerPayload(recent[0].answersJson, {
      objective: scopedObjectiveAnswers,
      subjective: subjective ?? {},
      skippedParts: report.skippedParts,
    });

  const hasCompleteFourPartsScore =
    report.realMaxScore === 710 &&
    report.listeningScore248 !== null &&
    report.readingScore248 !== null &&
    report.writingScore106 != null &&
    report.translationScore106 != null &&
    report.combinedTotal710 != null;

  const hasAnsweredObjective = Object.keys(scopedObjectiveAnswers).length > 0;
  const estimatedScore =
    report.isFullPaperAttempt && report.objectiveTotal > 0 && hasAnsweredObjective
      ? hasCompleteFourPartsScore
        ? report.combinedTotal710!
        : report.realMaxScore === 710
          ? report.projectedTotal710
          : report.projectedRealMaxScore
      : null;

  const paperHash = getCachedPaperContentHash(paperId, paper);

  if (isDuplicate) {
    attemptId = recent[0].id;
    await db
      .update(attempts)
      .set({
        mode,
        paperHash,
        answersJson,
        eliminatedJson: JSON.stringify(eliminated),
        objectiveCorrect: report.objectiveCorrect,
        objectiveTotal: report.objectiveTotal,
        estimatedScore,
        durationSec,
        submittedAt: now,
      })
      .where(
        and(
          eq(attempts.id, recent[0].id),
          eq(attempts.userId, identity.userId)
        )
      );
  } else {
    // Load existing wrong questions for this user + paper once, then apply
    // attempt insert + all wrong_questions upserts in a single atomic batch.
    const answeredItems = report.items.filter((item) => item.userAnswer !== "未答");
    const existingRows =
      answeredItems.length > 0
        ? await db
            .select({
              id: wrongQuestions.id,
              questionId: wrongQuestions.questionId,
              wrongCount: wrongQuestions.wrongCount,
              correctStreak: wrongQuestions.correctStreak,
              status: wrongQuestions.status,
            })
            .from(wrongQuestions)
            .where(
              and(
                eq(wrongQuestions.userId, identity.userId),
                eq(wrongQuestions.paperId, paperId)
              )
            )
        : [];
    const existingByQId = new Map(existingRows.map((row) => [row.questionId, row]));

    const batchStmts: Array<{ sql: string; args: (string | number | null)[] }> = [
      {
        sql: `INSERT INTO attempts (id, user_id, paper_id, paper_hash, scope, mode, answers_json, eliminated_json, objective_correct, objective_total, estimated_score, duration_sec, submitted_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          attemptId,
          identity.userId,
          paperId,
          paperHash,
          scope,
          mode,
          answersJson,
          JSON.stringify(eliminated),
          report.objectiveCorrect,
          report.objectiveTotal,
          estimatedScore,
          durationSec,
          now,
        ],
      },
    ];

    for (const item of answeredItems) {
      const existing = existingByQId.get(item.questionId);
      if (!item.isCorrect) {
        if (existing) {
          batchStmts.push({
            sql: `UPDATE wrong_questions
                  SET user_answer = ?, wrong_count = ?, correct_streak = 0, status = 'unresolved', last_answered_at = ?, updated_at = ?
                  WHERE id = ? AND user_id = ?`,
            args: [
              item.userAnswer,
              existing.wrongCount + 1,
              now,
              now,
              existing.id,
              identity.userId,
            ],
          });
        } else {
          batchStmts.push({
            sql: `INSERT INTO wrong_questions (user_id, paper_id, paper_title, unit_id, unit_title, part_type, question_id, question_number, prompt_snapshot, user_answer, correct_answer, wrong_count, correct_streak, status, last_answered_at, note, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'unresolved', ?, '', ?)
                  ON CONFLICT(user_id, paper_id, question_id) DO UPDATE SET
                    user_answer = excluded.user_answer,
                    wrong_count = wrong_questions.wrong_count + 1,
                    correct_streak = 0,
                    status = 'unresolved',
                    last_answered_at = excluded.last_answered_at,
                    updated_at = excluded.updated_at`,
            args: [
              identity.userId,
              paperId,
              paper.title,
              item.unitId,
              item.unitTitle,
              item.partType,
              item.questionId,
              item.questionNumber,
              item.promptSnapshot,
              item.userAnswer,
              item.correctAnswer,
              now,
              now,
            ],
          });
        }
      } else if (existing && existing.status !== "resolved") {
        batchStmts.push({
          sql: `UPDATE wrong_questions
                SET status = 'resolved', correct_streak = ?, last_answered_at = ?, updated_at = ?
                WHERE id = ? AND user_id = ?`,
          args: [
            existing.correctStreak + 1,
            now,
            now,
            existing.id,
            identity.userId,
          ],
        });
      }
    }

    await getClient().batch(batchStmts, "write");
  }

  return applySessionCookies(
    NextResponse.json({
      attemptId,
      submittedAt: now,
      deduplicated: isDuplicate,
      metadata: {
        skippedParts: report.skippedParts,
        missingParts: report.missingParts,
      },
      report,
    }),
    identity
  );
}
