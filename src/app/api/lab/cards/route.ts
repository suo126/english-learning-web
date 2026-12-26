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
import {
  DEFAULT_LAB_TIMEZONE,
  isIsoOnDateKey,
  resolveLabDateKey,
} from "@/lib/lab/date";
import type { PaperAudioRuntimeStatus } from "@/lib/papers/audio";

export const dynamic = "force-dynamic";

const LAB_OWNER_KEY = "lab_owner";
const MAX_AUDIO_MS = 7_200_000; // 2 hours upper bound for CET-4 listening audio

const CreateCardSchema = z.object({
  expression: z.string().trim().min(1).max(120),
  meaning: z.string().trim().max(500).optional(),
  phonetic: z.string().trim().max(128).optional(),
  sentenceEn: z.string().trim().min(1).max(2000),
  sentenceZh: z.string().trim().max(2000).optional(),
  sourceKind: z.enum(["listening", "reading"]).default("listening"),
  paperId: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/, "无效的套卷 ID"),
  paperTitle: z.string().trim().max(200).default(""),
  unitId: z.string().trim().max(100).default(""),
  sentenceId: z.string().trim().max(100).default(""),
  startMs: z.number().int().nonnegative().max(MAX_AUDIO_MS).nullable().optional(),
  endMs: z.number().int().positive().max(MAX_AUDIO_MS).nullable().optional(),
  deck: z.string().trim().min(1).max(80).optional(),
  note: z.string().trim().max(2000).optional(),
});

const PatchCardSchema = z
  .object({
    id: z.number().int().positive(),
    rating: z.enum(["again", "hard", "good", "easy"]).optional(),
    meaning: z.string().trim().max(500).optional(),
    note: z.string().trim().max(2000).optional(),
    deck: z.string().trim().min(1).max(80).optional(),
    expression: z.string().trim().min(1).max(120).optional(),
  })
  .refine(
    (d) =>
      d.rating !== undefined ||
      d.meaning !== undefined ||
      d.note !== undefined ||
      d.deck !== undefined ||
      d.expression !== undefined,
    { message: "至少提供一个需要更新的字段" }
  );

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

    const url = new URL(req.url);
    const now = new Date();
    const todayKey = resolveLabDateKey(url.searchParams.get("date"), now);
    const items = rows.map((row) => enrichCard(row, now));

    const dueCount = items.filter((item) => item.isDue).length;
    const todayCount = items.filter(
      (item) =>
        isIsoOnDateKey(item.createdAt, todayKey, DEFAULT_LAB_TIMEZONE) ||
        isIsoOnDateKey(item.updatedAt, todayKey, DEFAULT_LAB_TIMEZONE)
    ).length;

    return NextResponse.json(
      {
        items,
        summary: {
          total: items.length,
          dueCount,
          todayCount,
          dateKey: todayKey,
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
    const existingRows = await db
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

    const existing = existingRows[0] ?? null;
    const now = new Date();
    const nowIso = now.toISOString();

    if (existing) {
      // Explicit empty string ("") clears meaning/note/phonetic/sentenceZh;
      // omitted (undefined) preserves the existing value.
      const updateSet: Partial<typeof labContextCards.$inferInsert> = {
        expression: data.expression.trim(),
        sentenceEn: data.sentenceEn,
        updatedAt: nowIso,
      };
      if (data.meaning !== undefined) updateSet.meaning = data.meaning;
      if (data.phonetic !== undefined) updateSet.phonetic = data.phonetic;
      if (data.sentenceZh !== undefined) updateSet.sentenceZh = data.sentenceZh;
      if (data.note !== undefined) updateSet.note = data.note;
      if (data.deck !== undefined) updateSet.deck = data.deck;
      if (validRange) {
        updateSet.startMs = data.startMs!;
        updateSet.endMs = data.endMs!;
      }

      await db
        .update(labContextCards)
        .set(updateSet)
        .where(
          and(
            eq(labContextCards.id, existing.id),
            eq(labContextCards.ownerKey, LAB_OWNER_KEY)
          )
        );
    } else {
      let resolvedMeaning = (data.meaning ?? "").trim();
      let resolvedPhonetic = (data.phonetic ?? "").trim();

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

      await db
        .insert(labContextCards)
        .values({
          ownerKey: LAB_OWNER_KEY,
          expression: data.expression.trim(),
          expressionKey,
          meaning: resolvedMeaning,
          phonetic: resolvedPhonetic,
          sentenceEn: data.sentenceEn,
          sentenceZh: data.sentenceZh ?? "",
          sourceKind: data.sourceKind,
          paperId: data.paperId,
          paperTitle: data.paperTitle,
          unitId: data.unitId,
          sentenceId: data.sentenceId,
          startMs: validRange ? data.startMs! : null,
          endMs: validRange ? data.endMs! : null,
          deck: data.deck ?? "CET-4 Lab",
          note: data.note ?? "",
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
            ...(data.meaning !== undefined ? { meaning: data.meaning } : {}),
            ...(data.phonetic !== undefined ? { phonetic: data.phonetic } : {}),
            sentenceEn: data.sentenceEn,
            ...(data.sentenceZh !== undefined
              ? { sentenceZh: data.sentenceZh }
              : {}),
            ...(data.note !== undefined ? { note: data.note } : {}),
            ...(data.deck !== undefined ? { deck: data.deck } : {}),
            ...(validRange
              ? { startMs: data.startMs!, endMs: data.endMs! }
              : {}),
            updatedAt: nowIso,
          },
        });
    }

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
      const nextExprKey = normalizeExpressionKey(parsed.data.expression);
      if (nextExprKey !== existing.expressionKey) {
        const collision = await db
          .select({ id: labContextCards.id })
          .from(labContextCards)
          .where(
            and(
              eq(labContextCards.ownerKey, LAB_OWNER_KEY),
              eq(labContextCards.expressionKey, nextExprKey),
              eq(labContextCards.paperId, existing.paperId),
              eq(labContextCards.sentenceId, existing.sentenceId)
            )
          )
          .limit(1);
        if (collision.length > 0 && collision[0].id !== existing.id) {
          return NextResponse.json(
            {
              error: {
                code: "CONFLICT",
                message: "该句子中已存在相同目标表达的语境卡",
              },
            },
            { status: 409, headers: { "Cache-Control": "no-store" } }
          );
        }
      }
      updates.expression = parsed.data.expression.trim();
      updates.expressionKey = nextExprKey;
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
    const msg = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed/i.test(msg)) {
      return NextResponse.json(
        {
          error: {
            code: "CONFLICT",
            message: "该句子中已存在相同目标表达的语境卡",
          },
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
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
