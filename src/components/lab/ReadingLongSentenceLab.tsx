"use client";

import { useEffect, useState } from "react";
import {
  BookmarkPlus,
  BookMarked,
  Check,
  Eye,
  Loader2,
  RefreshCw,
  Sparkles,
  Split,
} from "lucide-react";
import type {
  LabPaperOption,
  LabReadingLongSentence,
} from "@/lib/lab/content";

interface ReadingLongSentenceLabProps {
  items: LabReadingLongSentence[];
  readingPapers: LabPaperOption[];
  selectedPaperId: string;
  loading: boolean;
  savedCardKeys: Set<string>;
  onSelectPaper: (paperId: string) => void;
  onRefreshBatch: () => void;
  onSaveCard: (payload: {
    expression: string;
    meaning: string;
    sentenceEn: string;
    sentenceZh: string;
    sourceKind: "reading";
    paperId: string;
    paperTitle: string;
    unitId: string;
    sentenceId: string;
    note: string;
  }) => Promise<boolean>;
  onSendToBridge: (item: {
    expression: string;
    meaning: string;
    sentenceEn: string;
    paperId: string;
    note?: string;
  }) => void;
  onOpenDeck: () => void;
}

const CLAUSE_HIGHLIGHT_RE =
  /(\b(?:which|who|whom|whose|although|though|even though|whereas|while|because|since|as long as|given that|when|whenever|before|after|until|once|if|unless|whether|that)\b|—|–|;|:)/gi;

function renderSentenceWithClauseHighlights(sentence: string) {
  const parts = sentence.split(CLAUSE_HIGHLIGHT_RE);
  if (parts.length <= 1) return sentence;
  return parts.map((part, idx) => {
    if (!part) return null;
    CLAUSE_HIGHLIGHT_RE.lastIndex = 0;
    if (CLAUSE_HIGHLIGHT_RE.test(part)) {
      return (
        <mark
          key={idx}
          className="rounded bg-[var(--accent-soft)] px-1 py-0.5 font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/35"
        >
          {part}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function ReadingLongSentenceLab({
  items,
  readingPapers,
  selectedPaperId,
  loading,
  savedCardKeys,
  onSelectPaper,
  onRefreshBatch,
  onSaveCard,
  onSendToBridge,
  onOpenDeck,
}: ReadingLongSentenceLabProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [userBackbone, setUserBackbone] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [savingExpr, setSavingExpr] = useState<string | null>(null);

  const current = items[activeIdx] ?? items[0] ?? null;

  useEffect(() => {
    setActiveIdx(0);
  }, [items]);

  useEffect(() => {
    setUserBackbone("");
    setRevealed(false);
  }, [current?.id]);

  const handleSaveExpression = async (word: string, meaning: string) => {
    if (!current || savingExpr) return;
    setSavingExpr(word);
    try {
      await onSaveCard({
        expression: word,
        meaning,
        sentenceEn: current.en,
        sentenceZh: current.zh,
        sourceKind: "reading",
        paperId: current.paperId,
        paperTitle: current.paperTitle,
        unitId: current.unitId,
        sentenceId: current.sentenceId,
        note: userBackbone.trim()
          ? `主干自拆：${userBackbone.trim()}`
          : "",
      });
    } finally {
      setSavingExpr(null);
    }
  };

  return (
    <section
      aria-label="实验性阅读长难句快拆"
      className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6"
    >
      {/* Header + Paper Picker */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
            <Split className="h-3 w-3" aria-hidden="true" />
            <span>阅读长难句快拆</span>
          </div>
          <h2 className="mt-1.5 text-lg font-bold tracking-tight text-[var(--ink)] sm:text-xl">
            先自己拆主干 → 再对照精析 → 沉淀表达送去 AI 拷问
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="lab-reading-paper-select" className="sr-only">
            选择阅读套卷
          </label>
          <select
            id="lab-reading-paper-select"
            value={selectedPaperId}
            onChange={(e) => onSelectPaper(e.target.value)}
            className="min-h-[44px] max-w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 py-2 text-base text-[var(--ink)] sm:max-w-[220px] sm:text-xs"
          >
            {readingPapers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onRefreshBatch}
            disabled={loading}
            className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>随机换一批</span>
          </button>
        </div>
      </div>

      {/* Sentence selector pills */}
      <div
        role="group"
        aria-label="本批阅读长难句切换"
        className="flex flex-wrap items-center gap-1.5 border-y border-[var(--paper-border)] py-3"
      >
        {items.map((item, idx) => {
          const active = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              aria-pressed={active}
              className={`lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold tabular-nums ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <span>长句 {idx + 1}</span>
              <span className="text-[10px] font-normal opacity-80">
                {item.wordCount} 词
              </span>
            </button>
          );
        })}
        {loading && items.length > 0 && (
          <span
            role="status"
            aria-live="polite"
            className="ml-auto inline-flex items-center gap-1.5 text-xs text-[var(--accent)]"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>正在切换套卷长难句…</span>
          </span>
        )}
      </div>

      {loading && items.length === 0 ? (
        <div className="flex min-h-[180px] items-center justify-center gap-2 text-sm text-[var(--ink-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>抽取阅读长难句…</span>
        </div>
      ) : !current ? (
        <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-6 text-center text-sm text-[var(--ink-muted)]">
          当前套卷暂无符合长度的长难句，请切换套卷或随机换一批。
        </div>
      ) : (
        <div
          aria-busy={loading}
          className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span className="min-w-0 break-words font-medium text-[var(--ink)]">
              {current.paperTitle} · {current.sectionLabel}
            </span>
            <span translate="no" className="font-mono text-[11px] tabular-nums">
              {current.paperId} / {current.sentenceId} · {current.wordCount} words
            </span>
          </div>

          <blockquote className="font-reading break-words rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-base leading-relaxed text-[var(--ink)] sm:p-5 sm:text-lg">
            {revealed
              ? renderSentenceWithClauseHighlights(current.en)
              : current.en}
          </blockquote>

          {/* Step 1: User's own backbone breakdown */}
          <div className="space-y-2">
            <label
              htmlFor="lab-reading-backbone"
              className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--ink)]"
            >
              <span className="inline-flex shrink-0 whitespace-nowrap rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent)]">
                STEP 1
              </span>
              <span>先用你自己的话拆出主干（谁 + 做了什么 + 修饰/转折逻辑）</span>
            </label>
            <textarea
              id="lab-reading-backbone"
              rows={3}
              value={userBackbone}
              onChange={(e) => setUserBackbone(e.target.value)}
              placeholder="先别急着看译文：用一两句大白话写下这句真正想说什么…"
              className="w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3 text-base leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRevealed((v) => !v)}
              aria-expanded={revealed}
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white shadow-xs hover:opacity-95"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {revealed ? "收起参考译文与结构精析" : "对照参考译文与结构精析"}
              </span>
            </button>
          </div>

          {/* Step 2: Reference Translation + Clause Hints + Save/Bridge Expressions */}
          {revealed && (
            <div className="space-y-4 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4">
              {/* Step 2A: User backbone vs Reference translation */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                  <span className="inline-flex shrink-0 whitespace-nowrap rounded-md bg-[var(--correct-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--correct)]">
                    STEP 2
                  </span>
                  <span>主干自拆 vs 参考译文对照</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3.5">
                    <p className="text-[11px] font-semibold text-[var(--ink-muted)]">
                      你拆出的主干
                    </p>
                    <p className="break-words text-sm leading-relaxed text-[var(--ink)]">
                      {userBackbone.trim() || "（未填写，下次建议先写 1 句再对照效果翻倍）"}
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-[var(--correct)]/35 bg-[var(--correct-soft)]/60 p-3.5">
                    <p className="text-[11px] font-semibold text-[var(--correct)]">
                      参考译文
                    </p>
                    <p className="break-words text-sm leading-relaxed text-[var(--ink)]">
                      {current.zh || "本卷暂未内置该句中文译文，可结合下方结构信号精读。"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Step 2B: Structural clause hints */}
              <div className="space-y-2 border-t border-[var(--paper-border)]/70 pt-3">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                  <span className="inline-flex shrink-0 whitespace-nowrap rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent)]">
                    STEP 3
                  </span>
                  <span>句式结构信号（上方原句已同步高亮引导词）</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {current.clauseHints.map((hint) => (
                    <div
                      key={hint.marker}
                      className="flex items-start gap-2 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 py-2 text-xs"
                    >
                      <code
                        translate="no"
                        className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono font-semibold text-[var(--accent)]"
                      >
                        {hint.marker}
                      </code>
                      <span className="min-w-0 leading-snug text-[var(--ink-muted)]">
                        {hint.role}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Step 2C: High-value expressions -> Save as Card or Send to AI */}
              <div className="space-y-2.5 border-t border-[var(--paper-border)]/70 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2 text-xs font-semibold text-[var(--ink)]">
                    <span className="mt-0.5 inline-flex shrink-0 whitespace-nowrap rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent)]">
                      STEP 4
                    </span>
                    <span className="min-w-0 leading-snug">
                      本句核心词块（收藏进挖句本，同步进入 AI 拷问候选池）
                    </span>
                  </div>
                  {current.keyExpressions.some((expr) =>
                    savedCardKeys.has(
                      `${expr.word.toLowerCase()}::${current.paperId}::${current.sentenceId}`
                    )
                  ) && (
                    <button
                      type="button"
                      onClick={onOpenDeck}
                      className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--correct)]/35 bg-[var(--correct-soft)] px-3 text-xs font-semibold text-[var(--correct)]"
                    >
                      <BookMarked className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>去挖句本查看</span>
                    </button>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {current.keyExpressions.map((expr) => {
                    const key = `${expr.word.toLowerCase()}::${current.paperId}::${current.sentenceId}`;
                    const isSaved = savedCardKeys.has(key);
                    const isSaving = savingExpr === expr.word;
                    return (
                      <div
                        key={expr.word}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <span
                            translate="no"
                            className="break-words text-sm font-bold text-[var(--ink)]"
                          >
                            {expr.word}
                          </span>
                          {expr.meaning && (
                            <p className="mt-0.5 break-words text-[11px] leading-snug text-[var(--ink-muted)]">
                              {expr.meaning}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              void handleSaveExpression(expr.word, expr.meaning)
                            }
                            className={`lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold ${
                              isSaved
                                ? "border-[var(--correct)]/40 bg-[var(--correct-soft)] text-[var(--correct)]"
                                : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]/50"
                            }`}
                          >
                            {isSaving ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : isSaved ? (
                              <Check className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>{isSaved ? "已收藏" : "收藏"}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onSendToBridge({
                                expression: expr.word,
                                meaning: expr.meaning,
                                sentenceEn: current.en,
                                paperId: current.paperId,
                                note: userBackbone.trim()
                                  ? `主干自拆：${userBackbone.trim()}`
                                  : undefined,
                              })
                            }
                            className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 text-xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]/50"
                          >
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            <span>拷问</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
