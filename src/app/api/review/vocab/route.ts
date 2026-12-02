import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/lib/db";
import { vocabEntries } from "@/lib/db/schema";
import { normalizeWord } from "@/lib/dict/service";
import { computeNextSm2 } from "@/lib/vocab/sm2";

export const dynamic = "force-dynamic";

const CreateVocabSchema = z.object({
  word: z.string().min(1),
  phonetic: z.string().default(""),
  meaning: z.string().min(1),
  contextSentence: z.string().default(""),
  paperId: z.string().optional(),
  unitId: z.string().optional(),
  note: z.string().default(""),
});

const PatchVocabSchema = z.object({
  id: z.number().int().positive(),
  note: z.string().optional(),
  meaning: z.string().optional(),
  mastered: z.boolean().optional(),
  rating: z.enum(["again", "hard", "good", "easy"]).optional(),
});

export async function GET() {
  const db = await ensureDbReady();
  const rows = await db
    .select()
    .from(vocabEntries)
    .orderBy(desc(vocabEntries.updatedAt));
  return NextResponse.json({ items: rows });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = CreateVocabSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid vocab payload", details: parsed.error.issues },
      { status: 400 }
    );
  }

  const normalized = normalizeWord(parsed.data.word);
  if (!normalized) {
    return NextResponse.json({ error: "Invalid English word" }, { status: 400 });
  }

  const db = await ensureDbReady();
  const now = new Date().toISOString();

  await db
    .insert(vocabEntries)
    .values({
      word: normalized,
      phonetic: parsed.data.phonetic,
      meaning: parsed.data.meaning,
      contextSentence: parsed.data.contextSentence,
      paperId: parsed.data.paperId ?? null,
      unitId: parsed.data.unitId ?? null,
      note: parsed.data.note,
      mastered: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: vocabEntries.word,
      set: {
        phonetic: parsed.data.phonetic || undefined,
        meaning: parsed.data.meaning,
        contextSentence: parsed.data.contextSentence || undefined,
        paperId: parsed.data.paperId ?? undefined,
        unitId: parsed.data.unitId ?? undefined,
        updatedAt: now,
      },
    });

  const saved = await db
    .select()
    .from(vocabEntries)
    .where(eq(vocabEntries.word, normalized))
    .limit(1);

  return NextResponse.json({ item: saved[0] ?? null }, { status: 201 });
}

export async function PATCH(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = PatchVocabSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const db = await ensureDbReady();
  const existing = await db
    .select()
    .from(vocabEntries)
    .where(eq(vocabEntries.id, parsed.data.id))
    .limit(1);

  if (existing.length === 0) {
    return NextResponse.json({ error: "Vocab entry not found" }, { status: 404 });
  }

  const now = new Date();
  const updates: Partial<typeof vocabEntries.$inferInsert> = {
    updatedAt: now.toISOString(),
  };
  if (parsed.data.note !== undefined) updates.note = parsed.data.note;
  if (parsed.data.meaning !== undefined) updates.meaning = parsed.data.meaning;
  if (parsed.data.rating !== undefined) {
    const nextSm2 = computeNextSm2(existing[0], parsed.data.rating, now);
    updates.reviewCount = nextSm2.reviewCount;
    updates.easeFactor = nextSm2.easeFactor;
    updates.intervalDays = nextSm2.intervalDays;
    updates.nextReviewAt = nextSm2.nextReviewAt;
    updates.mastered = nextSm2.mastered;
  }
  if (parsed.data.mastered !== undefined) {
    updates.mastered = parsed.data.mastered ? 1 : 0;
  }

  await db
    .update(vocabEntries)
    .set(updates)
    .where(eq(vocabEntries.id, parsed.data.id));

  const updated = await db
    .select()
    .from(vocabEntries)
    .where(eq(vocabEntries.id, parsed.data.id))
    .limit(1);

  return NextResponse.json({ item: updated[0] });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  const db = await ensureDbReady();
  await db.delete(vocabEntries).where(eq(vocabEntries.id, id));
  return NextResponse.json({ ok: true });
}
