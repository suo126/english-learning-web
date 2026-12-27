"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Headphones,
  Loader2,
  Pencil,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { EnrichedLabCard } from "@/app/api/lab/cards/route";
import { getLocalTodayKey, isIsoOnDateKey } from "@/lib/lab/date";
import { formatFsrsInterval, type FsrsRating } from "@/lib/lab/fsrs";
import { LabAudioClipPlayer } from "./LabAudioClipPlayer";

type DeckFilter = "today" | "due" | "all";

interface SentenceMiningDeckProps {
  cards: EnrichedLabCard[];
  loading: boolean;
  bridgeSelectedKeys: Set<string>;
  onRateCard: (
    cardId: number,
    rating: FsrsRating
  ) => Promise<EnrichedLabCard | null>;
  onUpdateCard: (
    cardId: number,
    patch: { meaning?: string; note?: string }
  ) => Promise<boolean>;
  onDeleteCard: (cardId: number) => Promise<boolean>;
  onToggleBridgePick: (card: EnrichedLabCard) => void;
}

const RATING_BUTTONS: Array<{
  rating: FsrsRating;
  label: string;
  cls: string;
}> = [
  {
    rating: "again",
    label: "忘了",
    cls: "border-[var(--wrong)]/35 bg-[var(--wrong-soft)] text-[var(--wrong)] hover:border-[var(--wrong)]",
  },
  {
    rating: "hard",
    label: "模糊",
    cls: "border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500",
  },
  {
    rating: "good",
    label: "记住",
    cls: "border-[var(--correct)]/35 bg-[var(--correct-soft)] text-[var(--correct)] hover:border-[var(--correct)]",
  },
  {
    rating: "easy",
    label: "太熟",
    cls: "border-sky-300 bg-sky-50 text-sky-800 hover:border-sky-500",
  },
];

const RATING_LABELS: Record<FsrsRating, string> = {
  again: "忘了",
  hard: "模糊",
  good: "记住",
  easy: "太熟",
};

const STATE_LABELS: Record<string, string> = {
  new: "新卡",
  learning: "学习中",
  review: "稳固期",
  relearning: "重学中",
};

function renderHighlightedSentence(sentence: string, expression: string) {
  const clean = expression.trim();
  if (!clean) return sentence;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = sentence.split(new RegExp(`(${escaped})`, "gi"));
  if (parts.length <= 1) return sentence;
  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark
        key={idx}
        className="rounded-xs bg-[var(--accent-soft)] px-1 py-0.5 font-semibold text-[var(--accent)] underline decoration-[var(--accent)]/60 decoration-2 underline-offset-4"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function formatMsRange(startMs: number, endMs: number): string {
  const fmt = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  return `${fmt(startMs)}–${fmt(endMs)}`;
}

export function SentenceMiningDeck({
  cards,
  loading,
  bridgeSelectedKeys,
  onRateCard,
  onUpdateCard,
  onDeleteCard,
  onToggleBridgePick,
}: SentenceMiningDeckProps) {
  const [filter, setFilter] = useState<DeckFilter>("all");
  const [query, setQuery] = useState("");
  const [blindReview, setBlindReview] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  // Anchors cards rated during the active "due" pass so consecutive ratings never shift the next card under the thumb
  const [sessionRated, setSessionRated] = useState<
    Record<number, { rating: FsrsRating; nextLabel: string }>
  >({});
  const [openAudioCardId, setOpenAudioCardId] = useState<number | null>(null);
  const [ratingBusyId, setRatingBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editMeaning, setEditMeaning] = useState("");
  const [editNote, setEditNote] = useState("");

  const todayKey = getLocalTodayKey();
  const normalizedQuery = query.trim().toLowerCase();

  const matchesSearch = (card: EnrichedLabCard, q: string) => {
    if (!q) return true;
    const hay =
      `${card.expression} ${card.meaning} ${card.sentenceEn} ${card.sentenceZh} ${card.paperId} ${card.note}`.toLowerCase();
    return hay.includes(q);
  };

  const counts = useMemo(() => {
    let today = 0;
    let due = 0;
    let searchAll = 0;
    let searchToday = 0;
    let searchDue = 0;

    for (const c of cards) {
      const isToday =
        isIsoOnDateKey(c.createdAt, todayKey) ||
        isIsoOnDateKey(c.updatedAt, todayKey);
      const hit = matchesSearch(c, normalizedQuery);
      if (isToday) today += 1;
      if (c.isDue) due += 1;
      if (hit) {
        searchAll += 1;
        if (isToday) searchToday += 1;
        if (c.isDue) searchDue += 1;
      }
    }
    return {
      today,
      due,
      all: cards.length,
      searchToday,
      searchDue,
      searchAll,
    };
  }, [cards, todayKey, normalizedQuery]);

  const filteredCards = useMemo(() => {
    return cards.filter((card) => {
      if (filter === "due") {
        // Keep cards rated in this pass anchored in-place until user clears or switches filter
        if (!card.isDue && !sessionRated[card.id]) return false;
      }
      if (
        filter === "today" &&
        !isIsoOnDateKey(card.createdAt, todayKey) &&
        !isIsoOnDateKey(card.updatedAt, todayKey)
      ) {
        return false;
      }
      return matchesSearch(card, normalizedQuery);
    });
  }, [cards, filter, normalizedQuery, todayKey, sessionRated]);

  const anchoredDueCount = useMemo(() => {
    if (filter !== "due") return 0;
    return filteredCards.filter((c) => !c.isDue && Boolean(sessionRated[c.id]))
      .length;
  }, [filter, filteredCards, sessionRated]);

  const allVisibleRevealed =
    blindReview &&
    filteredCards.length > 0 &&
    filteredCards.every((c) => Boolean(revealedIds[c.id]));

  const handleSwitchFilter = (next: DeckFilter) => {
    setFilter(next);
    setSessionRated({});
  };

  const handleRate = async (card: EnrichedLabCard, rating: FsrsRating) => {
    if (ratingBusyId !== null) return;
    setRatingBusyId(card.id);
    try {
      const updated = await onRateCard(card.id, rating);
      if (!updated) return;
      const nextLabel = formatFsrsInterval(updated.scheduledDays);
      setSessionRated((prev) => ({
        ...prev,
        [card.id]: { rating, nextLabel },
      }));
      // Automatically reveal meaning after rating in blind-mask mode so user verifies their recall
      if (blindReview) {
        setRevealedIds((prev) => ({ ...prev, [card.id]: true }));
      }
    } finally {
      setRatingBusyId(null);
    }
  };

  return (
    <section
      aria-label="真题语境挖句本"
      className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-balance text-lg font-bold tracking-tight text-[var(--ink)] sm:text-xl">
            真题语境挖句本
          </h2>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            以完整真题句子为单位沉淀表达，支持原声片段回听与 FSRS 4 级记忆调度。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setBlindReview((v) => !v);
              setRevealedIds({});
            }}
            aria-pressed={blindReview}
            className={`lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold ${
              blindReview
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            {blindReview ? (
              <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{blindReview ? "自测遮罩已开" : "开启释义遮罩"}</span>
          </button>

          {blindReview && filteredCards.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (allVisibleRevealed) {
                  setRevealedIds({});
                } else {
                  const next: Record<number, boolean> = {};
                  for (const c of filteredCards) next[c.id] = true;
                  setRevealedIds(next);
                }
              }}
              className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {allVisibleRevealed ? "全部重新遮罩" : "全部揭示"}
            </button>
          )}
        </div>
      </div>

      {/* Filter Pills + Search */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="语境卡筛选">
          {(
            [
              {
                id: "today",
                label: "今日挖句",
                count: normalizedQuery ? counts.searchToday : counts.today,
              },
              {
                id: "due",
                label: "到期复习",
                count: normalizedQuery ? counts.searchDue : counts.due,
              },
              {
                id: "all",
                label: "全部",
                count: normalizedQuery ? counts.searchAll : counts.all,
              },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSwitchFilter(tab.id)}
                className={`lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold tabular-nums ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <span>{tab.label}</span>
                <span className="rounded-full bg-[var(--paper-surface)] px-1.5 py-0.5 text-[11px]">
                  {tab.count}
                </span>
              </button>
            );
          })}

          {anchoredDueCount > 0 && (
            <button
              type="button"
              onClick={() => setSessionRated({})}
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--correct)]/35 bg-[var(--correct-soft)] px-3 text-xs font-semibold text-[var(--correct)] tabular-nums"
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>收起本轮已评 ({anchoredDueCount})</span>
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <label htmlFor="lab-deck-search" className="sr-only">
            搜索挖句本
          </label>
          <input
            id="lab-deck-search"
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索词块、原句或套卷…"
            className={`min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-2 pl-9 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 sm:text-xs ${
              query ? "pr-12" : "pr-3"
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="清空搜索"
              className="lab-tappable absolute top-1/2 right-0.5 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {normalizedQuery && (
        <div
          role="status"
          aria-live="polite"
          data-deck-search-status="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs text-[var(--ink-muted)] tabular-nums"
        >
          <span>
            搜索「<strong className="break-all text-[var(--ink)]">{query.trim()}</strong>
            」：当前视图匹配{" "}
            <strong className="text-[var(--accent)]">{filteredCards.length}</strong> /{" "}
            {cards.length} 张
          </span>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="lab-tappable inline-flex min-h-[44px] items-center rounded-lg px-2.5 font-semibold text-[var(--accent)] hover:underline"
          >
            清空搜索
          </button>
        </div>
      )}

      {/* Cards List */}
      {loading ? (
        <div className="flex min-h-[160px] items-center justify-center gap-2 text-sm text-[var(--ink-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>加载语境挖句本…</span>
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-8 text-center">
          <p className="text-sm font-medium text-[var(--ink)]">
            {cards.length === 0
              ? "还没有收藏语境卡"
              : filter === "due"
                ? "当前没有到期复习的卡片"
                : "当前筛选条件下暂无匹配卡片"}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {cards.length === 0
              ? "先在「今日 2 分钟热身」或「阅读长难句快拆」里挖出第一句真题表达吧。"
              : "可切换「全部」查看已沉淀的全部语境卡。"}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredCards.map((card) => {
            const hasAudioClip =
              card.sourceKind === "listening" &&
              typeof card.startMs === "number" &&
              typeof card.endMs === "number" &&
              card.endMs > card.startMs;
            const isMasked = blindReview && !revealedIds[card.id];
            const isPicked = bridgeSelectedKeys.has(`card:${card.id}`);
            const isEditing = editingId === card.id;
            const isRating = ratingBusyId === card.id;
            const ratedInfo = sessionRated[card.id];
            const isAnchoredDone = filter === "due" && !card.isDue && Boolean(ratedInfo);

            return (
              <article
                key={card.id}
                data-deck-card-id={card.id}
                data-session-rated={ratedInfo ? ratedInfo.rating : undefined}
                className={`space-y-3.5 rounded-xl border p-4 transition-colors sm:p-5 ${
                  isAnchoredDone
                    ? "border-[var(--correct)]/35 bg-[var(--paper-bg)]/75"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)]"
                }`}
              >
                {ratedInfo && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--correct)]/30 bg-[var(--correct-soft)]/70 px-3 py-1.5 text-[11px] font-medium text-[var(--correct)]">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        本轮已评「{RATING_LABELS[ratedInfo.rating]}」
                        {ratedInfo.nextLabel ? ` · 下次 ${ratedInfo.nextLabel}` : ""}
                        {isAnchoredDone ? "（暂留原位防误触）" : ""}
                      </span>
                    </span>
                    <span className="tabular-nums opacity-85">
                      稳定度 {card.stability.toFixed(1)} 天
                    </span>
                  </div>
                )}

                {/* 1. Clean Top Bar: Target Expression + State + Quiet Utility Controls */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <h3
                        translate="no"
                        className="break-words text-base font-bold tracking-tight text-[var(--ink)] sm:text-lg"
                      >
                        {card.expression}
                      </h3>
                      {card.phonetic && (
                        <span
                          translate="no"
                          className="font-mono text-xs text-[var(--ink-muted)]"
                        >
                          {card.phonetic}
                        </span>
                      )}
                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          card.isDue
                            ? "border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)]"
                        }`}
                      >
                        {card.isDue
                          ? "待复习"
                          : STATE_LABELS[card.state] ?? card.state}
                      </span>
                    </div>
                  </div>

                  {/* Quiet Edit / Delete Controls */}
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditing) {
                          setEditingId(null);
                        } else {
                          setEditingId(card.id);
                          setEditMeaning(card.meaning);
                          setEditNote(card.note);
                        }
                      }}
                      aria-label="编辑释义与笔记"
                      className="lab-tappable inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    {confirmDeleteId === card.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteCard(card.id);
                          }}
                          className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl bg-[var(--wrong)] px-3 text-xs font-semibold text-white"
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2.5 text-xs text-[var(--ink-muted)]"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(card.id)}
                        aria-label="删除语境卡"
                        className="lab-tappable inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:border-[var(--wrong)]/40 hover:text-[var(--wrong)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 2. Hero Content: Full Context Sentence with Soft Highlight */}
                <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 py-3.5 sm:px-4">
                  <p className="font-reading max-w-[68ch] break-words text-sm text-[var(--ink)] sm:text-base">
                    {renderHighlightedSentence(card.sentenceEn, card.expression)}
                  </p>
                </div>

                {/* 3. Meaning & Note (or Self-Test Mask Trigger) */}
                {isEditing ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ok = await onUpdateCard(card.id, {
                        meaning: editMeaning.trim(),
                        note: editNote.trim(),
                      });
                      if (ok) setEditingId(null);
                    }}
                    className="space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3"
                  >
                    <input
                      type="text"
                      aria-label="编辑语境释义"
                      value={editMeaning}
                      onChange={(e) => setEditMeaning(e.target.value)}
                      placeholder="语境释义…"
                      className="min-h-[44px] w-full rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 text-base text-[var(--ink)] sm:text-xs"
                    />
                    <input
                      type="text"
                      aria-label="编辑个人笔记或造句草稿"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="个人笔记 / 造句草稿…"
                      className="min-h-[44px] w-full rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 text-base text-[var(--ink)] sm:text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
                      >
                        保存修改
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl border border-[var(--paper-border)] px-3.5 text-xs text-[var(--ink-muted)]"
                      >
                        取消
                      </button>
                    </div>
                  </form>
                ) : isMasked ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [card.id]: true }))
                      }
                      className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-dashed border-[var(--accent)]/45 bg-[var(--paper-surface)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      <Eye className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>先回想再点此揭示释义</span>
                    </button>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      评分后也会自动揭示核对
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1.5 break-words text-xs text-[var(--ink-muted)]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 leading-relaxed text-[var(--ink)]">
                        <span className="font-semibold text-[var(--ink-muted)]">
                          释义：
                        </span>
                        {card.meaning || "（未填释义，点右上角铅笔补充）"}
                      </p>
                      {blindReview && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => ({ ...prev, [card.id]: false }))
                          }
                          className="lab-tappable inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        >
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>重新遮罩</span>
                        </button>
                      )}
                    </div>
                    {card.sentenceZh && (
                      <p className="leading-relaxed">译文：{card.sentenceZh}</p>
                    )}
                    {card.note && (
                      <p className="rounded-lg bg-[var(--paper-subtle)] px-3 py-2 text-[var(--ink)]">
                        笔记：{card.note}
                      </p>
                    )}
                  </div>
                )}

                {/* 4. Calm Single-line Meta + Primary Study Actions */}
                <div className="flex flex-col gap-2.5 border-t border-[var(--paper-border)]/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <div
                    title={`FSRS 记忆参数：稳定度 ${card.stability.toFixed(1)} 天 · 难度 ${card.difficulty.toFixed(1)}`}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-muted)] tabular-nums"
                  >
                    <code translate="no" className="font-mono text-[var(--ink)]/80">
                      {card.paperId}
                    </code>
                    {hasAudioClip && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>音频 {formatMsRange(card.startMs!, card.endMs!)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      稳 {card.stability.toFixed(1)}d / 难 {card.difficulty.toFixed(1)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>已练 {card.reps} 次</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {hasAudioClip && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenAudioCardId((prev) =>
                            prev === card.id ? null : card.id
                          )
                        }
                        aria-expanded={openAudioCardId === card.id}
                        className={`lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                          openAudioCardId === card.id
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink)] hover:border-[var(--accent)]/50"
                        }`}
                      >
                        <Headphones className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                        <span>
                          {openAudioCardId === card.id ? "收起音频" : "回听原声"}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleBridgePick(card)}
                      aria-pressed={isPicked}
                      className={`lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-medium ${
                        isPicked
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      }`}
                    >
                      {isPicked ? (
                        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{isPicked ? "已入拷问" : "AI 拷问"}</span>
                    </button>

                    <Link
                      href={`/practice/${encodeURIComponent(card.paperId)}`}
                      className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      <span>原卷</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                {/* Inline Audio Clip Replay */}
                {hasAudioClip && openAudioCardId === card.id && (
                  <LabAudioClipPlayer
                    audioUrl={card.audioUrl}
                    startMs={card.startMs!}
                    endMs={card.endMs!}
                    fallbackText={card.sentenceEn}
                    compact
                  />
                )}

                {/* 5. 4-Level FSRS Rating Bar with Next-Interval Preview */}
                <div
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  role="group"
                  aria-label={`为 ${card.expression} 评分`}
                >
                  {RATING_BUTTONS.map((btn) => {
                    const preview = card.intervalPreviews[btn.rating];
                    return (
                      <button
                        key={btn.rating}
                        type="button"
                        disabled={isRating}
                        onClick={() => void handleRate(card, btn.rating)}
                        className={`lab-tappable flex min-h-[44px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-xs font-semibold disabled:opacity-60 ${btn.cls}`}
                      >
                        <span>{btn.label}</span>
                        <span className="text-[10px] font-normal opacity-85 tabular-nums">
                          {preview?.label ?? ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
