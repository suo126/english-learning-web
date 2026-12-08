import { NextResponse } from "next/server";
import { z } from "zod";
import { createRateLimiter, extractClientIp } from "@/lib/http/rate-limit";
import { readReviewForPaperFromStore } from "@/lib/papers/review-store";
import {
  findObjectiveQuestionForScoring,
  loadPaperForScoring,
} from "@/lib/papers/server";
import {
  isObjectiveAnswerCorrect,
  normalizeObjectiveAnswer,
} from "@/lib/scoring/cet4";

export const dynamic = "force-dynamic";

const AnswerCheckInputSchema = z.object({
  paperId: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, "paperId must match /^[a-z0-9-]+$/"),
  questionId: z.string().trim().min(1, "questionId is required"),
  answer: z.string(),
});

// Module-level sliding-window rate limiter: 60 requests / 60s per IP.
const checkRateLimit = createRateLimiter({
  maxRequests: 60,
  windowMs: 60_000,
});

export async function POST(req: Request) {
  const ip = extractClientIp(req);
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED" } },
      {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSec),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = AnswerCheckInputSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message } },
      { status: 400 }
    );
  }

  const { paperId, questionId, answer } = parsed.data;
  const loaded = await loadPaperForScoring(paperId);
  if (!loaded) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Paper not found" } },
      { status: 404 }
    );
  }

  if (!loaded.published) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Paper is not published" } },
      { status: 403 }
    );
  }

  const located = findObjectiveQuestionForScoring(loaded.paper, questionId);
  if (!located) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Question not found" } },
      { status: 404 }
    );
  }

  const correctAnswer = normalizeObjectiveAnswer(located.question.answer);
  const isCorrect = isObjectiveAnswerCorrect(answer, correctAnswer);
  const paperReview = await readReviewForPaperFromStore(paperId, loaded.contentHash);
  const review = paperReview?.questions[questionId] ?? null;

  const allObjectiveQuestionIds: string[] = [
    ...(loaded.paper.parts.listening?.units.flatMap((u) =>
      u.questions.map((q) => q.id)
    ) ?? []),
    ...(loaded.paper.parts.reading?.units.flatMap((u) =>
      u.questions.map((q) => q.id)
    ) ?? []),
  ];
  const reviewedCount = paperReview
    ? allObjectiveQuestionIds.filter((id) => Boolean(paperReview.questions[id]))
        .length
    : 0;
  const fallbackExplanation =
    !review && located.question.explanation?.trim()
      ? located.question.explanation.trim()
      : null;

  return NextResponse.json(
    {
      isCorrect,
      correctAnswer,
      evidenceSentenceIds: located.evidenceSentenceIds,
      audioRange: located.audioRange,
      review,
      reviewCoverage: {
        reviewed: reviewedCount,
        total: allObjectiveQuestionIds.length,
      },
      fallbackExplanation,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
