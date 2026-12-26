import { NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/lib/db";
import {
  dictCache,
  labContextCards,
  type LabContextCardRow,
} from "@/lib/db/schema";
import { findOfflineGloss } from "@/lib/dict/offline-glossary";
import { normalizeWord, wordCandidates } from "@/lib/dict/service";
import { verifySameOrigin } from "@/lib/http/origin";
import { requireLabSession } from "@/lib/lab/auth";
import {
  computeNextFsrs,
  isLabCardDue,
  previewFsrsIntervals,
  type FsrsIntervalPreview,
  type FsrsRating,
} from "@/lib/lab/fsrs";
import { resolveLabPaperAudio } from "@/lib/lab/content";
import type { PaperAudioRuntimeStatus } from "@/lib/papers/audio";

export const dynamic = "force-dynamic";

const LAB_OWNER_KEY = "lab_owner";

const CreateCardSchema = z.object({
  expression: z.string().trim().min(1).max(120),
  meaning: z.string().trim().max(500).default(""),
  phonetic: z.string().trim().max(128).default(""),
  sentenceEn: z.string().trim().min(1).max(2000),
  sentenceZh: z.string().trim().max(2000).default(""),
  sourceKind: z.enum(["listening", "reading"]).default("listening"),
  paperId: z.string().trim().min(1).max(100),
  paperTitle: z.string().trim().max(200).default(""),
  unitId: z.string().trim().max(100).default(""),
  sentenceId: z.string().trim().max(100).default(""),
  startMs: z.number().int().nonnegative().nullable().optional(),
  endMs: z.number().int().positive().nullable().optional(),
  deck: z.string().trim().min(1).max(80).default("CET-4 Lab"),
  note: z.string().trim().max(2000).default(""),
});

const PatchCardSchema = z.object({
  id: z.number().int().positive(),
  rating: z.enum(["again", "hard", "good", "easy"]).optional(),
  meaning: z.string().trim().max(500).optional(),
  note: z.string().trim().max(2000).optional(),
  deck: z.string().trim().min(1).max(80).optional(),
  expression: z.string().trim().min(1).max(120).optional(),
});

export interface EnrichedLabCard extends LabContextCardRow {
  audioUrl: string | null;
  audioStatus: PaperAudioRuntimeStatus;
  isDue: boolean;
  intervalPreviews: Record<FsrsRating, FsrsIntervalPreview>;
}

function enrichCard(row: LabContextCardRow, now: Date): EnrichedLabCard {
  const hasTimedClip =
    row.sourceKind === "listening" &&
    typeof row.startMs === "number" &&
    typeof row.endMs === "number" &&
    row.endMs > row.startMs;

  const resolvedAudio = hasTimedClip
    ? resolveLabPaperAudio(row.paperId)
    : { status: "missing" as PaperAudioRuntimeStatus, audioUrl: null };

  return {
    ...row,
    audioUrl: resolvedAudio.audioUrl,
    audioStatus: resolvedAudio.status,
    isDue: isLabCardDue(row, now),
    intervalPreviews: previewFsrsIntervals(row, now),
  };
}

function normalizeExpressionKey(expression: string): string {
  return expression.trim().toLowerCase().replace(/\s+/g, " ");
}

export async function GET(req: Request) {
  const guard = await requireLabSession(req);
  if (!guard.ok) return guard.response;

  try {
    const db = await ensureDbReady();
    const rows = await db
      .select()
      .from(labContextCards)
      .where(eq(labContextCards.ownerKey, LAB_OWNER_KEY))
      .orderBy(desc(labContextCards.updatedAt));

    const now = new Date();
    const todayPrefix = now.toISOString().slice(0, 10);
    const items = rows.map((row) => enrichCard(row, now));

    const dueCount = items.filter((item) => item.isDue).length;
    const todayCount = items.filter(
      (item) =>
        item.createdAt.slice(0, 10) === todayPrefix ||
        item.updatedAt.slice(0, 10) === todayPrefix
    ).length;

    return NextResponse.json(
      {
        items,
        summary: {
          total: items.length,
          dueCount,
          todayCount,
        },
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    console.error("[lab/cards GET] failed:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "读取语境挖句本失败" } },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  const guard = await requireLabSession(req);
  if (!guard.ok) return guard.response;

  const body = await req.json().catch(() => null);
  const parsed = CreateCardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_INPUT",
          message: "语境卡数据格式不正确",
          details: parsed.error.issues,
        },
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const data = parsed.data;
  const expressionKey = normalizeExpressionKey(data.expression);
  if (!expressionKey) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "目标表达不能为空" } },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const validRange =
    typeof data.startMs === "number" &&
    typeof data.endMs === "number" &&
    data.endMs > data.startMs;

  try {
    const db = await ensureDbReady();
    let resolvedMeaning = data.meaning.trim();
    let resolvedPhonetic = data.phonetic.trim();

    const singleWord = normalizeWord(data.expression);
    if (singleWord && (!resolvedMeaning || !resolvedPhonetic)) {
      const candidates = wordCandidates(singleWord);
      if (candidates.length > 0) {
        const cached = await db
          .select({
            word: dictCache.word,
            phonetic: dictCache.phonetic,
            zhSummary: dictCache.zhSummary,
          })
          .from(dictCache)
          .where(inArray(dictCache.word, candidates));

        for (const cand of candidates) {
          const hit = cached.find((row) => row.word === cand);
          if (!hit) continue;
          if (!resolvedPhonetic && hit.phonetic.trim()) {
            resolvedPhonetic = hit.phonetic.trim();
          }
          if (!resolvedMeaning && hit.zhSummary.trim()) {
            resolvedMeaning = hit.zhSummary.trim();
          }
          if (resolvedMeaning && resolvedPhonetic) break;
        }

        if (!resolvedMeaning) {
          const offline = findOfflineGloss(candidates);
          if (offline) {
            resolvedMeaning = offline.entry.pos
              ? `${offline.entry.pos} ${offline.entry.zh}`
              : offline.entry.zh;
          }
        }
      }
    }

    const now = new Date();
    const nowIso = now.toISOString();

    await db
      .insert(labContextCards)
      .values({
        ownerKey: LAB_OWNER_KEY,
        expression: data.expression.trim(),
        expressionKey,
        meaning: resolvedMeaning,
        phonetic: resolvedPhonetic,
        sentenceEn: data.sentenceEn,
        sentenceZh: data.sentenceZh,
        sourceKind: data.sourceKind,
        paperId: data.paperId,
        paperTitle: data.paperTitle,
        unitId: data.unitId,
        sentenceId: data.sentenceId,
        startMs: validRange ? data.startMs! : null,
        endMs: validRange ? data.endMs! : null,
        deck: data.deck,
        note: data.note,
        stability: 0,
        difficulty: 5.0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        state: "new",
        lastReviewAt: null,
        nextReviewAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: [
          labContextCards.ownerKey,
          labContextCards.expressionKey,
          labContextCards.paperId,
          labContextCards.sentenceId,
        ],
        set: {
          expression: data.expression.trim(),
          ...(resolvedMeaning ? { meaning: resolvedMeaning } : {}),
          ...(resolvedPhonetic ? { phonetic: resolvedPhonetic } : {}),
          sentenceEn: data.sentenceEn,
          ...(data.sentenceZh ? { sentenceZh: data.sentenceZh } : {}),
          ...(data.note ? { note: data.note } : {}),
          ...(data.deck ? { deck: data.deck } : {}),
          ...(validRange ? { startMs: data.startMs!, endMs: data.endMs! } : {}),
          updatedAt: nowIso,
        },
      });

    const savedRows = await db
      .select()
      .from(labContextCards)
      .where(
        and(
          eq(labContextCards.ownerKey, LAB_OWNER_KEY),
          eq(labContextCards.expressionKey, expressionKey),
          eq(labContextCards.paperId, data.paperId),
          eq(labContextCards.sentenceId, data.sentenceId)
        )
      )
      .limit(1);

    const saved = savedRows[0] ? enrichCard(savedRows[0], now) : null;
    return NextResponse.json(
      { item: saved },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[lab/cards POST] failed:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "收藏语境卡失败，请稍后重试" } },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function PATCH(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  const guard = await requireLabSession(req);
  if (!guard.ok) return guard.response;

  const body = await req.json().catch(() => null);
  const parsed = PatchCardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "更新参数不合法" } },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const db = await ensureDbReady();
    const existingRows = await db
      .select()
      .from(labContextCards)
      .where(
        and(
          eq(labContextCards.id, parsed.data.id),
          eq(labContextCards.ownerKey, LAB_OWNER_KEY)
        )
      )
      .limit(1);

    if (existingRows.length === 0) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "语境卡不存在" } },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const existing = existingRows[0];
    const now = new Date();
    const updates: Partial<typeof labContextCards.$inferInsert> = {
      updatedAt: now.toISOString(),
    };

    if (parsed.data.meaning !== undefined) updates.meaning = parsed.data.meaning;
    if (parsed.data.note !== undefined) updates.note = parsed.data.note;
    if (parsed.data.deck !== undefined) updates.deck = parsed.data.deck;
    if (parsed.data.expression !== undefined) {
      updates.expression = parsed.data.expression.trim();
      updates.expressionKey = normalizeExpressionKey(parsed.data.expression);
    }

    if (parsed.data.rating !== undefined) {
      const nextFsrs = computeNextFsrs(existing, parsed.data.rating, now);
      updates.stability = nextFsrs.stability;
      updates.difficulty = nextFsrs.difficulty;
      updates.elapsedDays = nextFsrs.elapsedDays;
      updates.scheduledDays = nextFsrs.scheduledDays;
      updates.reps = nextFsrs.reps;
      updates.lapses = nextFsrs.lapses;
      updates.state = nextFsrs.state;
      updates.lastReviewAt = nextFsrs.lastReviewAt;
      updates.nextReviewAt = nextFsrs.nextReviewAt;
    }

    await db
      .update(labContextCards)
      .set(updates)
      .where(
        and(
          eq(labContextCards.id, parsed.data.id),
          eq(labContextCards.ownerKey, LAB_OWNER_KEY)
        )
      );

    const updatedRows = await db
      .select()
      .from(labContextCards)
      .where(
        and(
          eq(labContextCards.id, parsed.data.id),
          eq(labContextCards.ownerKey, LAB_OWNER_KEY)
        )
      )
      .limit(1);

    return NextResponse.json(
      { item: updatedRows[0] ? enrichCard(updatedRows[0], now) : null },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[lab/cards PATCH] failed:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "更新语境卡失败" } },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function DELETE(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  const guard = await requireLabSession(req);
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "无效的卡片 ID" } },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const db = await ensureDbReady();
    await db
      .delete(labContextCards)
      .where(
        and(
          eq(labContextCards.id, id),
          eq(labContextCards.ownerKey, LAB_OWNER_KEY)
        )
      );

    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[lab/cards DELETE] failed:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "删除语境卡失败" } },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
