import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { applyGuestCookie, resolveGuestSession } from "@/lib/auth/guest";
import { ensureDbReady } from "@/lib/db";
import { wrongQuestions } from "@/lib/db/schema";
import {
  parseErrorTags,
  serializeErrorTags,
} from "@/lib/knowledge/reading-error-tags";

export const dynamic = "force-dynamic";

const PatchWrongSchema = z
  .object({
    id: z.number().int().positive().optional(),
    paperId: z.string().min(1).optional(),
    questionId: z.string().min(1).optional(),
    note: z.string().optional(),
    status: z.enum(["unresolved", "resolved"]).optional(),
    errorTags: z.array(z.string()).optional(),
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
  const session = await resolveGuestSession(req);
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim();
  const unitId = url.searchParams.get("unitId")?.trim();
  const status = url.searchParams.get("status")?.trim();
  const errorTag = url.searchParams.get("errorTag")?.trim();

  const db = await ensureDbReady();
  const conditions = [eq(wrongQuestions.userId, session.userId)];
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

  return applyGuestCookie(NextResponse.json({ items }), session);
}

export async function PATCH(req: Request) {
  const session = await resolveGuestSession(req);
  const body = await req.json().catch(() => null);
  const parsed = PatchWrongSchema.safeParse(body);
  if (!parsed.success) {
    return applyGuestCookie(
      NextResponse.json({ error: "Invalid payload" }, { status: 400 }),
      session
    );
  }

  const db = await ensureDbReady();
  const updates: Partial<typeof wrongQuestions.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };
  if (parsed.data.note !== undefined) updates.note = parsed.data.note;
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.errorTags !== undefined) {
    updates.errorTags = serializeErrorTags(parsed.data.errorTags);
  }

  const whereCondition =
    typeof parsed.data.id === "number"
      ? and(
          eq(wrongQuestions.id, parsed.data.id),
          eq(wrongQuestions.userId, session.userId)
        )
      : and(
          eq(wrongQuestions.userId, session.userId),
          eq(wrongQuestions.paperId, parsed.data.paperId as string),
          eq(wrongQuestions.questionId, parsed.data.questionId as string)
        );

  await db.update(wrongQuestions).set(updates).where(whereCondition);

  const updated = await db
    .select()
    .from(wrongQuestions)
    .where(whereCondition)
    .limit(1);

  if (updated.length === 0) {
    return applyGuestCookie(
      NextResponse.json({ error: "Wrong question not found" }, { status: 404 }),
      session
    );
  }

  return applyGuestCookie(NextResponse.json({ item: updated[0] }), session);
}

export async function DELETE(req: Request) {
  const session = await resolveGuestSession(req);
  const url = new URL(req.url);
  const cleanup = url.searchParams.get("cleanup");
  const db = await ensureDbReady();

  if (cleanup === "unanswered") {
    await db
      .delete(wrongQuestions)
      .where(
        and(
          eq(wrongQuestions.userId, session.userId),
          eq(wrongQuestions.userAnswer, "未答")
        )
      );
    return applyGuestCookie(
      NextResponse.json({ ok: true, cleanup: "unanswered" }),
      session
    );
  }

  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return applyGuestCookie(
      NextResponse.json({ error: "Invalid id" }, { status: 400 }),
      session
    );
  }
  await db
    .delete(wrongQuestions)
    .where(
      and(eq(wrongQuestions.id, id), eq(wrongQuestions.userId, session.userId))
    );
  return applyGuestCookie(NextResponse.json({ ok: true }), session);
}
