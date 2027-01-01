"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle, ArrowLeftRight, BookOpen, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  Crosshair, Flag, Loader2, NotebookPen, RefreshCw, Tag, Volume2, XCircle,
} from "lucide-react";
import { READING_ERROR_TAGS } from "@/lib/knowledge/reading-error-tags";
import type { AnswerCheckAudioRange, AnswerCheckResponse } from "@/lib/papers/types";
import { WrongReasonPicker } from "./WrongReasonPicker";

export interface AnswerReviewPanelProps {
  paperId: string;
  contentHash?: string;
  userId?: string;
  partType: "reading" | "listening";
  questionId: string;
  questionNumber: number;
  flagged?: boolean;
  userAnswer?: string;
  questionIndex?: number;
  totalQuestions?: number;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onHighlightEvidence?: (sentenceIds: string[]) => void;
  onReplayAudio?: (
    audioRange: AnswerCheckAudioRange | null,
    evidenceSentenceIds: string[]
  ) => void;
  onResultLoaded?: (questionId: string, result: AnswerCheckResponse) => void;
  onToggleWrongErrorTag?: (questionId: string, tag: string) => void;
  compact?: boolean;
  wrongRetest?: boolean;
  autoHighlightEvidence?: boolean;
  onReviewAction?: (questionId: string) => void;
}

interface StoredQuestionNote {
  tags: string[];
  note: string;
  updatedAt: string;
}

const answerCheckCache = new Map<string, AnswerCheckResponse>();

const normalizeAnswerKey = (val: string | undefined): string =>
  (val ?? "").trim().replace(/\s+/g, "").toUpperCase();

const getNoteStorageKey = (
  userId: string | undefined,
  paperId: string,
  contentHash: string | undefined,
  questionId: string
): string =>
  `cet4-review-note:${userId ?? "anon"}:${paperId}:${
    contentHash || "default"
  }:${questionId}`;

function readStoredNote(key: string): StoredQuestionNote {
  if (typeof window === "undefined") return { tags: [], note: "", updatedAt: "" };
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { tags: [], note: "", updatedAt: "" };
    const parsed = JSON.parse(raw) as Partial<StoredQuestionNote>;
    return {
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.filter((t): t is string => typeof t === "string")
        : [],
      note: typeof parsed.note === "string" ? parsed.note : "",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return { tags: [], note: "", updatedAt: "" };
  }
}

function writeStoredNote(key: string, value: StoredQuestionNote): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore localStorage quota or private-mode errors
  }
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, "0")}`;
}

export function AnswerReviewPanel({
  paperId,
  contentHash,
  userId,
  partType,
  questionId,
  questionNumber,
  flagged = false,
  userAnswer,
  questionIndex,
  totalQuestions,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onHighlightEvidence,
  onReplayAudio,
  onResultLoaded,
  onToggleWrongErrorTag,
  compact = false,
  wrongRetest = false,
  autoHighlightEvidence = true,
  onReviewAction,
}: AnswerReviewPanelProps) {
  const normalizedUserAnswer = normalizeAnswerKey(userAnswer);
  const cacheKey = `${paperId}::${questionId}::${normalizedUserAnswer}`;
  const noteKey = getNoteStorageKey(userId, paperId, contentHash, questionId);

  const [result, setResult] = useState<AnswerCheckResponse | null>(() => answerCheckCache.get(cacheKey) ?? null);
  const [loading, setLoading] = useState(() => !answerCheckCache.has(cacheKey));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [errorTags, setErrorTags] = useState<string[]>([]);
  const [noteText, setNoteText] = useState("");
  const [optionNotesOpen, setOptionNotesOpen] = useState(false);
  const [noteSectionOpen, setNoteSectionOpen] = useState(false);

  const onHighlightEvidenceRef = useRef(onHighlightEvidence);
  onHighlightEvidenceRef.current = onHighlightEvidence;
  const autoHighlightEvidenceRef = useRef(autoHighlightEvidence);
  autoHighlightEvidenceRef.current = autoHighlightEvidence;
  const onResultLoadedRef = useRef(onResultLoaded);
  onResultLoadedRef.current = onResultLoaded;
  const cloudNoteTimerRef = useRef<number | null>(null);

  const scheduleCloudNoteSync = useCallback(
    (nextTags: string[], nextNote: string) => {
      if (cloudNoteTimerRef.current !== null) {
        window.clearTimeout(cloudNoteTimerRef.current);
      }
      cloudNoteTimerRef.current = window.setTimeout(() => {
        cloudNoteTimerRef.current = null;
        fetch("/api/me/paper-state", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paperId,
            questionNote: {
              questionId,
              tags: nextTags,
              note: nextNote,
            },
          }),
        }).catch(() => {});
      }, 600);
    },
    [paperId, questionId]
  );

  useEffect(() => {
    return () => {
      if (cloudNoteTimerRef.current !== null) {
        window.clearTimeout(cloudNoteTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isDesktop = window.matchMedia("(min-width: 768px)").matches;
    setOptionNotesOpen(isDesktop);
    setNoteSectionOpen(isDesktop);
  }, []);

  useEffect(() => {
    const stored = readStoredNote(noteKey);
    setErrorTags(stored.tags);
    setNoteText(stored.note);

    let alive = true;
    fetch(`/api/me/paper-state?paperId=${encodeURIComponent(paperId)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            notes?: Record<string, StoredQuestionNote>;
          } | null
        ) => {
          if (!alive || !data?.notes) return;
          const cloudNote = data.notes[questionId];
          if (!cloudNote) return;
          const cloudTime = Date.parse(cloudNote.updatedAt || "");
          const localTime = Date.parse(stored.updatedAt || "");
          if (
            !stored.updatedAt ||
            (!Number.isNaN(cloudTime) &&
              (Number.isNaN(localTime) || cloudTime > localTime))
          ) {
            setErrorTags(cloudNote.tags ?? []);
            setNoteText(cloudNote.note ?? "");
            writeStoredNote(noteKey, cloudNote);
          }
        }
      )
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [noteKey, paperId, questionId]);

  useEffect(() => {
    const cached = answerCheckCache.get(cacheKey);
    if (cached && retryToken === 0) {
      setResult(cached);
      setLoading(false);
      setErrorMsg(null);
      onResultLoadedRef.current?.(questionId, cached);
      if (
        autoHighlightEvidenceRef.current &&
        partType === "reading" &&
        cached.evidenceSentenceIds.length > 0
      ) {
        onHighlightEvidenceRef.current?.(cached.evidenceSentenceIds);
      }
      return;
    }

    const controller = new AbortController();
    let alive = true;
    setLoading(true);
    setErrorMsg(null);

    fetch("/api/answer-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paperId, questionId, answer: normalizedUserAnswer }),
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 429) {
          const retryAfter = res.headers.get("Retry-After");
          throw new Error(retryAfter ? `请求过于频繁，请在 ${retryAfter} 秒后重试。` : "请求过于频繁，请稍后重试。");
        }
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(body?.error?.message || `解析加载失败 (HTTP ${res.status})`);
        }
        return (await res.json()) as AnswerCheckResponse;
      })
      .then((data) => {
        if (!alive) return;
        answerCheckCache.set(cacheKey, data);
        setResult(data);
        setLoading(false);
        setErrorMsg(null);
        onResultLoadedRef.current?.(questionId, data);
        if (
          autoHighlightEvidenceRef.current &&
          partType === "reading" &&
          data.evidenceSentenceIds.length > 0
        ) {
          onHighlightEvidenceRef.current?.(data.evidenceSentenceIds);
        }
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setLoading(false);
        const rawMsg = err instanceof Error ? err.message : "";
        setErrorMsg(
          /[\u4e00-\u9fff]/.test(rawMsg)
            ? rawMsg
            : "判分与解析加载失败，请检查网络后重试。"
        );
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [cacheKey, paperId, partType, questionId, normalizedUserAnswer, retryToken]);

  const handleToggleTag = useCallback(
    (tag: string) => {
      setErrorTags((prev) => {
        const next = prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag];
        writeStoredNote(noteKey, { tags: next, note: noteText, updatedAt: new Date().toISOString() });
        scheduleCloudNoteSync(next, noteText);
        return next;
      });
      onToggleWrongErrorTag?.(questionId, tag);
    },
    [noteKey, noteText, onToggleWrongErrorTag, questionId, scheduleCloudNoteSync]
  );

  const handleNoteChange = useCallback(
    (nextNote: string) => {
      setNoteText(nextNote);
      writeStoredNote(noteKey, { tags: errorTags, note: nextNote, updatedAt: new Date().toISOString() });
      scheduleCloudNoteSync(errorTags, nextNote);
    },
    [errorTags, noteKey, scheduleCloudNoteSync]
  );

  const sortedOptionNotes = useMemo(() => {
    if (!result?.review?.optionNotes) return [];
    return Object.entries(result.review.optionNotes).sort(([a], [b]) => a.localeCompare(b));
  }, [result?.review?.optionNotes]);

  const hasUserAnswer = normalizedUserAnswer.length > 0;
  const canHighlightEvidence = partType === "reading" && Boolean(onHighlightEvidence) && (result?.evidenceSentenceIds.length ?? 0) > 0;
  const canReplayListening = partType === "listening" && Boolean(onReplayAudio) && (Boolean(result?.audioRange) || (result?.evidenceSentenceIds.length ?? 0) > 0);
  const showFooterNav = Boolean(onPrev || onNext);

  return (
    <div
      className={`rounded-2xl border shadow-xs ${
        wrongRetest
          ? "border-amber-300 bg-amber-50/50 ring-1 ring-amber-200/80"
          : "border-[var(--paper-border)] bg-[var(--paper-surface)]"
      } ${compact ? "p-3.5" : "p-4 sm:p-5"}`}
    >
      {wrongRetest && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/90 bg-amber-100/80 px-3 py-2 text-xs font-semibold text-amber-950">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>这次仍答错 · 先看一眼解析</span>
          </span>
        </div>
      )}

      {/* Top: Verdict + Correct/User Answer + Evidence Highlight / Listening Replay */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[var(--ink)] px-1.5 font-bold text-white">
            第 {questionNumber} 题
          </span>
          {flagged && (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-900"
              title="作答时标记为拿不准"
            >
              <Flag className="h-3 w-3 fill-amber-500 text-amber-600" />
              已标记
            </span>
          )}
          {loading ? (
            <span className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              正在判分与加载解析…
            </span>
          ) : result ? (
            <>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                  result.isCorrect
                    ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                    : hasUserAnswer
                      ? "bg-[var(--wrong-soft)] text-[var(--wrong)]"
                      : "bg-[var(--paper-subtle)] text-[var(--ink-muted)]"
                }`}
              >
                {result.isCorrect ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    回答正确
                  </>
                ) : hasUserAnswer ? (
                  <>
                    <XCircle className="h-3.5 w-3.5" />
                    回答错误
                  </>
                ) : (
                  <>未作答</>
                )}
              </span>
              <span className="rounded-md bg-[var(--correct-soft)] px-2 py-0.5 font-semibold text-[var(--correct)]">
                正确答案：{result.correctAnswer}
              </span>
              <span className="rounded-md bg-[var(--paper-bg)] px-2 py-0.5 font-medium text-[var(--ink-muted)]">
                你的答案：{hasUserAnswer ? normalizedUserAnswer : "未答"}
              </span>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canHighlightEvidence && result && (
            <button
              type="button"
              onClick={() => {
                onReviewAction?.(questionId);
                onHighlightEvidence?.(result.evidenceSentenceIds);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>高亮定位句</span>
            </button>
          )}
          {canReplayListening && result && (
            <button
              type="button"
              onClick={() => {
                onReviewAction?.(questionId);
                onReplayAudio?.(result.audioRange, result.evidenceSentenceIds);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>
                回放答案句
                {result.audioRange
                  ? ` (${formatMs(result.audioRange.startMs)}–${formatMs(result.audioRange.endMs)})`
                  : ""}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Non-blocking Error + Retry */}
      {errorMsg && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5 text-xs text-rose-800">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setRetryToken((v) => v + 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-800 hover:bg-rose-100"
          >
            <RefreshCw className="h-3 w-3" />
            <span>重试</span>
          </button>
        </div>
      )}

      {/* Middle: Static Review or Empty Hint */}
      {!loading && !errorMsg && result && (
        <div className="mt-3 space-y-3">
          {result.review ? (
            <>
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[var(--ink-muted)]">
                  <span className="inline-flex items-center gap-1 text-[var(--ink)]">
                    <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                    精析结论
                  </span>
                  <span>
                    {result.review.source === "human" ? "人工精析" : "上游精析"}{" "}
                    · {result.review.reviewedAt}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--ink)]">
                  {result.review.summary}
                </p>
              </div>

              {result.review.paraphrases && result.review.paraphrases.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/80 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>同义替换对仗</span>
                  </div>
                  <div className="space-y-2">
                    {result.review.paraphrases.map((pair, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] p-2.5 text-xs"
                      >
                        <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
                          <div className="rounded-md bg-[var(--paper-bg)] px-2.5 py-1.5">
                            <div className="mb-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
                              原文短语
                            </div>
                            <div className="font-reading leading-snug text-[var(--ink)]">
                              {pair.source}
                            </div>
                          </div>
                          <div className="hidden text-center text-xs font-bold text-[var(--accent)] sm:block">
                            ↔
                          </div>
                          <div className="rounded-md bg-[var(--accent-soft)]/60 px-2.5 py-1.5">
                            <div className="mb-0.5 text-[10px] font-semibold text-[var(--accent)]">
                              选项改写
                            </div>
                            <div className="font-reading leading-snug text-[var(--ink)]">
                              {pair.option}
                            </div>
                          </div>
                        </div>
                        {pair.note && (
                          <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                            {pair.note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.review.steps.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[var(--ink)]">解题步骤</div>
                  <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {result.review.steps.map((step, idx) => (
                      <li key={idx} className="pl-1">{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {sortedOptionNotes.length > 0 && (
                <details
                  open={optionNotesOpen}
                  onToggle={(e) => setOptionNotesOpen(e.currentTarget.open)}
                  className="group rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/60"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-semibold text-[var(--ink)] select-none">
                    <span>逐项解析 ({sortedOptionNotes.length})</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="space-y-1.5 border-t border-[var(--paper-border)] px-3 py-2.5 text-xs">
                    {sortedOptionNotes.map(([optKey, optNote]) => {
                      const isRight = optKey === result.correctAnswer;
                      const isPicked = optKey === normalizedUserAnswer;
                      return (
                        <div
                          key={optKey}
                          className={`rounded-lg border px-2.5 py-1.5 leading-relaxed ${
                            isRight
                              ? "border-[var(--correct)]/40 bg-[var(--correct-soft)]/55 text-[var(--ink)]"
                              : isPicked
                                ? "border-[var(--wrong)]/40 bg-[var(--wrong-soft)]/55 text-[var(--ink)]"
                                : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)]"
                          }`}
                        >
                          <span className="mr-1.5 font-bold text-[var(--ink)]">{optKey}.</span>
                          <span>{optNote}</span>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
            </>
          ) : (
            <div className="space-y-2">
              <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] px-3.5 py-3 text-center text-xs text-[var(--ink-muted)]">
                {result.reviewCoverage && result.reviewCoverage.reviewed > 0
                  ? `本卷 ${result.reviewCoverage.reviewed}/${result.reviewCoverage.total} 题有逐题精析，本题暂未收录精析`
                  : "本卷暂无逐题精析"}
              </div>
              {result.fallbackExplanation && (
                <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3">
                  <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--ink-muted)]">
                    <span className="inline-flex items-center gap-1 text-[var(--ink)]">
                      <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                      题库简注
                    </span>
                    <span>来自题库原始简注</span>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--ink)]">
                    {result.fallbackExplanation}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Optional One-Line Wrong Reason (wrong retest mode) */}
      {wrongRetest && (
        <div className="mt-3">
          <WrongReasonPicker
            userId={userId ?? null}
            paperId={paperId}
            questionId={questionId}
            compact={compact}
            onInteract={() => onReviewAction?.(questionId)}
          />
        </div>
      )}

      {/* Error Tags (6 tags) & Local Note (collapsed on mobile) */}
      <details
        open={noteSectionOpen}
        onToggle={(e) => setNoteSectionOpen(e.currentTarget.open)}
        className="group mt-3 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/60"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-semibold text-[var(--ink)] select-none">
          <span className="inline-flex items-center gap-1.5">
            <NotebookPen className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>
              {partType === "reading" ? "错因标签与笔记" : "本题复盘笔记"}
              {partType === "reading" && errorTags.length > 0
                ? `（已选 ${errorTags.length}）`
                : ""}
            </span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-2.5 border-t border-[var(--paper-border)] px-3 py-2.5">
          {partType === "reading" && (
            <div>
              <div className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)]">
                <Tag className="h-3 w-3" />
                <span>点选错因（自动同步错题本与本地笔记）</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {READING_ERROR_TAGS.map((tag) => {
                  const active = errorTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleToggleTag(tag)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? "border-rose-500 bg-rose-600 text-white shadow-xs"
                          : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:border-rose-400 hover:text-rose-700"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <textarea
            value={noteText}
            onChange={(e) => handleNoteChange(e.target.value)}
            rows={2}
            placeholder="记录本题错因、同义替换或易错词汇（保存在当前浏览器笔记中）…"
            className="w-full rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
      </details>

      {/* Bottom: Prev / Next */}
      {showFooterNav && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--paper-border)] pt-3">
          <button
            type="button"
            disabled={!hasPrev || !onPrev}
            onClick={onPrev}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>上一题</span>
          </button>
          {questionIndex !== undefined && totalQuestions !== undefined && (
            <span className="text-[11px] font-medium text-[var(--ink-muted)]">
              {questionIndex + 1} / {totalQuestions}
            </span>
          )}
          <button
            type="button"
            disabled={!hasNext || !onNext}
            onClick={onNext}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>下一题</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
