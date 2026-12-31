import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { applySessionCookies, peekIdentity, resolveIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { userPaperState, wrongQuestions } from "@/lib/db/schema";
import { apiErrorResponse, verifySameOrigin } from "@/lib/http/origin";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import { serializeErrorTags } from "@/lib/knowledge/reading-error-tags";

export const dynamic = "force-dynamic";

const SAFE_PAPER_ID_RE = /^[a-z0-9-]+$/;

const QuestionNoteSchema = z.object({
  questionId: z.string().min(1).max(64),
  tags: z.array(z.string().max(40)).max(12).default([]),
  note: z.string().max(2000).default(""),
});

const PatchPaperStateSchema = z.object({
  paperId: z.string().regex(SAFE_PAPER_ID_RE),
  highlights: z
    .record(z.string(), z.array(z.string().max(80)).max(500))
    .optional(),
  questionNote: QuestionNoteSchema.optional(),
});

interface StoredQuestionNote {
  tags: string[];
  note: string;
  updatedAt: string;
}

function safeParseJson<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim() ?? "";

  if (!SAFE_PAPER_ID_RE.test(paperId)) {
    return apiErrorResponse(400, "INVALID_INPUT", "Invalid paperId");
  }

  const identity = await peekIdentity(req);
  if (!identity) {
    return NextResponse.json(
      {
        highlights: {},
        notes: {},
        updatedAt: null,
      },
      { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
    );
  }

  const db = await ensureDbReady();
  const rows = await db
    .select()
    .from(userPaperState)
    .where(
      and(
        eq(userPaperState.userId, identity.userId),
        eq(userPaperState.paperId, paperId)
      )
    )
    .limit(1);

  const row = rows[0];
  return NextResponse.json(
    {
      highlights: safeParseJson<Record<string, string[]>>(
        row?.highlightsJson,
        {}
      ),
      notes: safeParseJson<Record<string, StoredQuestionNote>>(
        row?.notesJson,
        {}
      ),
      updatedAt: row?.updatedAt ?? null,
    },
    { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}

export async function PATCH(req: Request) {
  const originError = verifySameOrigin(req);
  if (originError) return originError;

  const identity = await resolveIdentity(req);
  const body = await req.json().catch(() => null);
  const parsed = PatchPaperStateSchema.safeParse(body);
  if (!parsed.success) {
    return applySessionCookies(
      apiErrorResponse(400, "INVALID_INPUT", "云端笔记或高亮数据格式无效"),
      identity
    );
  }

  const { paperId, highlights, questionNote } = parsed.data;
  const db = await ensureDbReady();
  const now = new Date().toISOString();

  const existing = await db
    .select()
    .from(userPaperState)
    .where(
      and(
        eq(userPaperState.userId, identity.userId),
        eq(userPaperState.paperId, paperId)
      )
    )
    .limit(1);

  const nextHighlights =
    highlights !== undefined
      ? highlights
      : safeParseJson<Record<string, string[]>>(
          existing[0]?.highlightsJson,
          {}
        );

  const nextNotes = safeParseJson<Record<string, StoredQuestionNote>>(
    existing[0]?.notesJson,
    {}
  );
  if (questionNote) {
    nextNotes[questionNote.questionId] = {
      tags: questionNote.tags,
      note: questionNote.note,
      updatedAt: now,
    };
  }

  await db
    .insert(userPaperState)
    .values({
      userId: identity.userId,
      paperId,
      highlightsJson: JSON.stringify(nextHighlights),
      notesJson: JSON.stringify(nextNotes),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userPaperState.userId, userPaperState.paperId],
      set: {
        highlightsJson: JSON.stringify(nextHighlights),
        notesJson: JSON.stringify(nextNotes),
        updatedAt: now,
      },
    });

  // Keep wrong_questions.note and error_tags in sync if this question is in the wrong book
  if (questionNote) {
    await db
      .update(wrongQuestions)
      .set({
        note: questionNote.note,
        errorTags: serializeErrorTags(questionNote.tags),
        updatedAt: now,
      })
      .where(
        and(
          eq(wrongQuestions.userId, identity.userId),
          eq(wrongQuestions.paperId, paperId),
          eq(wrongQuestions.questionId, questionNote.questionId)
        )
      );
  }

  return applySessionCookies(
    NextResponse.json(
      { ok: true, updatedAt: now },
      { headers: { "Cache-Control": "no-store" } }
    ),
    identity
  );
}
