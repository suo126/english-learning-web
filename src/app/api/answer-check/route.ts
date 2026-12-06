import { NextResponse } from "next/server";
import { z } from "zod";
import { readReviewForPaper } from "@/lib/papers/reviews";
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
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_CLEANUP_INTERVAL_MS = 60_000;

const ipWindowMap = new Map<string, number[]>();
let lastCleanupMs = 0;

function extractClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (!forwarded) return "unknown";
  const first = forwarded.split(",")[0]?.trim();
  return first && first.length > 0 ? first : "unknown";
}

function cleanupExpiredBuckets(nowMs: number): void {
  if (nowMs - lastCleanupMs < RATE_LIMIT_CLEANUP_INTERVAL_MS) return;
  lastCleanupMs = nowMs;
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  for (const [ip, timestamps] of ipWindowMap.entries()) {
    const recent = timestamps.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      ipWindowMap.delete(ip);
    } else if (recent.length !== timestamps.length) {
      ipWindowMap.set(ip, recent);
    }
  }
}

function checkRateLimit(ip: string): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const nowMs = Date.now();
  cleanupExpiredBuckets(nowMs);

  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const existing = ipWindowMap.get(ip) ?? [];
  const recent = existing.filter((ts) => ts > cutoff);

  if (recent.length >= RATE_LIMIT_MAX) {
    ipWindowMap.set(ip, recent);
    const oldest = recent[0] ?? nowMs;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - nowMs) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  recent.push(nowMs);
  ipWindowMap.set(ip, recent);
  return { allowed: true };
}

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
  const loaded = loadPaperForScoring(paperId);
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
  const paperReview = readReviewForPaper(paperId, loaded.contentHash);
  const review = paperReview?.questions[questionId] ?? null;

  return NextResponse.json(
    {
      isCorrect,
      correctAnswer,
      evidenceSentenceIds: located.evidenceSentenceIds,
      audioRange: located.audioRange,
      review,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
