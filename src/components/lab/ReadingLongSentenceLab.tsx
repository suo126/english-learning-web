"use client";

import { useEffect, useState } from "react";
import {
  BookmarkPlus,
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
      <div className="flex flex-wrap items-center gap-1.5 border-y border-[var(--paper-border)] py-3">
        {items.map((item, idx) => {
          const active = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              aria-pressed={active}
              className={`lab-tappable inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold tabular-nums ${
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
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span className="font-medium text-[var(--ink)]">
              {current.paperTitle} · {current.sectionLabel}
            </span>
            <span translate="no" className="font-mono text-[11px] tabular-nums">
              {current.paperId} / {current.sentenceId} · {current.wordCount} words
            </span>
          </div>

          <blockquote className="font-reading rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-base leading-relaxed text-[var(--ink)] sm:p-5 sm:text-lg">
            {current.en}
          </blockquote>

          {/* Step 1: User's own backbone breakdown */}
          <div className="space-y-2">
            <label
              htmlFor="lab-reading-backbone"
              className="block text-xs font-semibold text-[var(--ink)]"
            >
              第 1 步：先用你自己的话拆出主干（谁 + 做了什么 + 修饰/转折逻辑）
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
              onClick={() => setRevealed(true)}
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white shadow-xs hover:opacity-95"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {revealed ? "已展开参考译文与精析" : "对照参考译文与结构精析"}
              </span>
            </button>
          </div>

          {/* Step 2: Reference Translation + Clause Hints + Save/Bridge Expressions */}
          {revealed && (
            <div className="space-y-4 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3.5">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">
                    你拆出的主干
                  </p>
                  <p className="text-sm leading-relaxed text-[var(--ink)]">
                    {userBackbone.trim() || "（未填写，下次建议先写 1 句再对照效果翻倍）"}
                  </p>
                </div>

                <div className="space-y-1.5 rounded-xl border border-[var(--correct)]/30 bg-[var(--correct-soft)]/60 p-3.5">
                  <p className="text-xs font-semibold text-[var(--correct)]">
                    参考译文
                  </p>
                  <p className="text-sm leading-relaxed text-[var(--ink)]">
                    {current.zh || "本卷暂未内置该句中文译文，可结合下方结构信号精读。"}
                  </p>
                </div>
              </div>

              {/* Structural clause hints */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--ink)]">
                  句式结构信号
                </p>
                <div className="flex flex-wrap gap-2">
                  {current.clauseHints.map((hint) => (
                    <span
                      key={hint.marker}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2.5 py-1 text-xs"
                    >
                      <code
                        translate="no"
                        className="font-mono font-semibold text-[var(--accent)]"
                      >
                        {hint.marker}
                      </code>
                      <span className="text-[var(--ink-muted)]">{hint.role}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* High-value expressions -> Save as Card or Send to AI */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--ink)]">
                  本句核心词块（一键收藏进挖句本，或直接送去 AI 造句拷问）
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {current.keyExpressions.map((expr) => {
                    const key = `${expr.word.toLowerCase()}::${current.paperId}::${current.sentenceId}`;
                    const isSaved = savedCardKeys.has(key);
                    const isSaving = savingExpr === expr.word;
                    return (
                      <div
                        key={expr.word}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <span
                            translate="no"
                            className="text-sm font-bold text-[var(--ink)]"
                          >
                            {expr.word}
                          </span>
                          {expr.meaning && (
                            <p className="truncate text-[11px] text-[var(--ink-muted)]">
                              {expr.meaning}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              void handleSaveExpression(expr.word, expr.meaning)
                            }
                            className={`lab-tappable inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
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
                            className="lab-tappable inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 text-xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]/50"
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
