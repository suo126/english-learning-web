"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  Headphones,
  Loader2,
  Mic,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Timer,
  XCircle,
} from "lucide-react";
import type { LabPaperOption, LabWarmupItem } from "@/lib/lab/content";
import {
  evaluateClozeAttempt,
  type ClozeEvaluationResult,
} from "@/lib/lab/compoundos";
import {
  LabAudioClipPlayer,
  type LabAudioClipHandle,
} from "./LabAudioClipPlayer";

type WarmupStep = 1 | 2 | 3 | 4;

interface WarmupPodProps {
  items: LabWarmupItem[];
  audioPapers: LabPaperOption[];
  selectedPaperId: string | null;
  loading: boolean;
  savedCardKeys: Set<string>;
  onSelectPaper: (paperId: string | null) => void;
  onRefreshBatch: () => void;
  onSaveCard: (payload: {
    expression: string;
    meaning: string;
    phonetic?: string;
    sentenceEn: string;
    sentenceZh: string;
    sourceKind: "listening";
    paperId: string;
    paperTitle: string;
    unitId: string;
    sentenceId: string;
    startMs: number;
    endMs: number;
    note: string;
  }) => Promise<boolean>;
  onOpenDeck: () => void;
  onOpenBridge?: () => void;
  onSendToBridge: (item: {
    expression: string;
    meaning: string;
    sentenceEn: string;
    paperId: string;
    note?: string;
  }) => void;
}

const STEPS: Array<{ step: WarmupStep; label: string; icon: typeof Headphones }> = [
  { step: 1, label: "1. 盲听", icon: Headphones },
  { step: 2, label: "2. 挖空回忆", icon: Sparkles },
  { step: 3, label: "3. 跟读节奏", icon: Mic },
  { step: 4, label: "4. 存语境卡", icon: BookmarkPlus },
];

function buildDynamicCloze(sentenceEn: string, word: string) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`\\b${escaped}\\b`, "i").exec(sentenceEn);
  if (!match || match.index === undefined) {
    return {
      before: sentenceEn,
      answer: word,
      after: "",
      hint: `${word.slice(0, 1)}${"_".repeat(Math.max(1, word.length - 1))} (${word.length})`,
    };
  }
  const answer = match[0];
  return {
    before: sentenceEn.slice(0, match.index),
    answer,
    after: sentenceEn.slice(match.index + answer.length),
    hint:
      answer.length <= 3
        ? `${answer[0]}__ (${answer.length})`
        : `${answer[0]}${"_".repeat(Math.max(1, answer.length - 2))}${answer[answer.length - 1]} (${answer.length} 字母)`,
  };
}

function renderChunkedSentence(text: string) {
  const parts = text.split(/\s*\/\s*/);
  if (parts.length <= 1) return text;
  return parts.map((chunk, idx) => (
    <span key={idx}>
      {idx > 0 && (
        <span
          aria-hidden="true"
          className="mx-1.5 inline-block font-sans text-sm font-semibold text-[var(--accent)]/75"
        >
          /
        </span>
      )}
      {chunk}
    </span>
  ));
}

function renderHighlightedTarget(sentence: string, expression: string) {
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

export function WarmupPod({
  items,
  audioPapers,
  selectedPaperId,
  loading,
  savedCardKeys,
  onSelectPaper,
  onRefreshBatch,
  onSaveCard,
  onOpenDeck,
  onOpenBridge,
  onSendToBridge,
}: WarmupPodProps) {
  const audioPlayerRef = useRef<LabAudioClipHandle | null>(null);
  const clozeInputRef = useRef<HTMLInputElement | null>(null);
  const step4EnteredAtRef = useRef<number>(0);
  const savingLockRef = useRef<boolean>(false);
  const dictAbortRef = useRef<AbortController | null>(null);
  const dictSeqRef = useRef<number>(0);

  const [activeIdx, setActiveIdx] = useState(0);
  const [step, setStep] = useState<WarmupStep>(1);
  const [completedIds, setCompletedIds] = useState<Record<string, boolean>>({});

  // Cloze state
  const [selectedWord, setSelectedWord] = useState("");
  const [clozeInput, setClozeInput] = useState("");
  const [showClozeHint, setShowClozeHint] = useState(false);
  const [clozeResult, setClozeResult] = useState<ClozeEvaluationResult | null>(
    null
  );
  const [oralRevealed, setOralRevealed] = useState(false);

  // Shadowing state
  const [showChunkMarks, setShowChunkMarks] = useState(true);
  const [shadowTimerRunning, setShadowTimerRunning] = useState(false);
  const [shadowElapsedSec, setShadowElapsedSec] = useState(0);
  const shadowStartRef = useRef<number>(0);

  // Card draft state + on-demand dict lookup
  const [cardMeaning, setCardMeaning] = useState("");
  const [cardPhonetic, setCardPhonetic] = useState("");
  const [cardNote, setCardNote] = useState("");
  const [dictLoading, setDictLoading] = useState(false);
  const [dictHint, setDictHint] = useState<string | null>(null);
  const [savingCard, setSavingCard] = useState(false);

  const currentItem = items[activeIdx] ?? items[0] ?? null;

  const goToStep = (nextStep: WarmupStep) => {
    if (nextStep !== 3) {
      setShadowTimerRunning(false);
    }
    if (nextStep === 4) {
      step4EnteredAtRef.current = performance.now();
    }
    setStep(nextStep);
  };

  useEffect(() => {
    return () => {
      dictSeqRef.current += 1;
      dictAbortRef.current?.abort();
      dictAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    setActiveIdx(0);
  }, [items]);

  // Reset per-sentence step & draft state when active sentence changes
  useEffect(() => {
    if (!currentItem) return;
    dictSeqRef.current += 1;
    dictAbortRef.current?.abort();
    dictAbortRef.current = null;
    setDictLoading(false);
    setStep(1);
    setSelectedWord(currentItem.targetWord);
    setClozeInput("");
    setShowClozeHint(false);
    setClozeResult(null);
    setOralRevealed(false);
    setShadowTimerRunning(false);
    setShadowElapsedSec(0);
    setCardMeaning(currentItem.targetMeaning);
    setCardPhonetic("");
    setCardNote("");
    setDictHint(null);
    savingLockRef.current = false;
  }, [currentItem]);

  // Shadowing rhythm stopwatch (auto-pauses when leaving Step 3)
  useEffect(() => {
    if (!shadowTimerRunning || step !== 3) return;
    shadowStartRef.current = performance.now() - shadowElapsedSec * 1000;
    const id = window.setInterval(() => {
      const next = (performance.now() - shadowStartRef.current) / 1000;
      setShadowElapsedSec(Math.round(next * 10) / 10);
    }, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shadowTimerRunning, step]);

  // Cloze calculations fall back to targetWord when user clears Step 4 input,
  // while Step 4's input itself binds directly to `selectedWord` so it can be cleared freely.
  const clozeWord = selectedWord.trim() || currentItem?.targetWord || "";
  const activeCloze = useMemo(() => {
    if (!currentItem) return null;
    if (clozeWord === currentItem.targetWord) return currentItem.cloze;
    return buildDynamicCloze(currentItem.en, clozeWord);
  }, [currentItem, clozeWord]);

  const currentCardKey = currentItem
    ? `${selectedWord.trim().toLowerCase()}::${currentItem.paperId}::${currentItem.sentenceId}`
    : "";
  const isAlreadySaved = Boolean(
    selectedWord.trim() && currentCardKey && savedCardKeys.has(currentCardKey)
  );

  const isAnswerRevealed = Boolean(
    oralRevealed || (clozeResult && clozeResult.status !== "empty")
  );

  const handleLookupWord = async (wordToLookup: string) => {
    const clean = wordToLookup.trim();
    if (!clean) return;
    dictAbortRef.current?.abort();
    const controller = new AbortController();
    dictAbortRef.current = controller;
    const reqId = ++dictSeqRef.current;

    setDictLoading(true);
    setDictHint(null);
    try {
      const res = await fetch(`/api/dict?word=${encodeURIComponent(clean)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (reqId !== dictSeqRef.current || controller.signal.aborted) return;
      const data = (await res.json().catch(() => null)) as {
        phonetic?: string;
        zhSummary?: string;
        meanings?: Array<{
          partOfSpeech?: string;
          definitions?: Array<{ en?: string }>;
        }>;
      } | null;
      if (reqId !== dictSeqRef.current || controller.signal.aborted) return;
      if (res.ok && data) {
        if (data.phonetic) setCardPhonetic(data.phonetic);
        if (data.zhSummary) {
          setCardMeaning(data.zhSummary);
          setDictHint(`已补全词典释义${data.phonetic ? ` ${data.phonetic}` : ""}`);
        } else if (data.meanings?.[0]?.definitions?.[0]?.en) {
          const def = data.meanings[0].definitions[0].en;
          setCardMeaning(def);
          setDictHint("已填入英文释义");
        } else {
          setDictHint("未查到在线释义，可直接手填语境含义");
        }
      } else {
        setDictHint("词典暂时不可用，可直接手填你在本句中理解的含义");
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      if (reqId === dictSeqRef.current) {
        setDictHint("网络查词失败，可直接手填语境含义");
      }
    } finally {
      if (reqId === dictSeqRef.current && !controller.signal.aborted) {
        setDictLoading(false);
      }
    }
  };

  const handleClozeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCloze) return;
    const res = evaluateClozeAttempt(clozeInput, activeCloze.answer);
    setClozeResult(res);
    if (res.status === "empty") {
      clozeInputRef.current?.focus();
    }
  };

  const handleSaveCurrent = async () => {
    if (!currentItem || savingLockRef.current || savingCard) return;
    // Guard against ghost clicks / rapid double-taps immediately after switching from Step 3 to Step 4
    if (performance.now() - step4EnteredAtRef.current < 350) return;

    const expr = selectedWord.trim();
    if (!expr) return;

    savingLockRef.current = true;
    setSavingCard(true);
    try {
      const ok = await onSaveCard({
        expression: expr,
        meaning: cardMeaning.trim(),
        phonetic: cardPhonetic.trim(),
        sentenceEn: currentItem.en,
        sentenceZh: currentItem.zh,
        sourceKind: "listening",
        paperId: currentItem.paperId,
        paperTitle: currentItem.paperTitle,
        unitId: currentItem.unitId,
        sentenceId: currentItem.sentenceId,
        startMs: currentItem.startMs,
        endMs: currentItem.endMs,
        note: cardNote.trim(),
      });
      if (ok) {
        setCompletedIds((prev) => ({ ...prev, [currentItem.id]: true }));
      }
    } finally {
      savingLockRef.current = false;
      setSavingCard(false);
    }
  };

  const completedCount = items.filter((item) => completedIds[item.id]).length;

  return (
    <section
      aria-label="今日 2 分钟热身精学"
      className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6"
    >
      {/* Top Row: Atomic Habits 2-min header & single-row mobile paper controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="text-balance text-lg font-bold tracking-tight text-[var(--ink)] sm:text-xl">
            今日 2 分钟原声热身
          </h2>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            3 句真题原声闭环：盲听解码 → 挖空提取 → 意群跟读 → 沉淀语境卡
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="lab-warmup-paper-select" className="sr-only">
            筛选原声套卷
          </label>
          <select
            id="lab-warmup-paper-select"
            value={selectedPaperId ?? ""}
            onChange={(e) => onSelectPaper(e.target.value || null)}
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 py-2 text-base text-[var(--ink)] sm:w-[210px] sm:flex-none sm:text-xs"
          >
            <option value="">智能推荐（25 套原声库）</option>
            {audioPapers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onRefreshBatch}
            disabled={loading}
            className="lab-tappable inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>换 3 句</span>
          </button>
        </div>
      </div>

      {/* 3-Sentence Pill Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--paper-border)] py-3">
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="今日热身句子"
        >
          {items.map((item, idx) => {
            const active = idx === activeIdx;
            const done = Boolean(completedIds[item.id]);
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveIdx(idx)}
                className={`lab-tappable inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold tabular-nums ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {done ? (
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-[var(--correct)]"
                    aria-hidden="true"
                  />
                ) : (
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-current text-[10px]">
                    {idx + 1}
                  </span>
                )}
                <span>第 {idx + 1} 句</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-muted)] tabular-nums">
          {loading && items.length > 0 && (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1 text-[var(--accent)]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>切换中…</span>
            </span>
          )}
          <span>
            已完成 {completedCount} / {items.length}
          </span>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="flex min-h-[220px] items-center justify-center gap-2 text-sm text-[var(--ink-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>正在抽取原声真题句子…</span>
        </div>
      ) : !currentItem || !activeCloze ? (
        <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-6 text-center text-sm text-[var(--ink-muted)]">
          当前套卷暂无带时间戳的原声句子，请点击「换 3 句」或切换其他套卷。
        </div>
      ) : (
        <div
          aria-busy={loading}
          className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}
        >
          {/* Source metadata + Audio Player */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span className="min-w-0 break-words font-medium text-[var(--ink)]">
              {currentItem.paperTitle} · {currentItem.sectionLabel}
            </span>
            <span translate="no" className="font-mono text-[11px]">
              {currentItem.paperId} / {currentItem.sentenceId}
            </span>
          </div>

          <LabAudioClipPlayer
            ref={audioPlayerRef}
            audioUrl={currentItem.audioUrl}
            startMs={currentItem.startMs}
            endMs={currentItem.endMs}
            fallbackText={currentItem.en}
            keyboardEnabled
          />

          {/* 4-Step Loop Bar */}
          <div
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
            role="tablist"
            aria-label="精学闭环步骤"
          >
            {STEPS.map((item) => {
              const Icon = item.icon;
              const active = step === item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => goToStep(item.step)}
                  className={`lab-tappable flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Step 1: Blind Listen */}
          {step === 1 && (
            <div className="space-y-4 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-subtle)]/65 p-5">
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-[var(--ink)]">
                  盲听阶段：先不看文字，连听 1–2 遍捕捉语音流与核心动词
                </p>
                <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                  大脑在无字幕状态下被迫解码声音信号，能打破「看着单词觉得都认识、一听就懵」的流畅性错觉。手机端请确认侧边静音键未开启。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--ink)] px-4 text-xs font-semibold text-white hover:opacity-90"
                >
                  <span>听完进入挖空回忆</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => goToStep(3)}
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>直接看原句跟读</span>
                </button>
              </div>
            </div>
          )}

          {/* Step 2: Active Cloze Recall */}
          {step === 2 && (
            <div className="space-y-4 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 sm:p-5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--accent)]">
                    主动提取：根据刚才听到的声音补全挖空表达
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowClozeHint((v) => !v)}
                    aria-pressed={showClozeHint}
                    className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  >
                    {showClozeHint ? "隐藏提示" : "需要提示"}
                  </button>
                </div>

                <p className="font-reading rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 text-base leading-relaxed text-[var(--ink)] sm:text-lg">
                  {activeCloze.before}
                  <span
                    className={`mx-1 inline-block rounded-xs px-2.5 py-0.5 font-mono text-sm font-bold underline decoration-2 underline-offset-4 ${
                      clozeResult?.status === "exact"
                        ? "bg-[var(--correct-soft)] text-[var(--correct)] decoration-[var(--correct)]"
                        : "bg-[var(--accent-soft)] text-[var(--accent)] decoration-[var(--accent)]"
                    }`}
                  >
                    {isAnswerRevealed ? activeCloze.answer : "______"}
                  </span>
                  {activeCloze.after}
                </p>

                {showClozeHint && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    拼写线索：
                    <code
                      translate="no"
                      className="font-mono font-semibold text-[var(--ink)]"
                    >
                      {activeCloze.hint}
                    </code>
                    {currentItem.targetMeaning &&
                    clozeWord === currentItem.targetWord
                      ? ` · 参考义项：${currentItem.targetMeaning}`
                      : ""}
                  </p>
                )}
              </div>

              <form
                onSubmit={handleClozeSubmit}
                className="flex flex-col gap-2.5 sm:flex-row"
              >
                <label htmlFor="lab-cloze-input" className="sr-only">
                  输入挖空处的英文表达
                </label>
                <input
                  ref={clozeInputRef}
                  id="lab-cloze-input"
                  name="cloze"
                  type="text"
                  value={clozeInput}
                  onChange={(e) => {
                    setClozeInput(e.target.value);
                    if (clozeResult?.status === "empty") setClozeResult(null);
                  }}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  placeholder="输入听到的目标词，回车核对…"
                  className="min-h-[44px] flex-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 py-2 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 sm:text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    className="lab-tappable inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:opacity-95"
                  >
                    核对拼写
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOralRevealed(true);
                      if (clozeResult?.status === "empty") setClozeResult(null);
                    }}
                    className="lab-tappable inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]/50"
                  >
                    先口头回忆再揭示
                  </button>
                </div>
              </form>

              {clozeResult && (
                <div
                  role="status"
                  aria-live="polite"
                  data-cloze-status={clozeResult.status}
                  className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs font-medium ${
                    clozeResult.status === "exact"
                      ? "border-[var(--correct)]/40 bg-[var(--correct-soft)] text-[var(--correct)]"
                      : clozeResult.status === "close" ||
                          clozeResult.status === "empty"
                        ? "border-amber-300 bg-amber-50 text-amber-900"
                        : "border-[var(--wrong)]/35 bg-[var(--wrong-soft)] text-[var(--wrong)]"
                  }`}
                >
                  {clozeResult.status === "exact" ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                  ) : clozeResult.status === "miss" ? (
                    <XCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold">
                      {clozeResult.status === "exact"
                        ? "✓ 答对了 · 提取准确"
                        : clozeResult.status === "close"
                          ? "≈ 拼写接近（容错通过）"
                          : clozeResult.status === "empty"
                            ? "还没有输入内容"
                            : `✗ 暂未命中 · 参考答案：${activeCloze.answer}`}
                    </p>
                    <p className="opacity-90">{clozeResult.feedback}</p>
                  </div>
                </div>
              )}

              {oralRevealed && !clozeResult && (
                <div
                  role="status"
                  aria-live="polite"
                  data-cloze-status="revealed"
                  className="flex items-center gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--ink)]"
                >
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--correct)]"
                    aria-hidden="true"
                  />
                  <span>
                    已揭示原词：<strong translate="no">{activeCloze.answer}</strong>
                    {currentItem.targetMeaning &&
                    clozeWord === currentItem.targetWord
                      ? `（${currentItem.targetMeaning}）`
                      : ""}
                  </span>
                </div>
              )}

              {isAnswerRevealed && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => goToStep(3)}
                    className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--ink)] px-4 text-xs font-semibold text-white"
                  >
                    <span>进入跟读节奏</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {clozeResult && clozeResult.status !== "exact" && (
                    <button
                      type="button"
                      onClick={() => {
                        setClozeInput("");
                        setClozeResult(null);
                        setOralRevealed(false);
                        clozeInputRef.current?.focus();
                      }}
                      className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 text-xs font-medium text-[var(--ink)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>清空再拼一次</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step 3: Shadowing */}
          {step === 3 && (
            <div className="space-y-4 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--accent)]">
                  跟读 Shadowing · 贴着原声节奏开口
                </span>
                <button
                  type="button"
                  onClick={() => setShowChunkMarks((v) => !v)}
                  aria-pressed={showChunkMarks}
                  className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-xs font-medium text-[var(--ink-muted)]"
                >
                  {showChunkMarks ? "隐藏意群 / 停顿" : "显示意群 / 停顿"}
                </button>
              </div>

              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 sm:p-5">
                <p className="font-reading max-w-[68ch] text-base leading-relaxed text-[var(--ink)] sm:text-lg">
                  {showChunkMarks
                    ? renderChunkedSentence(currentItem.shadowing.chunkedText)
                    : currentItem.en}
                </p>
                {currentItem.zh && (
                  <p className="mt-3 max-w-[68ch] border-t border-[var(--paper-border)]/70 pt-2.5 text-xs leading-relaxed text-[var(--ink-muted)] sm:text-sm">
                    {currentItem.zh}
                  </p>
                )}
              </div>

              {/* Prosody & Liaison Tips + Rhythm Stopwatch */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3.5 text-xs">
                  <p className="font-semibold text-[var(--ink)]">连读与停顿提示</p>
                  <p className="leading-relaxed text-[var(--ink-muted)]">
                    {currentItem.shadowing.tip}
                  </p>
                  {currentItem.shadowing.liaisons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {currentItem.shadowing.liaisons.map((pair) => (
                        <span
                          key={pair}
                          translate="no"
                          className="rounded-md border border-[var(--paper-border)] bg-[var(--paper-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--ink)]"
                        >
                          {pair}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3.5 text-xs">
                  <div>
                    <p className="font-semibold text-[var(--ink)]">节奏跟读计时器</p>
                    <p className="mt-1 text-[var(--ink-muted)] tabular-nums">
                      原声参考时长：{currentItem.shadowing.paceSec.toFixed(1)} 秒 ·
                      你的跟读：
                      <strong className="ml-1 font-mono text-sm text-[var(--accent)]">
                        {shadowElapsedSec.toFixed(1)}s
                      </strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (shadowTimerRunning) {
                          setShadowTimerRunning(false);
                        } else {
                          setShadowElapsedSec(0);
                          setShadowTimerRunning(true);
                        }
                      }}
                      className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 text-xs font-semibold text-[var(--ink)]"
                    >
                      <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{shadowTimerRunning ? "停止计时" : "开始跟读计时"}</span>
                    </button>
                    {shadowElapsedSec > 0 && !shadowTimerRunning && (
                      <button
                        type="button"
                        onClick={() => setShadowElapsedSec(0)}
                        className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl px-2.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      >
                        归零
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Pickable keywords in this sentence */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[var(--ink-muted)]">
                  点选本句中你想沉淀为核心表达的词（切换收藏目标）：
                </p>
                <div className="flex flex-wrap gap-2">
                  {currentItem.candidateWords.map((cand) => {
                    const selected =
                      cand.word.toLowerCase() === selectedWord.trim().toLowerCase();
                    return (
                      <button
                        key={cand.word}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          dictSeqRef.current += 1;
                          dictAbortRef.current?.abort();
                          dictAbortRef.current = null;
                          setDictLoading(false);
                          setSelectedWord(cand.word);
                          setCardMeaning(cand.meaning);
                          setCardPhonetic("");
                          setDictHint(null);
                          // Reset Step 2 cloze state for the newly chosen candidate word
                          setClozeInput("");
                          setClozeResult(null);
                          setOralRevealed(false);
                          setShowClozeHint(false);
                        }}
                        className={`lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                          selected
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink)] hover:border-[var(--accent)]/40"
                        }`}
                      >
                        <span translate="no">{cand.word}</span>
                        {cand.meaning && (
                          <span className="max-w-[140px] truncate font-normal text-[var(--ink-muted)]">
                            {cand.meaning}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  key="step3-replay-compare"
                  type="button"
                  onClick={() => audioPlayerRef.current?.replay()}
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50"
                >
                  <Headphones
                    className="h-3.5 w-3.5 text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  <span>一键重播原声对比</span>
                </button>
                <button
                  key="step3-to-step4"
                  type="button"
                  onClick={() => goToStep(4)}
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--ink)] px-4 text-xs font-semibold text-white"
                >
                  <span>下一步：编辑并收藏语境卡</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* Step 4: One-click Save as Context Card (Draft first; explicit click required) */}
          {step === 4 && (
            <div className="space-y-4 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--accent)]">
                  沉淀语境卡草稿 · 核对后点击下方按钮写入挖句本
                </span>
                <button
                  type="button"
                  onClick={() => void handleLookupWord(selectedWord)}
                  disabled={dictLoading || !selectedWord.trim()}
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
                >
                  {dictLoading ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>查词典补释义</span>
                </button>
              </div>

              {isAlreadySaved && (
                <p className="rounded-lg border border-[var(--correct)]/30 bg-[var(--correct-soft)]/70 px-3 py-2 text-xs text-[var(--correct)]">
                  该词句已保存在你的挖句本中；修改释义或笔记后点击下方按钮即可覆盖更新。
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="lab-card-expression"
                    className="block text-xs font-semibold text-[var(--ink)]"
                  >
                    目标词 / 短语
                  </label>
                  <input
                    id="lab-card-expression"
                    type="text"
                    value={selectedWord}
                    onChange={(e) => setSelectedWord(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="输入要沉淀的核心词或短语…"
                    className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-base font-semibold text-[var(--ink)] sm:text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="lab-card-meaning"
                    className="block text-xs font-semibold text-[var(--ink)]"
                  >
                    语境释义{cardPhonetic ? ` (${cardPhonetic})` : ""}
                  </label>
                  <input
                    id="lab-card-meaning"
                    type="text"
                    value={cardMeaning}
                    onChange={(e) => setCardMeaning(e.target.value)}
                    autoComplete="off"
                    placeholder="填你在本句语境里理解的中文含义…"
                    className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-base text-[var(--ink)] sm:text-sm"
                  />
                </div>
              </div>

              {dictHint && (
                <p
                  role="status"
                  aria-live="polite"
                  className="text-xs text-[var(--ink-muted)]"
                >
                  {dictHint}
                </p>
              )}

              <div className="space-y-1">
                <label
                  htmlFor="lab-card-note"
                  className="block text-xs font-semibold text-[var(--ink)]"
                >
                  个人语感 / 造句触发点（可选）
                </label>
                <input
                  id="lab-card-note"
                  type="text"
                  value={cardNote}
                  onChange={(e) => setCardNote(e.target.value)}
                  autoComplete="off"
                  placeholder="例如：易错搭配、发音连读提醒或生活替换场景…"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-base text-[var(--ink)] sm:text-sm"
                />
              </div>

              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3.5 text-xs text-[var(--ink-muted)]">
                <p className="font-reading max-w-[68ch] text-sm leading-relaxed text-[var(--ink)] sm:text-base">
                  {renderHighlightedTarget(
                    currentItem.en,
                    selectedWord.trim() || currentItem.targetWord
                  )}
                </p>
                {currentItem.zh && (
                  <p className="mt-2 max-w-[68ch] border-t border-[var(--paper-border)]/60 pt-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {currentItem.zh}
                  </p>
                )}
                <p className="mt-2 tabular-nums">
                  来源：<code translate="no">{currentItem.paperId}</code> · 音频{" "}
                  {(currentItem.startMs / 1000).toFixed(1)}s–
                  {(currentItem.endMs / 1000).toFixed(1)}s
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  key="step4-save-card"
                  type="button"
                  onClick={() => void handleSaveCurrent()}
                  disabled={savingCard || !selectedWord.trim()}
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-60"
                >
                  {savingCard ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                      <span>收藏中…</span>
                    </>
                  ) : isAlreadySaved ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>已收藏（点击更新）</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>一键收藏为语境卡</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onSendToBridge({
                      expression: selectedWord.trim() || currentItem.targetWord,
                      meaning: cardMeaning.trim() || currentItem.targetMeaning,
                      sentenceEn: currentItem.en,
                      paperId: currentItem.paperId,
                      note: cardNote.trim(),
                    })
                  }
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50"
                >
                  <Sparkles
                    className="h-3.5 w-3.5 text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  <span>送去 AI 拷问</span>
                </button>

                {activeIdx < items.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveIdx((i) => Math.min(items.length - 1, i + 1))
                    }
                    className="lab-tappable ml-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 text-xs font-semibold text-[var(--ink)]"
                  >
                    <span>
                      下一句 ({activeIdx + 2}/{items.length})
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenDeck}
                    className="lab-tappable ml-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3.5 text-xs font-semibold text-[var(--ink)]"
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>去挖句本复习</span>
                  </button>
                )}
              </div>

              {completedCount === items.length && items.length > 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--correct)]/35 bg-[var(--correct-soft)]/70 px-3.5 py-2.5 text-xs text-[var(--correct)]"
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>今日 3 句热身已全部沉淀完毕</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={onOpenDeck}
                      className="lab-tappable inline-flex min-h-[40px] items-center rounded-lg border border-[var(--correct)]/35 bg-[var(--paper-surface)] px-3 text-xs font-semibold text-[var(--correct)]"
                    >
                      去挖句本复习
                    </button>
                    {onOpenBridge && (
                      <button
                        type="button"
                        onClick={onOpenBridge}
                        className="lab-tappable inline-flex min-h-[40px] items-center rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white"
                      >
                        送去 AI 拷问
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
