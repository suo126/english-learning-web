import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { applyGuestCookie, resolveGuestSession } from "@/lib/auth/guest";
import { ensureDbReady } from "@/lib/db";
import { attempts, wrongQuestions } from "@/lib/db/schema";
import { loadPaperById } from "@/lib/papers/loader";
import { gradeObjectiveSubmission } from "@/lib/scoring/cet4";

export const dynamic = "force-dynamic";

const SubmitAttemptSchema = z.object({
  paperId: z.string().min(1),
  scope: z.string().default("full"),
  mode: z.enum(["practice", "exam"]).default("practice"),
  answers: z.record(z.string(), z.string()).default({}),
  eliminated: z.record(z.string(), z.array(z.string())).default({}),
  subjective: z
    .object({
      writingText: z.string().optional(),
      translationText: z.string().optional(),
    })
    .optional(),
  skippedParts: z.array(z.enum(["listening"])).optional().default([]),
  durationSec: z.number().int().nonnegative().default(0),
});

export async function GET(req: Request) {
  const session = await resolveGuestSession(req);
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId");
  const db = await ensureDbReady();

  const rows = paperId
    ? await db
        .select()
        .from(attempts)
        .where(
          and(
            eq(attempts.userId, session.userId),
            eq(attempts.paperId, paperId)
          )
        )
        .orderBy(desc(attempts.submittedAt))
        .limit(20)
    : await db
        .select()
        .from(attempts)
        .where(eq(attempts.userId, session.userId))
        .orderBy(desc(attempts.submittedAt))
        .limit(30);

  return applyGuestCookie(NextResponse.json({ attempts: rows }), session);
}

export async function POST(req: Request) {
  const session = await resolveGuestSession(req);
  const body = await req.json().catch(() => null);
  const parsed = SubmitAttemptSchema.safeParse(body);
  if (!parsed.success) {
    return applyGuestCookie(
      NextResponse.json(
        { error: "Invalid submission payload", details: parsed.error.issues },
        { status: 400 }
      ),
      session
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

  const paper = loadPaperById(paperId);
  if (!paper) {
    return applyGuestCookie(
      NextResponse.json({ error: "Paper not found" }, { status: 404 }),
      session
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
    validUnitIds.has(scope);
  if (!isValidScope) {
    return applyGuestCookie(
      NextResponse.json({ error: "Invalid scope" }, { status: 400 }),
      session
    );
  }

  const effectiveSkippedParts =
    scope === "full" ? Array.from(new Set(skippedParts)) : [];

  const report = gradeObjectiveSubmission(paper, answers, scope, {
    skippedParts: effectiveSkippedParts,
  });
  const scopedQuestionIds = new Set(report.items.map((item) => item.questionId));
  const scopedObjectiveAnswers: Record<string, string> = {};
  for (const [qId, val] of Object.entries(answers)) {
    if (scopedQuestionIds.has(qId) && val.trim().length > 0) {
      scopedObjectiveAnswers[qId] = val.trim().toUpperCase();
    }
  }

  const hasSubjectiveText = Boolean(
    subjective?.writingText?.trim() || subjective?.translationText?.trim()
  );
  if (Object.keys(scopedObjectiveAnswers).length === 0 && !hasSubjectiveText) {
    return applyGuestCookie(
      NextResponse.json(
        { error: "No valid answers submitted for selected scope" },
        { status: 400 }
      ),
      session
    );
  }

  const now = new Date().toISOString();
  const attemptId = crypto.randomUUID();
  const db = await ensureDbReady();

  await db.insert(attempts).values({
    id: attemptId,
    userId: session.userId,
    paperId,
    scope,
    mode,
    answersJson: JSON.stringify({
      objective: scopedObjectiveAnswers,
      subjective: subjective ?? {},
      ...(effectiveSkippedParts.length > 0
        ? { metadata: { skippedParts: effectiveSkippedParts } }
        : {}),
    }),
    eliminatedJson: JSON.stringify(eliminated),
    objectiveCorrect: report.objectiveCorrect,
    objectiveTotal: report.objectiveTotal,
    estimatedScore:
      report.isFullPaperAttempt && report.objectiveTotal > 0
        ? report.projectedTotal710
        : null,
    durationSec,
    submittedAt: now,
  });

  // Sync wrong questions scoped strictly to current user
  for (const item of report.items) {
    if (item.userAnswer === "未答") {
      continue;
    }

    const existing = await db
      .select()
      .from(wrongQuestions)
      .where(
        and(
          eq(wrongQuestions.userId, session.userId),
          eq(wrongQuestions.paperId, paperId),
          eq(wrongQuestions.questionId, item.questionId)
        )
      )
      .limit(1);

    if (!item.isCorrect) {
      if (existing.length > 0) {
        await db
          .update(wrongQuestions)
          .set({
            userAnswer: item.userAnswer,
            wrongCount: existing[0].wrongCount + 1,
            correctStreak: 0,
            status: "unresolved",
            lastAnsweredAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(wrongQuestions.id, existing[0].id),
              eq(wrongQuestions.userId, session.userId)
            )
          );
      } else {
        await db.insert(wrongQuestions).values({
          userId: session.userId,
          paperId,
          paperTitle: paper.title,
          unitId: item.unitId,
          unitTitle: item.unitTitle,
          partType: item.partType,
          questionId: item.questionId,
          questionNumber: item.questionNumber,
          promptSnapshot: item.promptSnapshot,
          userAnswer: item.userAnswer,
          correctAnswer: item.correctAnswer,
          wrongCount: 1,
          correctStreak: 0,
          status: "unresolved",
          lastAnsweredAt: now,
          note: "",
          updatedAt: now,
        });
      }
    } else if (existing.length > 0 && existing[0].status !== "resolved") {
      await db
        .update(wrongQuestions)
        .set({
          status: "resolved",
          correctStreak: existing[0].correctStreak + 1,
          lastAnsweredAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(wrongQuestions.id, existing[0].id),
            eq(wrongQuestions.userId, session.userId)
          )
        );
    }
  }

  return applyGuestCookie(
    NextResponse.json({
      attemptId,
      submittedAt: now,
      metadata: {
        skippedParts: effectiveSkippedParts,
      },
      report,
    }),
    session
  );
}
