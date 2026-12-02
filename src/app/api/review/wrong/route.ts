import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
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
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim();
  const unitId = url.searchParams.get("unitId")?.trim();
  const status = url.searchParams.get("status")?.trim();
  const errorTag = url.searchParams.get("errorTag")?.trim();

  const db = await ensureDbReady();
  const conditions = [];
  if (paperId) conditions.push(eq(wrongQuestions.paperId, paperId));
  if (unitId) conditions.push(eq(wrongQuestions.unitId, unitId));
  if (status === "unresolved" || status === "resolved") {
    conditions.push(eq(wrongQuestions.status, status));
  }

  const rows =
    conditions.length > 0
      ? await db
          .select()
          .from(wrongQuestions)
          .where(conditions.length === 1 ? conditions[0] : and(...conditions))
          .orderBy(desc(wrongQuestions.updatedAt))
      : await db
          .select()
          .from(wrongQuestions)
          .orderBy(desc(wrongQuestions.updatedAt));

  const items = errorTag
    ? rows.filter((row) => parseErrorTags(row.errorTags).includes(errorTag))
    : rows;

  return NextResponse.json({ items });
}

export async function PATCH(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = PatchWrongSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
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
      ? eq(wrongQuestions.id, parsed.data.id)
      : and(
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
    return NextResponse.json(
      { error: "Wrong question not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({ item: updated[0] });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const cleanup = url.searchParams.get("cleanup");
  const db = await ensureDbReady();

  if (cleanup === "unanswered") {
    await db
      .delete(wrongQuestions)
      .where(eq(wrongQuestions.userAnswer, "未答"));
    return NextResponse.json({ ok: true, cleanup: "unanswered" });
  }

  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  await db.delete(wrongQuestions).where(eq(wrongQuestions.id, id));
  return NextResponse.json({ ok: true });
}
