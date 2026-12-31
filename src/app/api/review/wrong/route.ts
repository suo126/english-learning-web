import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { applySessionCookies, peekIdentity, resolveIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { wrongQuestions } from "@/lib/db/schema";
import { verifySameOrigin } from "@/lib/http/origin";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import {
  parseErrorTags,
  serializeErrorTags,
} from "@/lib/knowledge/reading-error-tags";

export const dynamic = "force-dynamic";

const PatchWrongSchema = z
  .object({
    id: z.number().int().positive().optional(),
    paperId: z.string().min(1).max(100).optional(),
    questionId: z.string().min(1).max(100).optional(),
    note: z.string().max(4000).optional(),
    status: z.enum(["unresolved", "resolved"]).optional(),
    errorTags: z.array(z.string().max(64)).max(20).optional(),
    reviewOutcome: z.enum(["correct", "wrong"]).optional(),
  })
  .refine(
    (data) =>
      typeof data.id === "number" ||
      (typeof data.paperId === "string" && typeof data.questionId === "string"),
    {
      message: "Either id or both paperId and questionId are required",
      path: ["id"],
    }
  );

export async function GET(req: Request) {
  const identity = await peekIdentity(req);
  if (!identity) {
    return NextResponse.json(
      { items: [] },
      { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
    );
  }
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim();
  const unitId = url.searchParams.get("unitId")?.trim();
  const status = url.searchParams.get("status")?.trim();
  const errorTag = url.searchParams.get("errorTag")?.trim();

  const db = await ensureDbReady();
  const conditions = [eq(wrongQuestions.userId, identity.userId)];
  if (paperId) conditions.push(eq(wrongQuestions.paperId, paperId));
  if (unitId) conditions.push(eq(wrongQuestions.unitId, unitId));
  if (status === "unresolved" || status === "resolved") {
    conditions.push(eq(wrongQuestions.status, status));
  }

  const rows = await db
    .select()
    .from(wrongQuestions)
    .where(and(...conditions))
    .orderBy(desc(wrongQuestions.updatedAt));

  const items = errorTag
    ? rows.filter((row) => parseErrorTags(row.errorTags).includes(errorTag))
    : rows;

  return NextResponse.json(
    { items },
    { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}

export async function PATCH(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;
  const identity = await resolveIdentity(req);
  const body = await req.json().catch(() => null);
  const parsed = PatchWrongSchema.safeParse(body);
  if (!parsed.success) {
    return applySessionCookies(
      NextResponse.json({ error: "Invalid payload" }, { status: 400 }),
      identity
    );
  }

  const db = await ensureDbReady();
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const whereCondition =
    typeof parsed.data.id === "number"
      ? and(
          eq(wrongQuestions.id, parsed.data.id),
          eq(wrongQuestions.userId, identity.userId)
        )
      : and(
          eq(wrongQuestions.userId, identity.userId),
          eq(wrongQuestions.paperId, parsed.data.paperId as string),
          eq(wrongQuestions.questionId, parsed.data.questionId as string)
        );

  const updates: Partial<typeof wrongQuestions.$inferInsert> = {
    updatedAt: nowIso,
  };
  if (parsed.data.note !== undefined) updates.note = parsed.data.note;
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.errorTags !== undefined) {
    updates.errorTags = serializeErrorTags(parsed.data.errorTags);
  }

  // P1-3: SRS scheduling for cross-paper wrong question review sessions
  if (parsed.data.reviewOutcome) {
    const existingRows = await db
      .select()
      .from(wrongQuestions)
      .where(whereCondition)
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      return applySessionCookies(
        NextResponse.json({ error: "Wrong question not found" }, { status: 404 }),
        identity
      );
    }
    updates.lastAnsweredAt = nowIso;
    if (parsed.data.reviewOutcome === "correct") {
      const nextStreak = existing.correctStreak + 1;
      updates.correctStreak = nextStreak;
      if (nextStreak >= 2) {
        updates.status = "resolved";
        updates.nextReviewAt = null;
      } else {
        updates.status = "unresolved";
        // First correct recall -> revisit in 3 days to confirm mastery
        updates.nextReviewAt = new Date(
          nowDate.getTime() + 3 * 24 * 60 * 60 * 1000
        ).toISOString();
      }
    } else {
      updates.wrongCount = existing.wrongCount + 1;
      updates.correctStreak = 0;
      updates.status = "unresolved";
      updates.nextReviewAt = new Date(
        nowDate.getTime() + 24 * 60 * 60 * 1000
      ).toISOString();
    }
  }

  await db.update(wrongQuestions).set(updates).where(whereCondition);

  const updated = await db
    .select()
    .from(wrongQuestions)
    .where(whereCondition)
    .limit(1);

  if (updated.length === 0) {
    return applySessionCookies(
      NextResponse.json({ error: "Wrong question not found" }, { status: 404 }),
      identity
    );
  }

  return applySessionCookies(NextResponse.json({ item: updated[0] }), identity);
}

export async function DELETE(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;
  const identity = await resolveIdentity(req);
  const url = new URL(req.url);
  const cleanup = url.searchParams.get("cleanup");
  const db = await ensureDbReady();

  if (cleanup === "unanswered") {
    await db
      .delete(wrongQuestions)
      .where(
        and(
          eq(wrongQuestions.userId, identity.userId),
          eq(wrongQuestions.userAnswer, "未答")
        )
      );
    return applySessionCookies(
      NextResponse.json({ ok: true, cleanup: "unanswered" }),
      identity
    );
  }

  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return applySessionCookies(
      NextResponse.json({ error: "Invalid id" }, { status: 400 }),
      identity
    );
  }
  await db
    .delete(wrongQuestions)
    .where(
      and(eq(wrongQuestions.id, id), eq(wrongQuestions.userId, identity.userId))
    );
  return applySessionCookies(NextResponse.json({ ok: true }), identity);
}
