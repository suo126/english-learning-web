import { NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { applySessionCookies, peekIdentity, resolveIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { dictCache, vocabEntries } from "@/lib/db/schema";
import { normalizeWord, wordCandidates } from "@/lib/dict/service";
import { verifySameOrigin } from "@/lib/http/origin";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import { computeNextSm2 } from "@/lib/vocab/sm2";

export const dynamic = "force-dynamic";

const CreateVocabSchema = z.object({
  word: z.string().trim().min(1).max(64),
  phonetic: z.string().max(128).default(""),
  meaning: z.string().trim().min(1).max(500),
  contextSentence: z.string().max(2000).default(""),
  paperId: z.string().max(100).optional(),
  unitId: z.string().max(100).optional(),
  sentenceId: z.string().max(100).optional(),
  note: z.string().max(2000).default(""),
});

const PatchVocabSchema = z.object({
  id: z.number().int().positive(),
  note: z.string().max(2000).optional(),
  meaning: z.string().trim().min(1).max(500).optional(),
  mastered: z.boolean().optional(),
  rating: z.enum(["again", "hard", "good", "easy"]).optional(),
});

export async function GET(req: Request) {
  const identity = await peekIdentity(req);
  if (!identity) {
    return NextResponse.json(
      { items: [] },
      { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
    );
  }
  const db = await ensureDbReady();
  const rows = await db
    .select()
    .from(vocabEntries)
    .where(eq(vocabEntries.userId, identity.userId))
    .orderBy(desc(vocabEntries.updatedAt));
  return NextResponse.json(
    { items: rows },
    { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;
  const identity = await resolveIdentity(req);
  const body = await req.json().catch(() => null);
  const parsed = CreateVocabSchema.safeParse(body);
  if (!parsed.success) {
    return applySessionCookies(
      NextResponse.json(
        { error: "Invalid vocab payload", details: parsed.error.issues },
        { status: 400 }
      ),
      identity
    );
  }

  const normalized = normalizeWord(parsed.data.word);
  if (!normalized) {
    return applySessionCookies(
      NextResponse.json({ error: "Invalid English word" }, { status: 400 }),
      identity
    );
  }

  const db = await ensureDbReady();
  const now = new Date().toISOString();

  let resolvedPhonetic = parsed.data.phonetic.trim();
  if (!resolvedPhonetic) {
    const candidates = wordCandidates(normalized);
    if (candidates.length > 0) {
      const cachedRows = await db
        .select({ word: dictCache.word, phonetic: dictCache.phonetic })
        .from(dictCache)
        .where(inArray(dictCache.word, candidates));
      for (const candidate of candidates) {
        const hit = cachedRows.find(
          (row) => row.word === candidate && row.phonetic.trim().length > 0
        );
        if (hit) {
          resolvedPhonetic = hit.phonetic.trim();
          break;
        }
      }
    }
  }

  await db
    .insert(vocabEntries)
    .values({
      userId: identity.userId,
      word: normalized,
      phonetic: resolvedPhonetic,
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
        phonetic: resolvedPhonetic || undefined,
        meaning: parsed.data.meaning,
        contextSentence: parsed.data.contextSentence || undefined,
        paperId: parsed.data.paperId ?? undefined,
        unitId: parsed.data.unitId ?? undefined,
        sentenceId: parsed.data.sentenceId ?? undefined,
        ...(parsed.data.note.trim().length > 0 ? { note: parsed.data.note } : {}),
        mastered: 0,
        intervalDays: 0,
        nextReviewAt: now,
        updatedAt: now,
      },
    });

  const saved = await db
    .select()
    .from(vocabEntries)
    .where(
      and(
        eq(vocabEntries.userId, identity.userId),
        eq(vocabEntries.word, normalized)
      )
    )
    .limit(1);

  return applySessionCookies(
    NextResponse.json({ item: saved[0] ?? null }, { status: 201 }),
    identity
  );
}

export async function PATCH(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;
  const identity = await resolveIdentity(req);
  const body = await req.json().catch(() => null);
  const parsed = PatchVocabSchema.safeParse(body);
  if (!parsed.success) {
    return applySessionCookies(
      NextResponse.json({ error: "Invalid payload" }, { status: 400 }),
      identity
    );
  }

  const db = await ensureDbReady();
  const existing = await db
    .select()
    .from(vocabEntries)
    .where(
      and(
        eq(vocabEntries.id, parsed.data.id),
        eq(vocabEntries.userId, identity.userId)
      )
    )
    .limit(1);

  if (existing.length === 0) {
    return applySessionCookies(
      NextResponse.json({ error: "Vocab entry not found" }, { status: 404 }),
      identity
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
    if (!parsed.data.mastered && parsed.data.rating === undefined) {
      updates.intervalDays = 0;
      updates.nextReviewAt = now.toISOString();
    }
  }

  await db
    .update(vocabEntries)
    .set(updates)
    .where(
      and(
        eq(vocabEntries.id, parsed.data.id),
        eq(vocabEntries.userId, identity.userId)
      )
    );

  const updated = await db
    .select()
    .from(vocabEntries)
    .where(
      and(
        eq(vocabEntries.id, parsed.data.id),
        eq(vocabEntries.userId, identity.userId)
      )
    )
    .limit(1);

  return applySessionCookies(NextResponse.json({ item: updated[0] }), identity);
}

export async function DELETE(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;
  const identity = await resolveIdentity(req);
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return applySessionCookies(
      NextResponse.json({ error: "Invalid id" }, { status: 400 }),
      identity
    );
  }
  const db = await ensureDbReady();
  await db
    .delete(vocabEntries)
    .where(
      and(eq(vocabEntries.id, id), eq(vocabEntries.userId, identity.userId))
    );
  return applySessionCookies(NextResponse.json({ ok: true }), identity);
}
