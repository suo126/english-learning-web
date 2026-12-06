import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { applyGuestCookie, resolveGuestSession } from "@/lib/auth/guest";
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
  sentenceId: z.string().optional(),
  note: z.string().default(""),
});

const PatchVocabSchema = z.object({
  id: z.number().int().positive(),
  note: z.string().optional(),
  meaning: z.string().optional(),
  mastered: z.boolean().optional(),
  rating: z.enum(["again", "hard", "good", "easy"]).optional(),
});

export async function GET(req: Request) {
  const session = await resolveGuestSession(req);
  const db = await ensureDbReady();
  const rows = await db
    .select()
    .from(vocabEntries)
    .where(eq(vocabEntries.userId, session.userId))
    .orderBy(desc(vocabEntries.updatedAt));
  return applyGuestCookie(NextResponse.json({ items: rows }), session);
}

export async function POST(req: Request) {
  const session = await resolveGuestSession(req);
  const body = await req.json().catch(() => null);
  const parsed = CreateVocabSchema.safeParse(body);
  if (!parsed.success) {
    return applyGuestCookie(
      NextResponse.json(
        { error: "Invalid vocab payload", details: parsed.error.issues },
        { status: 400 }
      ),
      session
    );
  }

  const normalized = normalizeWord(parsed.data.word);
  if (!normalized) {
    return applyGuestCookie(
      NextResponse.json({ error: "Invalid English word" }, { status: 400 }),
      session
    );
  }

  const db = await ensureDbReady();
  const now = new Date().toISOString();

  await db
    .insert(vocabEntries)
    .values({
      userId: session.userId,
      word: normalized,
      phonetic: parsed.data.phonetic,
      meaning: parsed.data.meaning,
      contextSentence: parsed.data.contextSentence,
      paperId: parsed.data.paperId ?? null,
      unitId: parsed.data.unitId ?? null,
      sentenceId: parsed.data.sentenceId ?? null,
      note: parsed.data.note,
      mastered: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [vocabEntries.userId, vocabEntries.word],
      set: {
        phonetic: parsed.data.phonetic || undefined,
        meaning: parsed.data.meaning,
        contextSentence: parsed.data.contextSentence || undefined,
        paperId: parsed.data.paperId ?? undefined,
        unitId: parsed.data.unitId ?? undefined,
        sentenceId: parsed.data.sentenceId ?? undefined,
        mastered: 0,
        updatedAt: now,
      },
    });

  const saved = await db
    .select()
    .from(vocabEntries)
    .where(
      and(
        eq(vocabEntries.userId, session.userId),
        eq(vocabEntries.word, normalized)
      )
    )
    .limit(1);

  return applyGuestCookie(
    NextResponse.json({ item: saved[0] ?? null }, { status: 201 }),
    session
  );
}

export async function PATCH(req: Request) {
  const session = await resolveGuestSession(req);
  const body = await req.json().catch(() => null);
  const parsed = PatchVocabSchema.safeParse(body);
  if (!parsed.success) {
    return applyGuestCookie(
      NextResponse.json({ error: "Invalid payload" }, { status: 400 }),
      session
    );
  }

  const db = await ensureDbReady();
  const existing = await db
    .select()
    .from(vocabEntries)
    .where(
      and(
        eq(vocabEntries.id, parsed.data.id),
        eq(vocabEntries.userId, session.userId)
      )
    )
    .limit(1);

  if (existing.length === 0) {
    return applyGuestCookie(
      NextResponse.json({ error: "Vocab entry not found" }, { status: 404 }),
      session
    );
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
    .where(
      and(
        eq(vocabEntries.id, parsed.data.id),
        eq(vocabEntries.userId, session.userId)
      )
    );

  const updated = await db
    .select()
    .from(vocabEntries)
    .where(
      and(
        eq(vocabEntries.id, parsed.data.id),
        eq(vocabEntries.userId, session.userId)
      )
    )
    .limit(1);

  return applyGuestCookie(NextResponse.json({ item: updated[0] }), session);
}

export async function DELETE(req: Request) {
  const session = await resolveGuestSession(req);
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return applyGuestCookie(
      NextResponse.json({ error: "Invalid id" }, { status: 400 }),
      session
    );
  }
  const db = await ensureDbReady();
  await db
    .delete(vocabEntries)
    .where(
      and(eq(vocabEntries.id, id), eq(vocabEntries.userId, session.userId))
    );
  return applyGuestCookie(NextResponse.json({ ok: true }), session);
}
