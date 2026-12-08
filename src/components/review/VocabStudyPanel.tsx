"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Keyboard,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
  XCircle,
} from "lucide-react";
import type { VocabEntryRow } from "@/lib/db/schema";
import {
  computeNextSm2,
  formatIntervalLabel,
  type Sm2Rating,
} from "@/lib/vocab/sm2";

export type VocabStudyMode = "flashcard" | "dictation";

interface VocabStudyPanelProps {
  mode: VocabStudyMode;
  queue: VocabEntryRow[];
  onRated: (updated: VocabEntryRow) => void;
  onSpeak: (word: string) => void;
  onClose: () => void;
  onError?: (message: string) => void;
}

function maskWordInSentence(sentence: string, word: string): string {
  if (!sentence || !word) return sentence;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return sentence.replace(new RegExp(`\\b${escaped}[a-z]*\\b`, "gi"), "______");
}

export function VocabStudyPanel({
  mode,
  queue,
  onRated,
  onSpeak,
  onClose,
  onError,
}: VocabStudyPanelProps) {
  // Snapshot both queue IDs and entry objects for the current session so parent queue
  // recalculation after `onRated` never blanks out in-progress or re-queued cards.
  const [sessionIds, setSessionIds] = useState<number[]>(() =>
    queue.map((v) => v.id)
  );
  const [sessionItems, setSessionItems] = useState<Record<number, VocabEntryRow>>(
    () => Object.fromEntries(queue.map((v) => [v.id, v]))
  );
  const [currentIdx, setCurrentIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [pendingIds, setPendingIds] = useState<Record<number, boolean>>({});
  const [inFlightCount, setInFlightCount] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const pendingIdsRef = useRef<Set<number>>(new Set());

  // Dictation state
  const [typed, setTyped] = useState("");
  const [dictationChecked, setDictationChecked] = useState<
    null | { correct: boolean; expected: string }
  >(null);
  const [showHint, setShowHint] = useState(false);

  // Session stats
  const [reviewedCount, setReviewedCount] = useState(0);
  const [goodCount, setGoodCount] = useState(0);

  const currentItem =
    currentIdx < sessionIds.length
      ? sessionItems[sessionIds[currentIdx]] ?? null
      : null;

  const isFinished = sessionIds.length === 0 || currentIdx >= sessionIds.length;
  const isCurrentPending = currentItem ? Boolean(pendingIds[currentItem.id]) : false;

  const previewIntervals = useMemo(() => {
    if (!currentItem) return null;
    return {
      again: formatIntervalLabel(computeNextSm2(currentItem, "again").intervalDays),
      hard: formatIntervalLabel(computeNextSm2(currentItem, "hard").intervalDays),
      good: formatIntervalLabel(computeNextSm2(currentItem, "good").intervalDays),
      easy: formatIntervalLabel(computeNextSm2(currentItem, "easy").intervalDays),
    };
  }, [currentItem]);

  const advanceCard = (requeueCurrent: boolean, targetId?: number) => {
    if (requeueCurrent && targetId !== undefined) {
      setSessionIds((prev) => [...prev, targetId]);
    }
    setCurrentIdx((i) => i + 1);
    setRevealed(false);
    setTyped("");
    setDictationChecked(null);
    setShowHint(false);
  };

  const handleRate = async (rating: Sm2Rating) => {
    if (!currentItem) return;
    if (pendingIdsRef.current.has(currentItem.id)) return;

    const prevIdx = currentIdx;
    const prevItem = currentItem;
    const prevRevealed = revealed;
    const requeued = rating === "again";
    const wasGood = rating === "good" || rating === "easy";

    pendingIdsRef.current.add(prevItem.id);
    setPendingIds((prev) => ({ ...prev, [prevItem.id]: true }));
    setInFlightCount((c) => c + 1);
    setLocalError(null);

    // Optimistic SM-2 calculation & immediate card flip
    const now = new Date();
    const nextSm2 = computeNextSm2(prevItem, rating, now);
    const optimisticItem: VocabEntryRow = {
      ...prevItem,
      reviewCount: nextSm2.reviewCount,
      easeFactor: nextSm2.easeFactor,
      intervalDays: nextSm2.intervalDays,
      nextReviewAt: nextSm2.nextReviewAt,
      mastered: nextSm2.mastered,
      updatedAt: now.toISOString(),
    };

    setSessionItems((prev) => ({
      ...prev,
      [prevItem.id]: optimisticItem,
    }));
    onRated(optimisticItem);
    setReviewedCount((c) => c + 1);
    if (wasGood) {
      setGoodCount((c) => c + 1);
    }
    advanceCard(requeued, prevItem.id);

    try {
      const res = await fetch("/api/review/vocab", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: prevItem.id, rating }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as { item?: VocabEntryRow };
      if (!json.item) {
        throw new Error("Missing updated vocab item");
      }
      const updatedItem = json.item;
      setSessionItems((prev) => ({
        ...prev,
        [updatedItem.id]: updatedItem,
      }));
      onRated(updatedItem);
    } catch {
      // Rollback optimistic update and restore the failed card
      setSessionItems((prev) => ({
        ...prev,
        [prevItem.id]: prevItem,
      }));
      onRated(prevItem);
      if (requeued) {
        setSessionIds((prev) => {
          const lastIdx = prev.lastIndexOf(prevItem.id);
          if (lastIdx > prevIdx) {
            return [...prev.slice(0, lastIdx), ...prev.slice(lastIdx + 1)];
          }
          return prev;
        });
      }
      setReviewedCount((c) => Math.max(0, c - 1));
      if (wasGood) {
        setGoodCount((c) => Math.max(0, c - 1));
      }
      setCurrentIdx(prevIdx);
      setRevealed(prevRevealed);
      const errMessage = `「${prevItem.word}」复习记录保存失败，已回滚，请重试`;
      setLocalError(errMessage);
      onError?.(errMessage);
    } finally {
      pendingIdsRef.current.delete(prevItem.id);
      setPendingIds((prev) => {
        const next = { ...prev };
        delete next[prevItem.id];
        return next;
      });
      setInFlightCount((c) => Math.max(0, c - 1));
    }
  };

  const handleCheckDictation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentItem || dictationChecked) return;
    const normalizedInput = typed.trim().toLowerCase();
    const expected = currentItem.word.trim().toLowerCase();
    const correct = normalizedInput === expected;
    setDictationChecked({ correct, expected: currentItem.word });
    setRevealed(true);
    onSpeak(currentItem.word);
  };

  const handleRestart = () => {
    setSessionIds(queue.map((v) => v.id));
    setSessionItems(Object.fromEntries(queue.map((v) => [v.id, v])));
    setCurrentIdx(0);
    setRevealed(false);
    setTyped("");
    setDictationChecked(null);
    setShowHint(false);
    setReviewedCount(0);
    setGoodCount(0);
    setLocalError(null);
  };

  return (
    <section className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--paper-surface)] p-5 shadow-sm">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            {mode === "flashcard" ? (
              <Layers className="h-4 w-4" />
            ) : (
              <Keyboard className="h-4 w-4" />
            )}
          </span>
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
              <span>
                {mode === "flashcard"
                  ? "SM-2 间隔重复闪卡复习"
                  : "听写拼写自测模式"}
              </span>
              {inFlightCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--paper-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>保存中</span>
                </span>
              )}
            </div>
            <div className="text-[11px] text-[var(--ink-muted)]">
              {isFinished
                ? `本轮已完成 ${reviewedCount} 次复习`
                : `进度 ${Math.min(currentIdx + 1, sessionIds.length)} / ${sessionIds.length}`}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          <X className="h-3.5 w-3.5" />
          <span>退出复习</span>
        </button>
      </div>

      {localError && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{localError}</span>
          </span>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            className="rounded p-0.5 hover:bg-rose-100"
            aria-label="关闭错误提示"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {isFinished ? (
        <div className="space-y-4 py-6 text-center">
          <Sparkles className="mx-auto h-9 w-9 text-[var(--correct)]" />
          <div>
            <div className="text-base font-bold text-[var(--ink)]">
              本轮生词复习完成！
            </div>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              共复习 {reviewedCount} 次，其中掌握/顺利回忆 {goodCount} 次。系统已按 SM-2 记忆曲线自动安排下次复习时间。
            </p>
          </div>
          <div className="flex justify-center gap-2">
            {queue.length > 0 && (
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>再来一轮</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-95"
            >
              返回生词列表
            </button>
          </div>
        </div>
      ) : currentItem ? (
        <div className="mx-auto max-w-2xl space-y-4">
          {/* Card Body */}
          <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-5 sm:p-6">
            {mode === "flashcard" ? (
              <div className="space-y-3 text-center">
                <div className="flex items-center justify-center gap-2.5">
                  <span className="font-reading text-2xl font-bold text-[var(--ink)] sm:text-3xl">
                    {currentItem.word}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSpeak(currentItem.word)}
                    className="rounded-xl border border-[var(--paper-border)] bg-white p-2 text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                    title="朗读发音"
                    aria-label="朗读发音"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                </div>
                {currentItem.phonetic && (
                  <div className="text-xs text-[var(--ink-muted)]">
                    {currentItem.phonetic}
                  </div>
                )}
                {currentItem.contextSentence && (
                  <p className="font-reading mx-auto max-w-xl rounded-xl bg-white/90 px-4 py-2.5 text-xs italic leading-relaxed text-[var(--ink-muted)]">
                    “{currentItem.contextSentence}”
                  </p>
                )}

                {revealed ? (
                  <div className="mt-4 rounded-xl border border-[var(--accent)]/20 bg-white p-4 text-sm font-medium text-[var(--ink)]">
                    {currentItem.meaning}
                  </div>
                ) : (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRevealed(true);
                        onSpeak(currentItem.word);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ink)] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--accent)]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>显示释义</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* Dictation Mode */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                    听发音 + 看释义，拼写英文单词
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowHint(true)}
                      className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      {showHint
                        ? `提示：${currentItem.word.slice(0, 2)}___ (${currentItem.word.length} 字母)`
                        : "首字母提示"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSpeak(currentItem.word)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-white hover:brightness-95"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>播放发音</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-white p-4 text-center text-base font-semibold text-[var(--ink)]">
                  {currentItem.meaning}
                </div>

                {currentItem.contextSentence && (
                  <p className="font-reading rounded-xl bg-white/80 px-4 py-2.5 text-xs italic leading-relaxed text-[var(--ink-muted)]">
                    “{maskWordInSentence(currentItem.contextSentence, currentItem.word)}”
                  </p>
                )}

                <form onSubmit={handleCheckDictation} className="flex gap-2">
                  <input
                    type="text"
                    autoFocus
                    disabled={Boolean(dictationChecked)}
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="输入对应的英文单词后按回车..."
                    className="font-reading flex-1 rounded-xl border border-[var(--paper-border)] bg-white px-4 py-2.5 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-75"
                  />
                  {!dictationChecked && (
                    <button
                      type="submit"
                      disabled={!typed.trim()}
                      className="rounded-xl bg-[var(--ink)] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--accent)] disabled:opacity-40"
                    >
                      核对
                    </button>
                  )}
                </form>

                {dictationChecked && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
                      dictationChecked.correct
                        ? "border-emerald-200 bg-[var(--correct-soft)] text-[var(--correct)]"
                        : "border-rose-200 bg-[var(--wrong-soft)] text-[var(--wrong)]"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {dictationChecked.correct ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span>拼写完全正确：{dictationChecked.expected}</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4" />
                          <span>
                            拼写有误 · 正确拼写：
                            <strong className="font-reading ml-1 text-sm underline">
                              {dictationChecked.expected}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                    {currentItem.phonetic && (
                      <span className="opacity-80">{currentItem.phonetic}</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* SM-2 Rating Controls (after reveal / dictation check) */}
          {revealed && previewIntervals && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  {
                    rating: "again",
                    label: "没记住",
                    sub: previewIntervals.again,
                    cls: "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100",
                  },
                  {
                    rating: "hard",
                    label: "有点模糊",
                    sub: previewIntervals.hard,
                    cls: "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100",
                  },
                  {
                    rating: "good",
                    label: "记住了",
                    sub: previewIntervals.good,
                    cls: "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
                  },
                  {
                    rating: "easy",
                    label: "秒答掌握",
                    sub: previewIntervals.easy,
                    cls: "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100",
                  },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.rating}
                  type="button"
                  disabled={isCurrentPending}
                  onClick={() => handleRate(btn.rating)}
                  className={`flex flex-col items-center rounded-xl border px-3 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${btn.cls}`}
                >
                  <span>{btn.label}</span>
                  <span className="mt-0.5 text-[10px] font-normal opacity-80">
                    {btn.sub}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
