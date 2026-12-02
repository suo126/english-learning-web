"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Crosshair,
  Eraser,
  Highlighter,
  Languages,
  MousePointerClick,
  Network,
  Pin,
  Strikethrough,
  Tag,
  X,
  XCircle,
} from "lucide-react";
import type {
  ReadingPolarity,
  ReadingUnitAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import { READING_ERROR_TAGS } from "@/lib/knowledge/reading-error-tags";
import type { StudyMode } from "@/lib/practice/modes";
import type {
  ObjectiveQuestion,
  ReadingUnit,
  Sentence,
} from "@/lib/schema/paper";
import { AiExplainBox } from "./AiExplainBox";
import type { UnitAttemptRecord } from "./ListeningAnalysisPanel";
import {
  ReadingAnalysisPanel,
  type ReadingWrongRecord,
} from "./ReadingAnalysisPanel";
import { TokenizedText } from "./TokenizedText";

interface TokenReaderProps {
  paperId: string;
  unit: ReadingUnit;
  studyMode: StudyMode;
  unitSubmitted: boolean;
  visibleQuestions?: ObjectiveQuestion[];
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  focusedQuestionId: string | null;
  paperAttempts?: UnitAttemptRecord[];
  unitWrongs?: ReadingWrongRecord[];
  readingHighlights?: Record<string, string[]>;
  onSelectAnswer: (questionId: string, key: string) => void;
  onToggleEliminate: (questionId: string, key: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onFocusQuestion: (questionId: string) => void;
  onToggleReadingHighlight?: (unitId: string, key: string) => void;
  onClearReadingHighlights?: (unitId: string) => void;
  onToggleWrongErrorTag?: (questionId: string, tag: string) => void;
}

const POLARITY_BADGE: Record<
  Exclude<ReadingPolarity, "neutral">,
  { label: string; cls: string }
> = {
  positive: {
    label: "正向",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  negative: {
    label: "负向/否定",
    cls: "border-rose-200 bg-rose-50 text-rose-700",
  },
  contrast: {
    label: "转折",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
  },
};

export function TokenReader({
  paperId,
  unit,
  studyMode,
  unitSubmitted,
  visibleQuestions,
  answers,
  eliminated,
  focusedQuestionId,
  paperAttempts = [],
  unitWrongs = [],
  readingHighlights,
  onSelectAnswer,
  onToggleEliminate,
  onWordClick,
  onFocusQuestion,
  onToggleReadingHighlight,
  onClearReadingHighlights,
  onToggleWrongErrorTag,
}: TokenReaderProps) {
  const [showAllZh, setShowAllZh] = useState(false);
  const [openParaZh, setOpenParaZh] = useState<Record<string, boolean>>({});
  const [touchEliminateMode, setTouchEliminateMode] = useState(false);
  const [highlightedSentenceIds, setHighlightedSentenceIds] = useState<string[]>(
    []
  );
  const [quickPickQuestionId, setQuickPickQuestionId] = useState<string | null>(
    null
  );

  // Reading AI Unit Analysis state
  const [analysis, setAnalysis] = useState<ReadingUnitAnalysis | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisGenerating, setAnalysisGenerating] = useState(false);
  const [analysisSource, setAnalysisSource] = useState<string | null>(null);
  const [analysisModel, setAnalysisModel] = useState("");
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [llmConfigured, setLlmConfigured] = useState(true);

  // Passage enhancement controls
  const [showBackbone, setShowBackbone] = useState(false);
  const [interactionTool, setInteractionTool] = useState<"lookup" | "highlight">(
    "lookup"
  );
  const [pinnedSentenceId, setPinnedSentenceId] = useState<string | null>(null);
  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [rightPaneView, setRightPaneView] = useState<"questions" | "analysis">(
    studyMode === "analysis" ? "analysis" : "questions"
  );

  const sentenceRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const paragraphRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const questionsToRender = useMemo(
    () => visibleQuestions ?? unit.questions,
    [visibleQuestions, unit.questions]
  );
  const visibleQuestionIds = useMemo(
    () => new Set(questionsToRender.map((q) => q.id)),
    [questionsToRender]
  );

  // Mode-derived permissions
  const isStrictBlindExam =
    (studyMode === "exam" || studyMode === "wrong") && !unitSubmitted;
  const isReadingOnly = studyMode === "reading";
  const isAnalysisMode = studyMode === "analysis";
  const showResultMarks =
    (studyMode === "study" || studyMode === "exam" || studyMode === "wrong") &&
    unitSubmitted;
  const canInteractAnswer =
    (studyMode === "study" || studyMode === "exam" || studyMode === "wrong") &&
    !unitSubmitted;
  const canShowAnalysisPanel =
    studyMode === "analysis" ||
    studyMode === "study" ||
    ((studyMode === "exam" || studyMode === "wrong") && unitSubmitted);
  const allowWordLookup = !isStrictBlindExam;
  const allowShowZh = !isStrictBlindExam;
  const showExplainAndLocate = !isReadingOnly && !isStrictBlindExam;
  const effectiveTool: "lookup" | "highlight" = isStrictBlindExam
    ? "highlight"
    : interactionTool;

  // Fetch cached / builtin Reading AI Unit Analysis on mount or unit change (0 LLM cost)
  useEffect(() => {
    let cancelled = false;
    setAnalysisLoading(true);
    setAnalysisError(null);
    setAnalysis(null);
    setAnalysisSource(null);
    setAnalysisModel("");

    fetch(
      `/api/ai/reading-unit-analysis?paperId=${encodeURIComponent(paperId)}&unitId=${encodeURIComponent(unit.id)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            cached?: boolean;
            source?: string | null;
            model?: string;
            analysis?: ReadingUnitAnalysis | null;
          } | null
        ) => {
          if (cancelled || !data) return;
          setLlmConfigured(data.configured ?? true);
          if (data.analysis) {
            setAnalysis(data.analysis);
            setAnalysisSource(data.source ?? "ai_cache");
            setAnalysisModel(data.model ?? "");
          }
        }
      )
      .catch(() => {
        // ignore passive preload failure
      })
      .finally(() => {
        if (!cancelled) setAnalysisLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [paperId, unit.id]);

  const handleGenerateAnalysis = useCallback(
    async (forceRefresh = false) => {
      setAnalysisGenerating(true);
      setAnalysisError(null);
      try {
        const res = await fetch("/api/ai/reading-unit-analysis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ paperId, unitId: unit.id, forceRefresh }),
        });
        const data = (await res.json()) as {
          configured?: boolean;
          source?: string | null;
          model?: string;
          analysis?: ReadingUnitAnalysis | null;
          error?: string;
        };
        if (data.configured === false) {
          setLlmConfigured(false);
          setAnalysisError(
            data.error ??
              "尚未配置 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中配置后重启服务。"
          );
          return;
        }
        if (!res.ok || !data.analysis) {
          setAnalysisError(data.error ?? "生成本篇精析失败，请稍后重试。");
          return;
        }
        setAnalysis(data.analysis);
        setAnalysisSource(data.source ?? "ai_cache");
        setAnalysisModel(data.model ?? "");
      } catch {
        setAnalysisError("网络请求失败，请检查本地服务状态。");
      } finally {
        setAnalysisGenerating(false);
      }
    },
    [paperId, unit.id]
  );

  // Sync right pane view when studyMode or unit changes
  useEffect(() => {
    if (studyMode === "analysis") {
      setRightPaneView("analysis");
    } else if (studyMode === "exam" || studyMode === "wrong") {
      setRightPaneView("questions");
    }
  }, [studyMode, unit.id]);

  // Reset local highlights & pinned state when switching units
  useEffect(() => {
    setHighlightedSentenceIds([]);
    setOpenParaZh({});
    setQuickPickQuestionId(null);
    setShowBackbone(false);
    setPinnedSentenceId(null);
    setPinnedExpanded(false);
  }, [unit.id]);

  // Clear evidence highlights and backbone when entering strict exam / wrong blind mode
  useEffect(() => {
    if (isStrictBlindExam) {
      setHighlightedSentenceIds([]);
      setShowBackbone(false);
    }
  }, [isStrictBlindExam]);

  // Close inline Banked Cloze picker on Escape or when answering is disabled
  useEffect(() => {
    if (!canInteractAnswer) {
      setQuickPickQuestionId(null);
      return;
    }
    if (!quickPickQuestionId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickPickQuestionId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canInteractAnswer, quickPickQuestionId]);

  const aiEvidenceMap = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!analysis) return map;
    for (const qItem of analysis.questions) {
      if (qItem.evidenceSentenceIds.length > 0) {
        map.set(qItem.questionId, qItem.evidenceSentenceIds);
      }
    }
    return map;
  }, [analysis]);

  const anatomyBySentenceId = useMemo(() => {
    const map = new Map(
      (analysis?.sentenceAnatomy ?? []).map((a) => [a.sentenceId, a])
    );
    return map;
  }, [analysis]);

  const hasBackboneAnatomy = (analysis?.sentenceAnatomy.length ?? 0) > 0;
  const canUseBackbone = !isStrictBlindExam && hasBackboneAnatomy;

  const wrongByQuestionId = useMemo(() => {
    const map = new Map<string, ReadingWrongRecord>();
    for (const w of unitWrongs) {
      map.set(w.questionId, w);
    }
    return map;
  }, [unitWrongs]);

  // Auto-scroll to focused question when deep-linked or clicked from answer sheet
  useEffect(() => {
    if (!focusedQuestionId || isReadingOnly) return;
    const qEl = questionRefs.current[focusedQuestionId];
    if (qEl) {
      qEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (showExplainAndLocate) {
      const q = questionsToRender.find((item) => item.id === focusedQuestionId);
      const evIds = q
        ? aiEvidenceMap.get(q.id) ?? q.evidenceSentenceIds ?? []
        : [];
      if (evIds.length > 0) {
        setHighlightedSentenceIds(evIds);
      }
    }
  }, [
    focusedQuestionId,
    isReadingOnly,
    showExplainAndLocate,
    questionsToRender,
    aiEvidenceMap,
  ]);

  const jumpToSentences = useCallback(
    (sentenceIds: string[]) => {
      if (isStrictBlindExam || sentenceIds.length === 0) return;
      setHighlightedSentenceIds(sentenceIds);
      const first = sentenceRefs.current[sentenceIds[0]];
      if (first) {
        first.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    },
    [isStrictBlindExam]
  );

  const locateEvidence = (sentenceIds: string[]) => {
    if (!showExplainAndLocate || sentenceIds.length === 0) return;
    jumpToSentences(sentenceIds);
  };

  const handleLocateAndDissect = useCallback(
    (sentenceIds: string[]) => {
      if (isStrictBlindExam) return;
      if (hasBackboneAnatomy) {
        setShowBackbone(true);
      }
      if (sentenceIds.length > 0) {
        jumpToSentences(sentenceIds);
      }
    },
    [isStrictBlindExam, hasBackboneAnatomy, jumpToSentences]
  );

  const handleLocateParagraph = useCallback(
    (paragraphId: string) => {
      if (isStrictBlindExam) return;
      const para = unit.paragraphs.find((p) => p.id === paragraphId);
      if (!para) return;
      const ids = para.sentences.map((s) => s.id);
      setHighlightedSentenceIds(ids);
      const pEl = paragraphRefs.current[paragraphId];
      if (pEl) {
        pEl.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (ids[0]) {
        sentenceRefs.current[ids[0]]?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    },
    [isStrictBlindExam, unit.paragraphs]
  );

  const handlePinSentence = useCallback(
    (sentenceId: string) => {
      setPinnedSentenceId((prev) => (prev === sentenceId ? null : sentenceId));
      setPinnedExpanded(false);
      if (!isStrictBlindExam) {
        setHighlightedSentenceIds((prev) =>
          prev.includes(sentenceId) ? prev : [sentenceId]
        );
      }
    },
    [isStrictBlindExam]
  );

  const getSentenceZh = useCallback(
    (s: Sentence) =>
      s.zh || analysis?.sentenceTranslations?.[s.id] || "",
    [analysis]
  );

  const hasAnyZh = useMemo(
    () =>
      unit.paragraphs.some((p) =>
        p.sentences.some((s) => Boolean(getSentenceZh(s)))
      ),
    [unit.paragraphs, getSentenceZh]
  );

  const pinnedSentenceInfo = useMemo(() => {
    if (!pinnedSentenceId) return null;
    for (let pIdx = 0; pIdx < unit.paragraphs.length; pIdx++) {
      const para = unit.paragraphs[pIdx];
      const hit = para.sentences.find((s) => s.id === pinnedSentenceId);
      if (hit) {
        return {
          sentence: hit,
          paraLabel: para.label ? `${para.label} 段` : `第 ${pIdx + 1} 段`,
        };
      }
    }
    return null;
  }, [pinnedSentenceId, unit.paragraphs]);

  // User paper highlights (per unit)
  const unitHighlightKeys = useMemo(
    () => readingHighlights?.[unit.id] ?? [],
    [readingHighlights, unit.id]
  );
  const highlightedTokens = useMemo(
    () => new Set(unitHighlightKeys.filter((k) => k.startsWith("tok:"))),
    [unitHighlightKeys]
  );
  const highlightedUserSentenceIds = useMemo(
    () =>
      new Set(
        unitHighlightKeys
          .filter((k) => k.startsWith("sent:"))
          .map((k) => k.slice(5))
      ),
    [unitHighlightKeys]
  );

  // Map questionNumber -> question for Banked Cloze inline blanks
  const questionByNumber = useMemo(
    () => new Map(unit.questions.map((q) => [q.number, q])),
    [unit.questions]
  );

  // Map wordBank key -> question numbers using it (for Banked Cloze dimming & badges)
  const usedBankByNumbers = useMemo(() => {
    const map = new Map<string, number[]>();
    if (unit.type !== "banked_cloze" || isAnalysisMode) return map;
    for (const q of questionsToRender) {
      const val = answers[q.id];
      if (!val) continue;
      const list = map.get(val) ?? [];
      list.push(q.number);
      map.set(val, list);
    }
    return map;
  }, [unit.type, questionsToRender, answers, isAnalysisMode]);

  // Map paragraph label -> question numbers using it (for Long Reading visual hint)
  const usedParagraphByNumbers = useMemo(() => {
    const map = new Map<string, number[]>();
    if (unit.type !== "long_reading" || isAnalysisMode) return map;
    for (const q of questionsToRender) {
      const val = answers[q.id];
      if (!val) continue;
      const list = map.get(val) ?? [];
      list.push(q.number);
      map.set(val, list);
    }
    return map;
  }, [unit.type, questionsToRender, answers, isAnalysisMode]);

  // Paragraph labels for Long Reading matching choices
  const paragraphLabels =
    unit.type === "long_reading"
      ? unit.paragraphs
          .map((p) => p.label)
          .filter((l): l is string => Boolean(l))
      : [];

  const quickPickQuestion = useMemo(
    () =>
      quickPickQuestionId
        ? questionsToRender.find((q) => q.id === quickPickQuestionId) ?? null
        : null,
    [quickPickQuestionId, questionsToRender]
  );

  const activeBankTargetQuestion = useMemo(() => {
    if (unit.type !== "banked_cloze" || !canInteractAnswer) return null;
    return (
      questionsToRender.find((q) => q.id === focusedQuestionId) ??
      questionsToRender.find((q) => !answers[q.id]) ??
      questionsToRender[0] ??
      null
    );
  }, [
    unit.type,
    questionsToRender,
    focusedQuestionId,
    answers,
    canInteractAnswer,
  ]);

  const handleOpenBlankPicker = (questionId: string) => {
    if (isReadingOnly) return;
    onFocusQuestion(questionId);
    if (canInteractAnswer) {
      setQuickPickQuestionId((prev) => (prev === questionId ? null : questionId));
    }
  };

  const handleStepQuickPick = (delta: -1 | 1) => {
    if (!quickPickQuestion) return;
    const idx = questionsToRender.findIndex(
      (q) => q.id === quickPickQuestion.id
    );
    if (idx < 0) return;
    const next = questionsToRender[idx + delta];
    if (next) {
      setQuickPickQuestionId(next.id);
      onFocusQuestion(next.id);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left Pane: Passage */}
      <section
        className={`rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs sm:p-6 ${
          isReadingOnly
            ? "lg:col-span-12"
            : "lg:col-span-7 lg:max-h-[calc(100vh-14.5rem)] lg:overflow-y-auto"
        }`}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
              {unit.sectionLabel}
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">
              {unit.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Lookup vs Highlighter Segmented Toggle */}
            <div className="inline-flex items-center rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] p-0.5 text-[11px]">
              <button
                type="button"
                disabled={isStrictBlindExam}
                onClick={() => setInteractionTool("lookup")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  isStrictBlindExam
                    ? "cursor-not-allowed text-[var(--ink-muted)]/55"
                    : effectiveTool === "lookup"
                      ? "bg-[var(--ink)] text-white"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
                title={
                  isStrictBlindExam
                    ? "考试模式下禁用查词"
                    : "点击任意英文单词查词"
                }
              >
                <MousePointerClick className="h-3 w-3" />
                <span>{isStrictBlindExam ? "考试禁查词" : "点词查词"}</span>
              </button>
              <button
                type="button"
                onClick={() => setInteractionTool("highlight")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  effectiveTool === "highlight"
                    ? "bg-amber-400/90 text-amber-950 font-semibold"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
                title="点击单词或句末标记进行纸面荧光笔划痕"
              >
                <Highlighter className="h-3 w-3" />
                <span>划重点</span>
              </button>
            </div>

            {unitHighlightKeys.length > 0 && onClearReadingHighlights && (
              <button
                type="button"
                onClick={() => onClearReadingHighlights(unit.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                title="清除本篇所有荧光笔划痕"
              >
                <Eraser className="h-3 w-3" />
                <span>清除划痕</span>
              </button>
            )}

            {canUseBackbone && (
              <button
                type="button"
                onClick={() => setShowBackbone((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  showBackbone
                    ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
                title="高亮句子主干（主谓宾与转折词）并淡化修饰语"
              >
                <Network className="h-3.5 w-3.5" />
                <span>显主干</span>
              </button>
            )}

            {allowShowZh && hasAnyZh && (
              <button
                type="button"
                onClick={() => setShowAllZh((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  showAllZh
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                <span>{showAllZh ? "隐藏全文译文" : "双语对照"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Backbone Legend Strip */}
        {canUseBackbone && showBackbone && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-[11px]">
            <span className="font-semibold text-[var(--ink)]">句法扒骨：</span>
            <span className="rounded bg-sky-100/90 px-1.5 py-0.5 font-semibold text-sky-950">
              主语
            </span>
            <span className="rounded bg-emerald-100/95 px-1.5 py-0.5 font-bold text-emerald-950 underline decoration-emerald-500 decoration-2 underline-offset-2">
              核心谓语
            </span>
            <span className="rounded bg-indigo-100/80 px-1.5 py-0.5 font-medium text-indigo-950">
              宾语
            </span>
            <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-800 ring-1 ring-rose-300/70">
              转折/否定
            </span>
            <span className="text-[var(--ink-muted)]/70 underline decoration-dotted underline-offset-2">
              修饰淡化
            </span>
          </div>
        )}

        {/* Mobile < lg Sticky Pinned Sentence Card */}
        {pinnedSentenceInfo && (
          <div className="sticky top-14 z-30 mb-3 rounded-xl border border-amber-300 bg-amber-50/95 p-3 shadow-md backdrop-blur lg:hidden">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <Pin className="h-3.5 w-3.5" />
                <span>已钉住定位句 · {pinnedSentenceInfo.paraLabel}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPinnedExpanded((v) => !v)}
                  className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-amber-900"
                >
                  {pinnedExpanded ? (
                    <>
                      <ChevronUp className="h-3 w-3" />
                      收起
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3 w-3" />
                      展开
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinnedSentenceId(null);
                    setPinnedExpanded(false);
                  }}
                  className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 hover:bg-amber-100"
                  title="取消钉住"
                >
                  <X className="h-3 w-3" />
                  取消钉住
                </button>
              </div>
            </div>
            <p
              className={`font-reading text-xs leading-relaxed text-amber-950 ${
                pinnedExpanded ? "" : "line-clamp-3"
              }`}
            >
              {pinnedSentenceInfo.sentence.en.replace(/\{\{(\d+)\}\}/g, "___")}
            </p>
            {allowShowZh && getSentenceZh(pinnedSentenceInfo.sentence) && (
              <p className="mt-1 border-t border-amber-200/80 pt-1 text-[11px] leading-relaxed text-amber-900/85">
                {getSentenceZh(pinnedSentenceInfo.sentence)}
              </p>
            )}
          </div>
        )}

        {unit.directions && (
          <p className="mb-5 rounded-xl bg-[var(--paper-subtle)]/70 px-3.5 py-2.5 text-xs italic leading-relaxed text-[var(--ink-muted)]">
            {unit.directions}
          </p>
        )}

        <div className="space-y-5">
          {unit.paragraphs.map((para) => {
            const paraZhVisible =
              allowShowZh && (showAllZh || openParaZh[para.id]);
            const paraZhText = para.sentences
              .map((s) => getSentenceZh(s))
              .filter(Boolean)
              .join("");
            const hasZh = paraZhText.length > 0;

            return (
              <div
                key={para.id}
                ref={(el) => {
                  paragraphRefs.current[para.id] = el;
                }}
                className="group space-y-2"
              >
                <p className="font-reading text-[16px] leading-[1.85] text-[var(--ink)]">
                  {para.label && (
                    <span className="mr-2 inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[var(--ink)] px-1.5 font-sans text-xs font-bold text-white align-middle">
                      {para.label}
                    </span>
                  )}
                  {para.sentences.map((sentence, sIdx) => {
                    const isLocateHighlighted = highlightedSentenceIds.includes(
                      sentence.id
                    );
                    const isUserSentHighlighted =
                      highlightedUserSentenceIds.has(sentence.id);
                    const sentenceAnatomy =
                      anatomyBySentenceId.get(sentence.id) ?? null;
                    const polarityMeta =
                      canUseBackbone &&
                      showBackbone &&
                      sentenceAnatomy &&
                      sentenceAnatomy.polarity !== "neutral"
                        ? POLARITY_BADGE[sentenceAnatomy.polarity]
                        : null;
                    const isPinned = pinnedSentenceId === sentence.id;

                    return (
                      <span
                        key={sentence.id}
                        ref={(el) => {
                          sentenceRefs.current[sentence.id] = el;
                        }}
                        className={`rounded transition-colors duration-300 ${
                          isLocateHighlighted
                            ? "bg-amber-200/75 px-1 py-0.5 ring-1 ring-amber-400/70"
                            : isUserSentHighlighted
                              ? "bg-amber-100/85 px-0.5"
                              : ""
                        }`}
                      >
                        <TokenizedText
                          text={sentence.en}
                          sentenceId={sentence.id}
                          allowWordLookup={allowWordLookup}
                          interactionTool={effectiveTool}
                          highlightedTokens={highlightedTokens}
                          onToggleTokenHighlight={
                            onToggleReadingHighlight
                              ? (tokKey) =>
                                  onToggleReadingHighlight(unit.id, tokKey)
                              : undefined
                          }
                          anatomy={
                            !isStrictBlindExam ? sentenceAnatomy : null
                          }
                          showBackbone={canUseBackbone && showBackbone}
                          showReferents={
                            !isStrictBlindExam &&
                            Boolean(sentenceAnatomy?.referents.length)
                          }
                          onJumpToReferent={(targetId) =>
                            jumpToSentences([targetId])
                          }
                          onWordClick={onWordClick}
                          blankResolver={
                            unit.type === "banked_cloze"
                              ? (qNum) => {
                                  const q = questionByNumber.get(qNum);
                                  if (!q) return null;
                                  if (isReadingOnly) {
                                    return {
                                      questionId: q.id,
                                      number: q.number,
                                      selectedKey: undefined,
                                      correctKey: q.answer,
                                      wordBank: unit.wordBank,
                                      isReview: false,
                                      isActive: false,
                                      onSelectBlank: () => {},
                                    };
                                  }
                                  if (isAnalysisMode) {
                                    return {
                                      questionId: q.id,
                                      number: q.number,
                                      selectedKey: q.answer,
                                      correctKey: q.answer,
                                      wordBank: unit.wordBank,
                                      isReview: true,
                                      isActive: false,
                                      onSelectBlank: handleOpenBlankPicker,
                                    };
                                  }
                                  if (!visibleQuestionIds.has(q.id)) {
                                    return {
                                      questionId: q.id,
                                      number: q.number,
                                      selectedKey: undefined,
                                      correctKey: q.answer,
                                      wordBank: unit.wordBank,
                                      isReview: false,
                                      isActive: false,
                                      onSelectBlank: () => {},
                                    };
                                  }
                                  return {
                                    questionId: q.id,
                                    number: q.number,
                                    selectedKey: answers[q.id],
                                    correctKey: q.answer,
                                    wordBank: unit.wordBank,
                                    isReview: showResultMarks,
                                    isActive:
                                      canInteractAnswer &&
                                      (focusedQuestionId === q.id ||
                                        quickPickQuestionId === q.id),
                                    onSelectBlank: handleOpenBlankPicker,
                                  };
                                }
                              : undefined
                          }
                        />
                        {polarityMeta && (
                          <span
                            className={`ml-1 inline-flex items-center rounded border px-1 py-0 font-sans text-[10px] font-semibold align-middle ${polarityMeta.cls}`}
                            title={
                              sentenceAnatomy?.polarityNote || polarityMeta.label
                            }
                          >
                            {polarityMeta.label}
                          </span>
                        )}
                        {effectiveTool === "highlight" &&
                          onToggleReadingHighlight && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleReadingHighlight(
                                  unit.id,
                                  `sent:${sentence.id}`
                                );
                              }}
                              className={`ml-1 inline-flex items-center rounded px-1 py-0.5 font-sans text-[10px] align-middle transition ${
                                isUserSentHighlighted
                                  ? "bg-amber-300/90 text-amber-950 font-semibold"
                                  : "text-[var(--ink-muted)]/60 hover:bg-amber-100 hover:text-amber-900"
                              }`}
                              title={
                                isUserSentHighlighted
                                  ? "取消整句荧光划痕"
                                  : "整句划重点"
                              }
                            >
                              <Highlighter className="h-2.5 w-2.5" />
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePinSentence(sentence.id);
                          }}
                          className={`ml-1 inline-flex items-center rounded px-1 py-0.5 font-sans text-[10px] align-middle lg:hidden ${
                            isPinned
                              ? "bg-amber-300 text-amber-950"
                              : "text-[var(--ink-muted)]/55 hover:bg-amber-100 hover:text-amber-900"
                          }`}
                          title={isPinned ? "取消吸顶钉住" : "吸顶钉住此句"}
                          aria-label={isPinned ? "取消吸顶钉住" : "吸顶钉住此句"}
                        >
                          <Pin className="h-2.5 w-2.5" />
                        </button>
                        {sIdx < para.sentences.length - 1 ? " " : ""}
                      </span>
                    );
                  })}

                  {allowShowZh && hasZh && !showAllZh && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpenParaZh((prev) => ({
                          ...prev,
                          [para.id]: !prev[para.id],
                        }))
                      }
                      className="ml-2 inline-flex items-center rounded border border-[var(--paper-border)] px-1.5 py-0.5 font-sans text-[10px] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {openParaZh[para.id] ? "收起译文" : "译文"}
                    </button>
                  )}
                </p>

                {paraZhVisible && hasZh && (
                  <p className="rounded-lg border-l-2 border-[var(--accent)]/50 bg-[var(--paper-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {paraZhText}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Right Pane: Questions & Deep Analysis Panel (hidden in Reading Mode) */}
      {!isReadingOnly && (
        <section className="space-y-4 lg:col-span-5 lg:max-h-[calc(100vh-14.5rem)] lg:overflow-y-auto lg:pr-1">
          {/* Segmented Switcher between 题目作答 & 本篇深度精析 when both are unlocked */}
          {canShowAnalysisPanel && !isAnalysisMode && (
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1 text-xs shadow-xs">
              <button
                type="button"
                onClick={() => setRightPaneView("questions")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold transition ${
                  rightPaneView === "questions"
                    ? "bg-[var(--ink)] text-white"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>
                  {studyMode === "wrong"
                    ? `错题重考 (${questionsToRender.length}题)`
                    : `题目作答 (${questionsToRender.length}题)`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setRightPaneView("analysis")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold transition ${
                  rightPaneView === "analysis"
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <BookOpenCheck className="h-3.5 w-3.5" />
                <span>本篇深度精析</span>
              </button>
            </div>
          )}

          {canShowAnalysisPanel &&
          (isAnalysisMode || rightPaneView === "analysis") ? (
            <ReadingAnalysisPanel
              paperId={paperId}
              unit={unit}
              focusedQuestionId={focusedQuestionId}
              paperAttempts={paperAttempts}
              unitWrongs={unitWrongs}
              allowWordLookup={allowWordLookup}
              analysis={analysis}
              analysisLoading={analysisLoading}
              analysisGenerating={analysisGenerating}
              analysisSource={analysisSource}
              analysisModel={analysisModel}
              analysisError={analysisError}
              llmConfigured={llmConfigured}
              onGenerateAnalysis={handleGenerateAnalysis}
              onFocusQuestion={onFocusQuestion}
              onWordClick={onWordClick}
              onLocateAndDissect={handleLocateAndDissect}
              onLocateParagraph={handleLocateParagraph}
              onPinSentence={handlePinSentence}
              onToggleErrorTag={onToggleWrongErrorTag}
            />
          ) : questionsToRender.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] px-6 py-14 text-center shadow-xs">
              <CheckCircle2 className="h-9 w-9 text-[var(--correct)]" />
              <p className="mt-3 text-sm font-bold text-[var(--ink)]">
                {studyMode === "wrong"
                  ? "本篇暂无未解决错题"
                  : "当前暂无可展示的题目"}
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--ink-muted)]">
                {studyMode === "wrong"
                  ? "本篇错题已全部攻克，可切换至「精学模式」或「解析模式」回顾全文。"
                  : "请切换其他学习模式或单元继续练习。"}
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-subtle)]/70 px-3.5 py-2 text-[11px] text-[var(--ink-muted)]">
                <span>
                  {studyMode === "wrong"
                    ? "错题重考 · 仅列出本篇未解决错题，提交做对后自动标为已攻克"
                    : unit.type === "banked_cloze"
                      ? "点击原文空格直接选词，或在下方词库点击填入当前空"
                      : "点击选答案 · 右键或点右侧划线图标可排除干扰项"}
                </span>
                <div className="flex items-center gap-2">
                  {unit.type === "long_reading" && canInteractAnswer && (
                    <button
                      type="button"
                      onClick={() => setTouchEliminateMode((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        touchEliminateMode
                          ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                          : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <Strikethrough className="h-3 w-3" />
                      <span>
                        {touchEliminateMode ? "排除模式开" : "触屏排除"}
                      </span>
                    </button>
                  )}
                  <span className="font-semibold text-[var(--ink)]">
                    共 {questionsToRender.length} 题
                  </span>
                </div>
              </div>

              {/* Sticky Word Bank for Banked Cloze */}
              {unit.type === "banked_cloze" && (
                <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)]/95 p-4 shadow-sm backdrop-blur lg:sticky lg:top-0 lg:z-10">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--ink)]">
                      备选词库（A–O）
                    </span>
                    {activeBankTargetQuestion && (
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                        点击词条填入第 {activeBankTargetQuestion.number} 空
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    {unit.wordBank.map((item) => {
                      const usedNums = usedBankByNumbers.get(item.key) ?? [];
                      const used = !isAnalysisMode && usedNums.length > 0;
                      const isSelectedForActive =
                        !isAnalysisMode &&
                        Boolean(activeBankTargetQuestion) &&
                        answers[activeBankTargetQuestion!.id] === item.key;

                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={!canInteractAnswer}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!canInteractAnswer || !activeBankTargetQuestion)
                              return;
                            onSelectAnswer(
                              activeBankTargetQuestion.id,
                              item.key
                            );
                            // Auto-advance to next unanswered blank & keep inline picker synced
                            const nextEmpty = questionsToRender.find(
                              (q) =>
                                q.id !== activeBankTargetQuestion.id &&
                                !answers[q.id]
                            );
                            if (nextEmpty) {
                              onFocusQuestion(nextEmpty.id);
                              if (quickPickQuestionId) {
                                setQuickPickQuestionId(nextEmpty.id);
                              }
                            } else if (quickPickQuestionId) {
                              setQuickPickQuestionId(null);
                            }
                          }}
                          className={`rounded-lg border px-2 py-1.5 text-left transition disabled:cursor-default ${
                            isSelectedForActive
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                              : used
                                ? "border-[var(--paper-border)] bg-[var(--paper-subtle)]/80 text-[var(--ink-muted)] opacity-75 hover:border-[var(--accent)]/40"
                                : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate">
                              <span className="mr-1 font-bold text-[var(--accent)]">
                                {item.key})
                              </span>
                              <span
                                className={`font-reading ${used && !isSelectedForActive ? "line-through" : ""}`}
                              >
                                {item.text}
                              </span>
                            </span>
                            {used && (
                              <span className="shrink-0 rounded bg-white/80 px-1 text-[10px] font-semibold text-[var(--ink-muted)]">
                                {usedNums.join(",")}
                              </span>
                            )}
                          </div>
                          {allowShowZh &&
                            (showAllZh || isAnalysisMode || showResultMarks) &&
                            item.zh && (
                              <div className="mt-0.5 text-[10px] text-[var(--ink-muted)] no-underline">
                                {item.zh}
                              </div>
                            )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Question Cards */}
              {questionsToRender.map((q) => {
                const selected = isAnalysisMode ? "" : answers[q.id] ?? "";
                const elimList = canInteractAnswer
                  ? eliminated[q.id] ?? []
                  : [];
                const isCorrect = showResultMarks && selected === q.answer;
                const isFocused = focusedQuestionId === q.id;
                const showItemZh =
                  allowShowZh &&
                  (showAllZh || isAnalysisMode || showResultMarks);
                const evIds =
                  aiEvidenceMap.get(q.id) ?? q.evidenceSentenceIds ?? [];
                const wrongRec = wrongByQuestionId.get(q.id);
                const activeErrorTags = wrongRec?.errorTags ?? [];

                return (
                  <div
                    key={q.id}
                    ref={(el) => {
                      questionRefs.current[q.id] = el;
                    }}
                    onClick={() => onFocusQuestion(q.id)}
                    className={`rounded-2xl border bg-[var(--paper-surface)] p-4 shadow-xs transition ${
                      isFocused
                        ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/15"
                        : "border-[var(--paper-border)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <span
                          className={`mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md px-1.5 text-xs font-bold ${
                            showResultMarks
                              ? isCorrect
                                ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                                : "bg-[var(--wrong-soft)] text-[var(--wrong)]"
                              : isAnalysisMode
                                ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                                : selected
                                  ? "bg-[var(--accent)] text-white"
                                  : "bg-[var(--paper-subtle)] text-[var(--ink)]"
                          }`}
                        >
                          {q.number}
                        </span>
                        <div className="space-y-1">
                          {q.prompt ? (
                            <p className="text-sm font-medium leading-snug text-[var(--ink)]">
                              <TokenizedText
                                text={q.prompt}
                                allowWordLookup={allowWordLookup}
                                onWordClick={onWordClick}
                              />
                            </p>
                          ) : (
                            <p className="text-sm font-medium text-[var(--ink)]">
                              第 {q.number} 空 · 请选择词库中对应字母
                            </p>
                          )}
                          {showItemZh && q.promptZh && (
                            <p className="text-xs text-[var(--ink-muted)]">
                              {q.promptZh}
                            </p>
                          )}
                        </div>
                      </div>

                      {(showResultMarks || showExplainAndLocate) && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          {showResultMarks &&
                            (isCorrect ? (
                              <CheckCircle2 className="h-4 w-4 text-[var(--correct)]" />
                            ) : (
                              <XCircle className="h-4 w-4 text-[var(--wrong)]" />
                            ))}
                          {showExplainAndLocate && evIds.length > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  locateEvidence(evIds);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                                title="在左侧原文高亮定位句"
                              >
                                <Crosshair className="h-3 w-3" />
                                定位原文
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPinnedSentenceId((prev) =>
                                    prev === evIds[0] ? null : evIds[0]
                                  );
                                  setPinnedExpanded(false);
                                }}
                                className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-medium lg:hidden ${
                                  pinnedSentenceId === evIds[0]
                                    ? "border-amber-400 bg-amber-300 text-amber-950"
                                    : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                }`}
                                title="将定位句吸顶钉住到手机屏幕顶部"
                              >
                                <Pin className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Choice Controls by Reading Type */}
                    {unit.type === "careful_reading" && q.options && (
                      <div className="mt-3 space-y-2">
                        {q.options.map((opt) => {
                          const isPicked =
                            !isAnalysisMode && selected === opt.key;
                          const isElim = elimList.includes(opt.key);
                          const isRightOpt = opt.key === q.answer;

                          let btnCls =
                            "border-[var(--paper-border)] bg-[var(--paper-bg)] hover:border-[var(--accent)]/50";
                          if (isAnalysisMode) {
                            btnCls = isRightOpt
                              ? "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)]"
                              : "border-[var(--paper-border)] bg-[var(--paper-bg)]";
                          } else if (showResultMarks) {
                            if (isRightOpt) {
                              btnCls =
                                "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)]";
                            } else if (isPicked && !isRightOpt) {
                              btnCls =
                                "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)]";
                            } else {
                              btnCls =
                                "border-[var(--paper-border)] bg-[var(--paper-bg)]";
                            }
                          } else if (isPicked) {
                            btnCls =
                              "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]";
                          }

                          let badgeCls =
                            "bg-white text-[var(--ink)] ring-1 ring-[var(--paper-border)]";
                          if (isAnalysisMode) {
                            if (isRightOpt) {
                              badgeCls = "bg-[var(--correct)] text-white";
                            }
                          } else if (showResultMarks) {
                            if (isRightOpt) {
                              badgeCls = "bg-[var(--correct)] text-white";
                            } else if (isPicked && !isRightOpt) {
                              badgeCls = "bg-[var(--wrong)] text-white";
                            }
                          } else if (isPicked) {
                            badgeCls = "bg-[var(--accent)] text-white";
                          }

                          return (
                            <div
                              key={opt.key}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (canInteractAnswer)
                                  onToggleEliminate(q.id, opt.key);
                              }}
                              className={`flex w-full items-stretch rounded-xl border transition ${btnCls}`}
                            >
                              <button
                                type="button"
                                disabled={!canInteractAnswer}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (canInteractAnswer)
                                    onSelectAnswer(q.id, opt.key);
                                }}
                                className={`flex flex-1 items-start gap-2.5 px-3 py-2 text-left text-xs disabled:cursor-default ${
                                  isElim && canInteractAnswer
                                    ? "opacity-45 line-through"
                                    : ""
                                }`}
                              >
                                <span
                                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${badgeCls}`}
                                >
                                  {opt.key}
                                </span>
                                <span className="flex-1 leading-relaxed">
                                  <span className="block font-reading text-[13px]">
                                    {opt.text}
                                  </span>
                                  {showItemZh && opt.zh && (
                                    <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                                      {opt.zh}
                                    </span>
                                  )}
                                </span>
                              </button>
                              {canInteractAnswer && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleEliminate(q.id, opt.key);
                                  }}
                                  className={`flex shrink-0 items-center justify-center border-l border-[var(--paper-border)]/70 px-2.5 transition ${
                                    isElim
                                      ? "text-[var(--wrong)]"
                                      : "text-[var(--ink-muted)]/60 hover:text-[var(--ink)]"
                                  }`}
                                  title={
                                    isElim ? "取消划掉排除" : "划掉排除此选项"
                                  }
                                  aria-label={
                                    isElim ? "取消划掉排除" : "划掉排除此选项"
                                  }
                                >
                                  <Strikethrough className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {unit.type === "long_reading" && (
                      <div className="mt-3 grid grid-cols-6 gap-1.5 sm:flex sm:flex-wrap">
                        {paragraphLabels.map((label) => {
                          const isPicked =
                            !isAnalysisMode && selected === label;
                          const isElim = elimList.includes(label);
                          const isRightOpt = label === q.answer;
                          const usedByOtherNums = (
                            usedParagraphByNumbers.get(label) ?? []
                          ).filter((num) => num !== q.number);
                          const usedElsewhere =
                            !isAnalysisMode && usedByOtherNums.length > 0;

                          let pillCls =
                            "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]";
                          if (isAnalysisMode) {
                            pillCls = isRightOpt
                              ? "border-[var(--correct)] bg-[var(--correct)] text-white"
                              : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)]";
                          } else if (showResultMarks) {
                            if (isRightOpt) {
                              pillCls =
                                "border-[var(--correct)] bg-[var(--correct)] text-white";
                            } else if (isPicked && !isRightOpt) {
                              pillCls =
                                "border-[var(--wrong)] bg-[var(--wrong)] text-white";
                            } else {
                              pillCls =
                                "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)]";
                            }
                          } else if (isPicked) {
                            pillCls =
                              "border-[var(--accent)] bg-[var(--accent)] text-white";
                          } else if (usedElsewhere) {
                            pillCls =
                              "border-[var(--paper-border)] bg-[var(--paper-subtle)]/80 text-[var(--ink-muted)] hover:border-[var(--accent)]";
                          }

                          return (
                            <button
                              key={label}
                              type="button"
                              disabled={!canInteractAnswer}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!canInteractAnswer) return;
                                if (touchEliminateMode) {
                                  onToggleEliminate(q.id, label);
                                } else {
                                  onSelectAnswer(q.id, label);
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (canInteractAnswer) {
                                  onToggleEliminate(q.id, label);
                                }
                              }}
                              className={`relative h-8 rounded-lg border text-xs font-bold transition disabled:cursor-default sm:w-9 ${pillCls} ${
                                isElim && canInteractAnswer
                                  ? "opacity-35 line-through"
                                  : ""
                              }`}
                              title={
                                canInteractAnswer
                                  ? usedElsewhere
                                    ? `已被第 ${usedByOtherNums.join("、")} 题选用 · 左键选择 / 右键排除`
                                    : "左键选择 · 右键划掉排除"
                                  : undefined
                              }
                            >
                              {label}
                              {canInteractAnswer &&
                                !isPicked &&
                                usedElsewhere && (
                                  <span
                                    className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--accent)]/60"
                                    aria-hidden="true"
                                  />
                                )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {unit.type === "banked_cloze" && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {isAnalysisMode ? (
                          (() => {
                            const rightWord = unit.wordBank.find(
                              (w) => w.key === q.answer
                            );
                            return (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--correct)]/40 bg-[var(--correct-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--correct)]">
                                标准答案：{q.answer}. {rightWord?.text}
                                {rightWord?.zh ? `（${rightWord.zh}）` : ""}
                              </span>
                            );
                          })()
                        ) : (
                          <>
                            <select
                              disabled={!canInteractAnswer}
                              value={selected}
                              onChange={(e) =>
                                onSelectAnswer(q.id, e.target.value)
                              }
                              className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-80"
                            >
                              <option value="">-- 选择词库选项 --</option>
                              {unit.wordBank.map((w) => (
                                <option key={w.key} value={w.key}>
                                  {w.key}. {w.text}
                                </option>
                              ))}
                            </select>
                            {showResultMarks && (
                              <span className="text-xs font-semibold text-[var(--correct)]">
                                正确答案：{q.answer}.{" "}
                                {
                                  unit.wordBank.find((w) => w.key === q.answer)
                                    ?.text
                                }
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {/* Post-submit Wrong Question Error Tagging Row */}
                    {showResultMarks &&
                      selected !== q.answer &&
                      onToggleWrongErrorTag && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-3 rounded-xl border border-rose-200/80 bg-rose-50/60 px-3 py-2"
                        >
                          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-rose-800">
                            <Tag className="h-3 w-3" />
                            <span>错因标签（点击打标同步错题本）</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {READING_ERROR_TAGS.map((tag) => {
                              const active = activeErrorTags.includes(tag);
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleWrongErrorTag(q.id, tag);
                                  }}
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                                    active
                                      ? "border-rose-500 bg-rose-600 text-white shadow-xs"
                                      : "border-rose-200 bg-white text-rose-800 hover:border-rose-400 hover:bg-rose-100/70"
                                  }`}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    {/* Explanation + AI Deep Explain */}
                    {showExplainAndLocate && (
                      <AiExplainBox
                        paperId={paperId}
                        unitId={unit.id}
                        questionId={q.id}
                        userAnswer={
                          isAnalysisMode ? undefined : selected || undefined
                        }
                        staticExplanation={q.explanation}
                      />
                    )}
                  </div>
                );
              })}
            </>
          )}
        </section>
      )}

      {/* Inline Banked Cloze Quick-Picker Drawer (opens when clicking {{26}}–{{35}} in passage) */}
      {!isReadingOnly &&
        unit.type === "banked_cloze" &&
        canInteractAnswer &&
        quickPickQuestion && (
          <div
            role="dialog"
            aria-label={`第 ${quickPickQuestion.number} 空快速选词`}
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-3 bottom-[4.75rem] z-40 mx-auto max-w-xl rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl ring-1 ring-black/5"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[var(--accent)] px-1.5 text-xs font-bold text-white">
                  {quickPickQuestion.number}
                </span>
                <span className="text-xs font-semibold text-[var(--ink)]">
                  快速选择第 {quickPickQuestion.number} 空答案
                </span>
                {answers[quickPickQuestion.id] && (
                  <button
                    type="button"
                    onClick={() => onSelectAnswer(quickPickQuestion.id, "")}
                    className="rounded-md border border-[var(--paper-border)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)] hover:border-[var(--wrong)] hover:text-[var(--wrong)]"
                  >
                    清除已选
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepQuickPick(-1)}
                  className="rounded-md border border-[var(--paper-border)] p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  title="上一空"
                  aria-label="上一空"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepQuickPick(1)}
                  className="rounded-md border border-[var(--paper-border)] p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  title="下一空"
                  aria-label="下一空"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setQuickPickQuestionId(null)}
                  className="ml-1 rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                  aria-label="关闭快速选词"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-xs sm:grid-cols-5">
              {unit.wordBank.map((item) => {
                const isCurrent = answers[quickPickQuestion.id] === item.key;
                const usedNums = (
                  usedBankByNumbers.get(item.key) ?? []
                ).filter((num) => num !== quickPickQuestion.number);
                const usedElsewhere = usedNums.length > 0;

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      onSelectAnswer(quickPickQuestion.id, item.key);
                      const idx = questionsToRender.findIndex(
                        (q) => q.id === quickPickQuestion.id
                      );
                      const nextQ =
                        questionsToRender
                          .slice(idx + 1)
                          .find((q) => !answers[q.id]) ??
                        questionsToRender[idx + 1];
                      if (nextQ) {
                        setQuickPickQuestionId(nextQ.id);
                        onFocusQuestion(nextQ.id);
                      } else {
                        setQuickPickQuestionId(null);
                      }
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-left transition ${
                      isCurrent
                        ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                        : usedElsewhere
                          ? "border-[var(--paper-border)] bg-[var(--paper-subtle)] text-[var(--ink-muted)] opacity-70 hover:border-[var(--accent)]/50"
                          : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate">
                        <span
                          className={`mr-1 font-bold ${
                            isCurrent ? "text-white" : "text-[var(--accent)]"
                          }`}
                        >
                          {item.key})
                        </span>
                        <span
                          className={`font-reading ${usedElsewhere && !isCurrent ? "line-through" : ""}`}
                        >
                          {item.text}
                        </span>
                      </span>
                      {usedElsewhere && (
                        <span className="shrink-0 text-[10px] opacity-75">
                          {usedNums[0]}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
    </div>
  );
}
