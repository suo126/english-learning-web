"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookMarked,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Crosshair,
  Eraser,
  Flag,
  Highlighter,
  Languages,
  Lightbulb,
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
  ReadingQuestionAnalysis,
  ReadingUnitAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import { getBuiltinReadingAnalysis } from "@/lib/ai/reading-analysis-demo";
import { READING_ERROR_TAGS } from "@/lib/knowledge/reading-error-tags";
import type { AnswerCheckResponse } from "@/lib/papers/types";
import type { StudyMode } from "@/lib/practice/modes";
import type {
  ReadingWrongRecord,
  UnitAttemptRecord,
} from "@/lib/practice/types";
import type {
  ObjectiveQuestion,
  ReadingUnit,
  Sentence,
} from "@/lib/schema/paper";
import {
  isWrongRetestState,
  mergeAutoOpenRewrongIds,
} from "@/lib/practice/wrong-review-gate";
import { AnswerReviewPanel } from "./AnswerReviewPanel";
import { PassageVocabDrawer } from "./PassageVocabDrawer";
import { TokenizedText } from "./TokenizedText";

interface TokenReaderProps {
  paperId: string;
  contentHash?: string;
  userId?: string;
  unit: ReadingUnit;
  studyMode: StudyMode;
  unitSubmitted: boolean;
  visibleQuestions?: ObjectiveQuestion[];
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds?: string[];
  focusedQuestionId: string | null;
  highlightSentenceIds?: string[];
  paperAttempts?: UnitAttemptRecord[];
  unitWrongs?: ReadingWrongRecord[];
  readingHighlights?: Record<string, string[]>;
  vocabStatusMap?: Map<string, "learning" | "mastered">;
  rewrongQuestionIds?: string[];
  wrongSubmitNonce?: number;
  scrollToReviewRequest?: { questionId: string; nonce: number } | null;
  onMarkRewrongViewed?: (questionId: string) => void;
  onBeforeReviewNavigate?: (
    fromQuestionId: string,
    toQuestionId: string,
    orderedQuestionIds: string[],
    proceed: () => void
  ) => void;
  onSelectAnswer: (questionId: string, key: string) => void;
  onToggleEliminate: (questionId: string, key: string) => void;
  onToggleFlag?: (questionId: string) => void;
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

const readingAnalysisClientCache = new Map<string, ReadingUnitAnalysis | null>();

export function TokenReader({
  paperId,
  contentHash,
  userId,
  unit,
  studyMode,
  unitSubmitted,
  visibleQuestions,
  answers,
  eliminated,
  flaggedQuestionIds = [],
  focusedQuestionId,
  highlightSentenceIds: externalHighlightSentenceIds,
  unitWrongs = [],
  readingHighlights,
  vocabStatusMap,
  rewrongQuestionIds = [],
  wrongSubmitNonce = 0,
  scrollToReviewRequest = null,
  onMarkRewrongViewed,
  onBeforeReviewNavigate,
  onSelectAnswer,
  onToggleEliminate,
  onToggleFlag,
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
  // Inline feedback for the Banked Cloze word bank (occupied / cleared / locked)
  const [bankHint, setBankHint] = useState<string | null>(null);

  // Offline built-in reading analysis (ships with the app, no network / no AI)
  const [analysis, setAnalysis] = useState<ReadingUnitAnalysis | null>(() =>
    getBuiltinReadingAnalysis(paperId, unit.id)
  );

  // Passage enhancement controls
  const [showBackbone, setShowBackbone] = useState(false);
  const [showVocabMarks, setShowVocabMarks] = useState(true);
  const [showCoreVocab, setShowCoreVocab] = useState(false);
  const [interactionTool, setInteractionTool] = useState<"lookup" | "highlight">(
    "lookup"
  );
  const [pinnedSentenceId, setPinnedSentenceId] = useState<string | null>(null);
  const [pinnedExpanded, setPinnedExpanded] = useState(false);

  // Study-mode per-question immediate check, non-spoiler locate hints & inline Zh toggles
  const [checkedQuestionIds, setCheckedQuestionIds] = useState<Set<string>>(
    () => new Set()
  );
  const [openReviewQuestionIds, setOpenReviewQuestionIds] = useState<
    Set<string>
  >(() => new Set());
  const [checkedResults, setCheckedResults] = useState<
    Record<string, AnswerCheckResponse>
  >({});
  const [openHintIds, setOpenHintIds] = useState<Set<string>>(() => new Set());
  const [openStemZh, setOpenStemZh] = useState<Record<string, boolean>>({});
  const [openOptionZh, setOpenOptionZh] = useState<Record<string, boolean>>({});

  const sentenceRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const paragraphRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const reviewPanelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastHandledScrollNonceRef = useRef<number | null>(null);
  const onMarkRewrongViewedRef = useRef(onMarkRewrongViewed);
  onMarkRewrongViewedRef.current = onMarkRewrongViewed;

  const questionsToRender = useMemo(
    () => visibleQuestions ?? unit.questions,
    [visibleQuestions, unit.questions]
  );
  const wrongRetestActive = isWrongRetestState(studyMode, unitSubmitted);
  const rewrongIdSet = useMemo(
    () => new Set(wrongRetestActive ? rewrongQuestionIds : []),
    [wrongRetestActive, rewrongQuestionIds]
  );
  const flaggedSet = useMemo(
    () => new Set(flaggedQuestionIds),
    [flaggedQuestionIds]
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
  const allowWordLookup = !isStrictBlindExam;
  const allowShowZh = !isStrictBlindExam;
  const showExplainAndLocate = !isReadingOnly && !isStrictBlindExam;
  const effectiveTool: "lookup" | "highlight" = isStrictBlindExam
    ? "highlight"
    : interactionTool;

  // Load built-in analysis immediately, or fetch pre-generated R2 reading v2 analysis on demand
  useEffect(() => {
    const builtin = getBuiltinReadingAnalysis(paperId, unit.id);
    if (builtin) {
      setAnalysis(builtin);
      return;
    }

    const cacheKey = `${paperId}::${unit.id}`;
    if (readingAnalysisClientCache.has(cacheKey)) {
      setAnalysis(readingAnalysisClientCache.get(cacheKey) ?? null);
      return;
    }

    if (isStrictBlindExam) {
      setAnalysis(null);
      return;
    }

    const controller = new AbortController();
    let alive = true;
    setAnalysis(null);

    fetch(
      `/api/papers/${encodeURIComponent(paperId)}/reading-analysis?unitId=${encodeURIComponent(unit.id)}`,
      { signal: controller.signal }
    )
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              available?: boolean;
              analysis?: ReadingUnitAnalysis | null;
            }>)
          : null
      )
      .then((data) => {
        if (!alive) return;
        const loaded = data?.available && data.analysis ? data.analysis : null;
        readingAnalysisClientCache.set(cacheKey, loaded);
        setAnalysis(loaded);
      })
      .catch(() => {
        // Gracefully ignore abort / network errors; static AnswerReviewPanel remains available
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [paperId, unit.id, isStrictBlindExam]);

  // Reset local highlights, checked questions, hints, Zh toggles & pinned state when switching units
  useEffect(() => {
    setHighlightedSentenceIds([]);
    setOpenParaZh({});
    setQuickPickQuestionId(null);
    setBankHint(null);
    setShowBackbone(false);
    setPinnedSentenceId(null);
    setPinnedExpanded(false);
    setCheckedQuestionIds(new Set());
    setOpenReviewQuestionIds(new Set());
    setCheckedResults({});
    setOpenHintIds(new Set());
    setOpenStemZh({});
    setOpenOptionZh({});
  }, [unit.id]);

  // Clear checked state if draft answers are completely reset (e.g. "重做")
  useEffect(() => {
    if (Object.keys(answers).length === 0) {
      setCheckedQuestionIds((prev) => (prev.size > 0 ? new Set() : prev));
      setOpenReviewQuestionIds((prev) => (prev.size > 0 ? new Set() : prev));
    }
  }, [answers]);

  // Auto-open all re-wrong review panels on wrong-mode submit / re-submit (independent of focusedQuestionId)
  useEffect(() => {
    if (!wrongRetestActive || rewrongQuestionIds.length === 0) return;
    setOpenReviewQuestionIds((prev) => {
      const merged = mergeAutoOpenRewrongIds([...prev], rewrongQuestionIds);
      if (merged.length === prev.size) return prev;
      return new Set(merged);
    });
  }, [wrongRetestActive, rewrongQuestionIds, wrongSubmitNonce]);

  // Auto-open AnswerReviewPanel for active question after unit submission (non-wrong-retest fallback)
  useEffect(() => {
    if (
      !unitSubmitted ||
      questionsToRender.length === 0 ||
      (wrongRetestActive && rewrongQuestionIds.length > 0)
    ) {
      return;
    }
    setOpenReviewQuestionIds((prev) => {
      if (prev.size > 0) return prev;
      const target =
        questionsToRender.find((q) => q.id === focusedQuestionId) ??
        questionsToRender[0];
      return target ? new Set([target.id]) : prev;
    });
  }, [
    unitSubmitted,
    focusedQuestionId,
    questionsToRender,
    wrongRetestActive,
    rewrongQuestionIds.length,
  ]);

  // Track viewed re-wrong review panels via IntersectionObserver (>= 600ms visible)
  useEffect(() => {
    if (!wrongRetestActive || rewrongQuestionIds.length === 0) return;
    if (typeof IntersectionObserver === "undefined") {
      for (const id of rewrongQuestionIds) {
        if (openReviewQuestionIds.has(id)) {
          onMarkRewrongViewedRef.current?.(id);
        }
      }
      return;
    }

    const timers = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const qId = (entry.target as HTMLElement).dataset.rewrongQid;
          if (!qId) continue;
          const viewportH =
            entry.rootBounds?.height ??
            (typeof window !== "undefined" ? window.innerHeight : 800);
          const visibleEnough =
            entry.isIntersecting &&
            (entry.intersectionRatio >= 0.35 ||
              entry.intersectionRect.height >=
                Math.min(entry.boundingClientRect.height, viewportH * 0.35));
          if (visibleEnough) {
            if (!timers.has(qId)) {
              const timerId = window.setTimeout(() => {
                timers.delete(qId);
                onMarkRewrongViewedRef.current?.(qId);
              }, 600);
              timers.set(qId, timerId);
            }
          } else {
            const existing = timers.get(qId);
            if (existing !== undefined) {
              window.clearTimeout(existing);
              timers.delete(qId);
            }
          }
        }
      },
      { threshold: [0, 0.15, 0.35] }
    );

    for (const id of rewrongQuestionIds) {
      if (!openReviewQuestionIds.has(id)) continue;
      const el = reviewPanelRefs.current[id];
      if (el) observer.observe(el);
    }

    return () => {
      observer.disconnect();
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, [
    wrongRetestActive,
    rewrongQuestionIds,
    openReviewQuestionIds,
    wrongSubmitNonce,
  ]);

  // Scroll to and open a specific review panel when requested by the soft gate hint bar
  useEffect(() => {
    if (
      !scrollToReviewRequest ||
      !wrongRetestActive ||
      lastHandledScrollNonceRef.current === scrollToReviewRequest.nonce
    ) {
      return;
    }
    const { questionId, nonce } = scrollToReviewRequest;
    if (!questionsToRender.some((q) => q.id === questionId)) return;
    lastHandledScrollNonceRef.current = nonce;
    setOpenReviewQuestionIds((prev) => {
      if (prev.has(questionId)) return prev;
      const next = new Set(prev);
      next.add(questionId);
      return next;
    });
    const raf = window.requestAnimationFrame(() => {
      const target =
        reviewPanelRefs.current[questionId] ?? questionRefs.current[questionId];
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scrollToReviewRequest, wrongRetestActive, questionsToRender]);

  const effectiveHighlightedSentenceIds = useMemo(() => {
    if (!externalHighlightSentenceIds?.length) return highlightedSentenceIds;
    return Array.from(
      new Set([...highlightedSentenceIds, ...externalHighlightSentenceIds])
    );
  }, [highlightedSentenceIds, externalHighlightSentenceIds]);

  const handleAnswerCheckResult = useCallback(
    (qId: string, res: AnswerCheckResponse) => {
      setCheckedResults((prev) => ({ ...prev, [qId]: res }));
    },
    []
  );

  // Clear evidence highlights, hints, Zh toggles and backbone when entering strict exam / wrong blind mode
  useEffect(() => {
    if (isStrictBlindExam) {
      setHighlightedSentenceIds([]);
      setShowBackbone(false);
      setOpenStemZh({});
      setOpenOptionZh({});
      setOpenHintIds(new Set());
      if (studyMode === "wrong") {
        setCheckedQuestionIds(new Set());
        setOpenReviewQuestionIds(new Set());
      }
    }
  }, [isStrictBlindExam, studyMode]);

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

  const questionAnalysisById = useMemo(() => {
    const map = new Map<string, ReadingQuestionAnalysis>();
    if (!analysis) return map;
    for (const qItem of analysis.questions) {
      map.set(qItem.questionId, qItem);
    }
    return map;
  }, [analysis]);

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

  // Auto-scroll to focused question when deep-linked or clicked from answer sheet;
  // only auto-highlight passage evidence once the question is checked or in analysis mode
  useEffect(() => {
    if (!focusedQuestionId || isReadingOnly) return;
    const qEl = questionRefs.current[focusedQuestionId];
    if (qEl) {
      qEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const focusedChecked =
      isAnalysisMode ||
      showResultMarks ||
      (studyMode === "study" && checkedQuestionIds.has(focusedQuestionId));
    if (showExplainAndLocate && focusedChecked) {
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
    isAnalysisMode,
    showResultMarks,
    studyMode,
    checkedQuestionIds,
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

  // Only the paper's own built-in sentence translation counts as a "译文".
  // The offline analysis bundle is not a translation source, so it must not
  // make the "双语对照" toggle appear on papers that ship without translations.
  const getSentenceZh = useCallback((s: Sentence) => s.zh?.trim() || "", []);

  const getStemZh = useCallback(
    (q: ObjectiveQuestion, qAnalysis?: ReadingQuestionAnalysis | null) =>
      qAnalysis?.stemZh?.trim() || q.promptZh?.trim() || "",
    []
  );

  const getOptionZh = useCallback(
    (
      opt: { key: string; text: string; zh?: string },
      qAnalysis?: ReadingQuestionAnalysis | null
    ) => {
      const optAnalysis = qAnalysis?.optionsAnalysis?.find(
        (o) => o.label.toUpperCase() === opt.key.toUpperCase()
      );
      return optAnalysis?.optionZh?.trim() || opt.zh?.trim() || "";
    },
    []
  );

  const hasAnyZh = useMemo(
    () =>
      unit.paragraphs.some((p) =>
        p.sentences.some((s) => Boolean(getSentenceZh(s)))
      ),
    [unit.paragraphs, getSentenceZh]
  );

  // Whether any question stem/option actually carries a built-in Chinese
  // translation. Used to avoid promising a "译" button that does not exist.
  const hasAnyQuestionZh = useMemo(
    () =>
      questionsToRender.some((q) => {
        const qAnalysis = questionAnalysisById.get(q.id);
        return (
          Boolean(getStemZh(q, qAnalysis)) ||
          (q.options ?? []).some((opt) => Boolean(getOptionZh(opt, qAnalysis)))
        );
      }),
    [questionsToRender, questionAnalysisById, getStemZh, getOptionZh]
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

  const isQuestionEditableForBank = useCallback(
    (q: ObjectiveQuestion) =>
      !(studyMode === "study" && checkedQuestionIds.has(q.id)),
    [studyMode, checkedQuestionIds]
  );

  const activeBankTargetQuestion = useMemo(() => {
    if (unit.type !== "banked_cloze" || !canInteractAnswer) return null;
    return (
      questionsToRender.find(
        (q) => q.id === focusedQuestionId && isQuestionEditableForBank(q)
      ) ??
      questionsToRender.find(
        (q) => isQuestionEditableForBank(q) && !answers[q.id]
      ) ??
      questionsToRender.find(isQuestionEditableForBank) ??
      null
    );
  }, [
    unit.type,
    questionsToRender,
    focusedQuestionId,
    answers,
    canInteractAnswer,
    isQuestionEditableForBank,
  ]);

  const handleOpenBlankPicker = (questionId: string) => {
    if (isReadingOnly) return;
    onFocusQuestion(questionId);
    setBankHint(null);
    const qChecked =
      showResultMarks ||
      (studyMode === "study" && checkedQuestionIds.has(questionId));
    if (canInteractAnswer && !qChecked) {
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
      const nextChecked =
        showResultMarks ||
        (studyMode === "study" && checkedQuestionIds.has(next.id));
      if (!nextChecked) {
        setQuickPickQuestionId(next.id);
      } else {
        setQuickPickQuestionId(null);
      }
      onFocusQuestion(next.id);
      setBankHint(null);
    }
  };

  // Banked Cloze word-bank click contract:
  // - word already selected for the active blank -> clear that blank
  // - word occupied by another blank -> never overwrite; jump to that blank
  // - otherwise fill the active blank, advancing only to the next empty blank
  const handleBankWordClick = (itemKey: string) => {
    if (!canInteractAnswer || !activeBankTargetQuestion) return;
    const target = activeBankTargetQuestion;
    onFocusQuestion(target.id);

    if (answers[target.id] === itemKey) {
      onSelectAnswer(target.id, "");
      setBankHint(`已清除第 ${target.number} 空的作答，可重新选词。`);
      return;
    }

    const occupying = questionsToRender.filter(
      (q) => q.id !== target.id && answers[q.id] === itemKey
    );
    if (occupying.length > 0) {
      const nums = occupying.map((q) => q.number).join("、");
      const first = occupying[0];
      onFocusQuestion(first.id);
      if (isQuestionEditableForBank(first)) {
        if (quickPickQuestionId) setQuickPickQuestionId(first.id);
        setBankHint(`该词已用于第 ${nums} 题，再次点击可取消。`);
      } else {
        setBankHint(
          `该词已用于第 ${nums} 题（已核对），如需修改请先重做该题。`
        );
      }
      return;
    }

    onSelectAnswer(target.id, itemKey);
    setBankHint(null);
    const nextEmpty = questionsToRender.find(
      (q) =>
        q.id !== target.id && isQuestionEditableForBank(q) && !answers[q.id]
    );
    if (nextEmpty) {
      onFocusQuestion(nextEmpty.id);
      if (quickPickQuestionId) setQuickPickQuestionId(nextEmpty.id);
    } else if (quickPickQuestionId) {
      setQuickPickQuestionId(null);
    }
  };

  // Same contract for the inline quick-picker drawer opened from {{n}} blanks.
  const handleQuickPickWord = (itemKey: string) => {
    const current = quickPickQuestion;
    if (!current || !canInteractAnswer) return;
    onFocusQuestion(current.id);

    if (answers[current.id] === itemKey) {
      onSelectAnswer(current.id, "");
      setBankHint(`已清除第 ${current.number} 空的作答，可重新选词。`);
      return;
    }

    const occupying = questionsToRender.filter(
      (q) => q.id !== current.id && answers[q.id] === itemKey
    );
    if (occupying.length > 0) {
      const nums = occupying.map((q) => q.number).join("、");
      const first = occupying[0];
      onFocusQuestion(first.id);
      if (isQuestionEditableForBank(first)) {
        setQuickPickQuestionId(first.id);
        setBankHint(`该词已用于第 ${nums} 题，再次点击可取消。`);
      } else {
        setBankHint(
          `该词已用于第 ${nums} 题（已核对），如需修改请先重做该题。`
        );
      }
      return;
    }

    onSelectAnswer(current.id, itemKey);
    setBankHint(null);
    const idx = questionsToRender.findIndex((q) => q.id === current.id);
    const nextQ =
      questionsToRender
        .slice(idx + 1)
        .find((q) => isQuestionEditableForBank(q) && !answers[q.id]) ??
      questionsToRender.slice(idx + 1).find(isQuestionEditableForBank);
    if (nextQ) {
      setQuickPickQuestionId(nextQ.id);
      onFocusQuestion(nextQ.id);
    } else {
      setQuickPickQuestionId(null);
    }
  };

  const handlePassageMouseUp = useCallback(() => {
    if (!allowWordLookup || effectiveTool !== "lookup") return;
    if (typeof window === "undefined") return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const raw = sel.toString().replace(/\s+/g, " ").trim();
    if (!raw.includes(" ")) return;
    // Match 2-4 English words (phrase lookup, e.g. "account for", "in terms of")
    if (
      !/^[A-Za-z]+(?:['’-][A-Za-z]+)*(?: [A-Za-z]+(?:['’-][A-Za-z]+)*){1,3}$/.test(
        raw
      )
    ) {
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;
    const contextNode = range.commonAncestorContainer;
    const contextText = (contextNode.textContent ?? raw)
      .replace(/\{\{(\d+)\}\}/g, "___")
      .trim()
      .slice(0, 260);
    onWordClick(raw, contextText || raw, rect);
  }, [allowWordLookup, effectiveTool, onWordClick]);

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Mobile < lg Sticky Pinned Sentence Card (outside left pane so it stays sticky over questions) */}
      {pinnedSentenceInfo && (
        <div className="sticky top-14 z-30 rounded-xl border border-amber-300 bg-amber-50/95 p-3 shadow-md backdrop-blur lg:hidden">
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

      {/* Left Pane: Passage */}
      <section
        onMouseUp={handlePassageMouseUp}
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
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-md px-2.5 py-1 font-medium transition sm:min-h-0 sm:px-2 ${
                  isStrictBlindExam
                    ? "cursor-not-allowed text-[var(--ink-muted)]/55"
                    : effectiveTool === "lookup"
                      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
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
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-md px-2.5 py-1 font-medium transition sm:min-h-0 sm:px-2 ${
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
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100 sm:min-h-0 sm:px-2"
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
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 py-1 text-xs font-medium transition sm:min-h-0 sm:px-2.5 ${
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

            {allowWordLookup && (
              <>
                <button
                  type="button"
                  onClick={() => setShowCoreVocab((v) => !v)}
                  className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 py-1 text-xs font-medium transition sm:min-h-0 sm:px-2.5 ${
                    showCoreVocab
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                  title="查看本篇高频核心词汇表"
                >
                  <BookMarked className="h-3.5 w-3.5" />
                  <span>核心词</span>
                </button>
                {vocabStatusMap && vocabStatusMap.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowVocabMarks((v) => !v)}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition sm:min-h-0 sm:px-2 ${
                      showVocabMarks
                        ? "border-amber-300 bg-amber-50 text-amber-900"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                    title="正文自动用琥珀虚线标出生词本复习中的词"
                  >
                    <span>{showVocabMarks ? "生词标注: 开" : "生词标注: 关"}</span>
                  </button>
                )}
              </>
            )}

            {allowShowZh && hasAnyZh && (
              <button
                type="button"
                onClick={() => setShowAllZh((v) => !v)}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 py-1 text-xs font-medium transition sm:min-h-0 sm:px-2.5 ${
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

        {/* P1-2: Passage Core High-Frequency Vocab Preview Drawer */}
        {allowWordLookup && showCoreVocab && (
          <PassageVocabDrawer
            paragraphs={unit.paragraphs}
            vocabStatusMap={vocabStatusMap}
            onWordClick={onWordClick}
            onClose={() => setShowCoreVocab(false)}
          />
        )}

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
                    const isLocateHighlighted =
                      effectiveHighlightedSentenceIds.includes(sentence.id);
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
                          vocabStatusMap={vocabStatusMap}
                          showVocabMarks={allowWordLookup && showVocabMarks}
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
                                  const qChecked =
                                    showResultMarks ||
                                    (studyMode === "study" &&
                                      checkedQuestionIds.has(q.id));
                                  return {
                                    questionId: q.id,
                                    number: q.number,
                                    selectedKey: answers[q.id],
                                    correctKey: q.answer,
                                    wordBank: unit.wordBank,
                                    isReview: qChecked,
                                    isActive:
                                      canInteractAnswer &&
                                      !qChecked &&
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
                              className={`relative ml-1 inline-flex items-center rounded px-1 py-0.5 font-sans text-[10px] align-middle transition after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[''] sm:after:hidden ${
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
                          className={`relative ml-1 inline-flex items-center rounded px-1 py-0.5 font-sans text-[10px] align-middle after:absolute after:-inset-x-1.5 after:-inset-y-3 after:content-[''] lg:hidden ${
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
                      className="relative ml-2 inline-flex items-center rounded border border-[var(--paper-border)] px-1.5 py-0.5 font-sans text-[10px] text-[var(--ink-muted)] after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] hover:border-[var(--accent)] hover:text-[var(--accent)] sm:after:hidden"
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

      {/* Right Pane: Deep Analysis Panel in analysis mode; Interactive Question Cards in study / exam / wrong modes (hidden in Reading Mode) */}
      {!isReadingOnly && (
        <section className="space-y-4 lg:col-span-5 lg:max-h-[calc(100vh-14.5rem)] lg:overflow-y-auto lg:pr-1">
          {isAnalysisMode ? (
            (() => {
              const activeIdx = Math.max(
                0,
                questionsToRender.findIndex((q) => q.id === focusedQuestionId)
              );
              const activeQ = questionsToRender[activeIdx] ?? null;
              if (!activeQ) {
                return (
                  <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 text-center text-xs text-[var(--ink-muted)]">
                    本篇暂无题目。
                  </div>
                );
              }
              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3 shadow-xs">
                    {questionsToRender.map((q) => {
                      const active = q.id === activeQ.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => onFocusQuestion(q.id)}
                          className={`inline-flex h-7 min-w-7 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border px-2 text-xs font-bold tabular-nums tracking-normal transition ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                              : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                          }`}
                        >
                          {q.number}
                        </button>
                      );
                    })}
                  </div>
                  <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center whitespace-nowrap rounded-md bg-[var(--ink)] px-1.5 text-xs font-bold tabular-nums tracking-normal text-white">
                        {activeQ.number}
                      </span>
                      <p className="text-sm font-medium leading-snug text-[var(--ink)]">
                        {activeQ.prompt ? (
                          <TokenizedText
                            text={activeQ.prompt}
                            sentenceId={`analysis-stem-${activeQ.id}`}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        ) : (
                          `第 ${activeQ.number} 空 · 选词填空`
                        )}
                      </p>
                    </div>
                    {activeQ.options && activeQ.options.length > 0 && (
                      <div className="mt-3 space-y-1.5">
                        {activeQ.options.map((opt) => (
                          <div
                            key={opt.key}
                            className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs text-[var(--ink)]"
                          >
                            <span className="mr-1.5 font-bold">{opt.key}.</span>
                            <span className="font-reading text-[13px]">
                              <TokenizedText
                                text={opt.text}
                                sentenceId={`analysis-opt-${activeQ.id}-${opt.key}`}
                                allowWordLookup={allowWordLookup}
                                onWordClick={onWordClick}
                              />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <AnswerReviewPanel
                    paperId={paperId}
                    contentHash={contentHash}
                    userId={userId}
                    partType="reading"
                    questionId={activeQ.id}
                    questionNumber={activeQ.number}
                    flagged={flaggedSet.has(activeQ.id)}
                    userAnswer={answers[activeQ.id]}
                    questionIndex={activeIdx}
                    totalQuestions={questionsToRender.length}
                    hasPrev={activeIdx > 0}
                    hasNext={activeIdx < questionsToRender.length - 1}
                    onPrev={
                      activeIdx > 0
                        ? () =>
                            onFocusQuestion(questionsToRender[activeIdx - 1].id)
                        : undefined
                    }
                    onNext={
                      activeIdx < questionsToRender.length - 1
                        ? () =>
                            onFocusQuestion(questionsToRender[activeIdx + 1].id)
                        : undefined
                    }
                    onHighlightEvidence={handleLocateAndDissect}
                    onResultLoaded={handleAnswerCheckResult}
                    onToggleWrongErrorTag={onToggleWrongErrorTag}
                  />
                </div>
              );
            })()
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
                    : studyMode === "exam"
                      ? unit.type === "banked_cloze"
                        ? "模拟考场 · 点击原文空格或下方词库填入当前空"
                        : unit.type === "long_reading"
                          ? "模拟考场 · 点击段落字母作答"
                          : "模拟考场 · 点击选项作答"
                      : unit.type === "banked_cloze"
                        ? "点击原文空格直接选词，或在下方词库点击填入当前空 · 点击英文单词查词"
                        : unit.type === "long_reading"
                          ? "点击段落字母选答案 · 点击英文单词查词 · 点「译」看单句译文"
                          : "点击左侧 A/B/C/D 或空白处选答案 · 点击英文单词查词 · 点「译」看单句译文"}
                  {allowShowZh && !hasAnyZh && !hasAnyQuestionZh && (
                    <span className="text-[var(--ink-muted)]">
                      {" "}
                      · 本卷暂未提供内置译文
                    </span>
                  )}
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
                      const used = usedNums.length > 0;
                      const isSelectedForActive =
                        Boolean(activeBankTargetQuestion) &&
                        answers[activeBankTargetQuestion!.id] === item.key;

                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={!activeBankTargetQuestion}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleBankWordClick(item.key);
                          }}
                          className={`min-h-[44px] rounded-lg border px-2 py-1.5 text-left transition disabled:cursor-default ${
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
                              <span
                                className="shrink-0 whitespace-nowrap rounded bg-white/80 px-1 text-[10px] font-semibold tabular-nums tracking-normal text-[var(--ink-muted)]"
                                title={`已用于第 ${usedNums.join("、")} 空`}
                              >
                                {usedNums.length === 1
                                  ? `第${usedNums[0]}题`
                                  : `${usedNums.join("、")}题`}
                              </span>
                            )}
                          </div>
                          {allowShowZh &&
                            (showAllZh || showResultMarks) &&
                            item.zh && (
                              <div className="mt-0.5 text-[10px] text-[var(--ink-muted)] no-underline">
                                {item.zh}
                              </div>
                            )}
                        </button>
                      );
                    })}
                  </div>
                  {bankHint && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-900"
                    >
                      {bankHint}
                    </div>
                  )}
                </div>
              )}

              {/* Question Cards */}
              {questionsToRender.map((q, qIdx) => {
                const selected = answers[q.id] ?? "";
                const elimList = canInteractAnswer
                  ? eliminated[q.id] ?? []
                  : [];
                const isQuestionChecked =
                  showResultMarks ||
                  (studyMode === "study" && checkedQuestionIds.has(q.id));
                const canInteractQuestion =
                  canInteractAnswer && !isQuestionChecked;
                const isCorrect = isQuestionChecked && selected === q.answer;
                const isFocused = focusedQuestionId === q.id;
                const isFlagged = flaggedSet.has(q.id);
                const qAnalysis =
                  questionAnalysisById.get(q.id) ??
                  analysis?.questions.find(
                    (item) => item.questionNumber === q.number
                  ) ??
                  null;
                const stemZh = getStemZh(q, qAnalysis);
                const isStemZhOpen = Boolean(openStemZh[q.id]);
                const shouldShowStemZhBlock =
                  allowShowZh &&
                  Boolean(stemZh) &&
                  (isStemZhOpen || showAllZh);
                const isHintOpen =
                  studyMode === "study" &&
                  !isQuestionChecked &&
                  openHintIds.has(q.id);
                const evIds =
                  checkedResults[q.id]?.evidenceSentenceIds ??
                  aiEvidenceMap.get(q.id) ??
                  q.evidenceSentenceIds ??
                  [];
                const wrongRec = wrongByQuestionId.get(q.id);
                const activeErrorTags = wrongRec?.errorTags ?? [];
                const isRewrong = wrongRetestActive && rewrongIdSet.has(q.id);

                return (
                  <div
                    key={q.id}
                    ref={(el) => {
                      questionRefs.current[q.id] = el;
                    }}
                    onClick={() => onFocusQuestion(q.id)}
                    className={`rounded-2xl border p-4 shadow-xs transition ${
                      isRewrong
                        ? isFocused
                          ? "border-amber-400 bg-amber-50/35 ring-2 ring-amber-300/60"
                          : "border-amber-300 bg-amber-50/25 ring-1 ring-amber-200/70"
                        : isFocused
                          ? "border-[var(--accent)] bg-[var(--paper-surface)] ring-2 ring-[var(--accent)]/15"
                          : "border-[var(--paper-border)] bg-[var(--paper-surface)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <span
                          className={`mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-1.5 text-xs font-bold tabular-nums tracking-normal ${
                            isQuestionChecked
                              ? isCorrect
                                ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                                : "bg-[var(--wrong-soft)] text-[var(--wrong)]"
                              : selected
                                ? "bg-[var(--accent)] text-white"
                                : "bg-[var(--paper-subtle)] text-[var(--ink)]"
                          }`}
                        >
                          {q.number}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {q.prompt ? (
                            <p className="text-sm font-medium leading-snug text-[var(--ink)]">
                              <TokenizedText
                                text={q.prompt}
                                sentenceId={`stem-${q.id}`}
                                allowWordLookup={allowWordLookup}
                                interactionTool={effectiveTool}
                                highlightedTokens={highlightedTokens}
                                onToggleTokenHighlight={
                                  onToggleReadingHighlight
                                    ? (tokKey) =>
                                        onToggleReadingHighlight(unit.id, tokKey)
                                    : undefined
                                }
                                onWordClick={onWordClick}
                              />
                            </p>
                          ) : (
                            <p className="text-sm font-medium text-[var(--ink)]">
                              第 {q.number} 空 · 请选择词库中对应字母
                            </p>
                          )}
                          {shouldShowStemZhBlock && stemZh && (
                            <p className="rounded-lg border-l-2 border-[var(--accent)]/50 bg-[var(--paper-bg)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                              {stemZh}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                          {onToggleFlag && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFocusQuestion(q.id);
                                onToggleFlag(q.id);
                              }}
                              aria-pressed={isFlagged}
                              aria-label={
                                isFlagged ? "取消标记本题" : "标记本题"
                              }
                              title={
                                isFlagged
                                  ? "取消标记（快捷键 F）"
                                  : "标记本题待回看（快捷键 F）"
                              }
                              className={`inline-flex h-11 w-11 items-center justify-center rounded-md border transition sm:h-6 sm:w-6 ${
                                isFlagged
                                  ? "border-amber-400 bg-amber-100 text-amber-700"
                                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-amber-300 hover:text-amber-700"
                              }`}
                            >
                              <Flag
                                className={`h-3.5 w-3.5 ${
                                  isFlagged ? "fill-amber-500" : ""
                                }`}
                              />
                            </button>
                          )}
                          {allowShowZh && Boolean(stemZh) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFocusQuestion(q.id);
                                setOpenStemZh((prev) => ({
                                  ...prev,
                                  [q.id]: !prev[q.id],
                                }));
                              }}
                              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border px-2 py-0.5 text-[11px] font-medium transition sm:min-h-0 sm:min-w-0 sm:px-1.5 ${
                                isStemZhOpen || (showAllZh && Boolean(stemZh))
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                              }`}
                              title={isStemZhOpen ? "收起题干译文" : "查看题干译文"}
                            >
                              译
                            </button>
                          )}
                          {isQuestionChecked &&
                            (isCorrect ? (
                              <CheckCircle2 className="h-4 w-4 text-[var(--correct)]" />
                            ) : (
                              <XCircle className="h-4 w-4 text-[var(--wrong)]" />
                            ))}
                          {isQuestionChecked &&
                            showExplainAndLocate &&
                            evIds.length > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onFocusQuestion(q.id);
                                    locateEvidence(evIds);
                                    if (isRewrong) {
                                      onMarkRewrongViewed?.(q.id);
                                    }
                                  }}
                                  className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100 sm:min-h-0 sm:px-2"
                                  title="在左侧原文高亮定位句"
                                >
                                  <Crosshair className="h-3 w-3" />
                                  定位原文
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onFocusQuestion(q.id);
                                    setPinnedSentenceId((prev) =>
                                      prev === evIds[0] ? null : evIds[0]
                                    );
                                    setPinnedExpanded(false);
                                  }}
                                  className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-medium lg:hidden ${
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
                    </div>

                    {/* Non-spoiler Locate Hint Toggle in Study Mode (pre-check) */}
                    {studyMode === "study" && !isQuestionChecked && (
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          onFocusQuestion(q.id);
                        }}
                        className="mt-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenHintIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(q.id)) {
                                next.delete(q.id);
                              } else {
                                next.add(q.id);
                              }
                              return next;
                            });
                          }}
                          className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 py-1 text-[11px] font-medium transition sm:min-h-0 sm:px-2 ${
                            isHintOpen
                              ? "border-amber-300 bg-amber-50 text-amber-900"
                              : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-amber-300 hover:text-amber-900"
                          }`}
                        >
                          <Lightbulb className="h-3 w-3" />
                          <span>定位提示（不泄答案）</span>
                          {isHintOpen ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>

                        {isHintOpen && (
                          <div className="mt-2 space-y-2 rounded-xl border border-amber-200/80 bg-amber-50/55 px-3 py-2 text-[11px] text-amber-950">
                            {qAnalysis?.paragraphRange ||
                            (qAnalysis?.stemKeywords?.length ?? 0) > 0 ||
                            evIds.length > 0 ? (
                              <>
                                {qAnalysis?.paragraphRange && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Compass className="h-3 w-3 shrink-0 text-amber-700" />
                                    <span className="font-semibold">
                                      定位区间：
                                    </span>
                                    <span className="rounded bg-white px-1.5 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200">
                                      {qAnalysis.paragraphRange}
                                    </span>
                                  </div>
                                )}
                                {qAnalysis &&
                                  qAnalysis.stemKeywords.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1">
                                      <span className="font-semibold text-amber-900">
                                        题干定位词：
                                      </span>
                                      {qAnalysis.stemKeywords.map((kw) => (
                                        <span
                                          key={kw}
                                          className="rounded bg-amber-100/90 px-1.5 py-0.5 font-reading font-medium text-amber-950"
                                        >
                                          {kw}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                {evIds.length > 0 && (
                                  <div className="flex items-center justify-between gap-2 pt-0.5">
                                    <span className="text-[10px] text-amber-800/80">
                                      仅高亮原文定位句，不揭示答案与解析
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => locateEvidence(evIds)}
                                      className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                    >
                                      <Crosshair className="h-3 w-3" />
                                      <span>去原文定位</span>
                                    </button>
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-amber-900/85">
                                  暂无段落区间与关键词提示，可结合题干与原文自行定位。
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Choice Controls by Reading Type */}
                    {unit.type === "careful_reading" && q.options && (
                      <div className="mt-3 space-y-2">
                        {q.options.map((opt) => {
                          const isPicked = selected === opt.key;
                          const isElim = elimList.includes(opt.key);
                          const isRightOpt = opt.key === q.answer;
                          const optAnalysis =
                            qAnalysis?.optionsAnalysis?.find(
                              (o) =>
                                o.label.toUpperCase() === opt.key.toUpperCase()
                            ) ?? null;
                          const optZh = getOptionZh(opt, qAnalysis);
                          const optZhKey = `${q.id}:${opt.key}`;
                          const isOptZhOpen = Boolean(openOptionZh[optZhKey]);
                          const shouldShowOptZhBlock =
                            allowShowZh &&
                            (isOptZhOpen || (showAllZh && Boolean(optZh)));

                          let btnCls =
                            "border-[var(--paper-border)] bg-[var(--paper-bg)] hover:border-[var(--accent)]/50";
                          if (isQuestionChecked) {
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
                          if (isQuestionChecked) {
                            if (isRightOpt) {
                              badgeCls = "bg-[var(--correct)] text-white";
                            } else if (isPicked && !isRightOpt) {
                              badgeCls = "bg-[var(--wrong)] text-white";
                            }
                          } else if (isPicked) {
                            badgeCls =
                              "bg-[var(--accent)] text-white ring-2 ring-[var(--accent)]/25";
                          }

                          const polarityBadge =
                            isQuestionChecked && optAnalysis
                              ? optAnalysis.polarity === "positive"
                                ? {
                                    text: "🟢正向",
                                    cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
                                  }
                                : optAnalysis.polarity === "negative"
                                  ? {
                                      text: "🔴负向",
                                      cls: "border-rose-200 bg-rose-50 text-rose-700",
                                    }
                                  : {
                                      text: "⚪中性",
                                      cls: "border-slate-200 bg-slate-50 text-slate-600",
                                    }
                              : null;

                          return (
                            <div
                              key={opt.key}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (!canInteractQuestion) return;
                                onFocusQuestion(q.id);
                                // Selected and eliminated are mutually exclusive.
                                if (!isElim && isPicked) {
                                  onSelectAnswer(q.id, "");
                                }
                                onToggleEliminate(q.id, opt.key);
                              }}
                              className={`flex w-full items-stretch rounded-xl border transition ${btnCls}`}
                            >
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!canInteractQuestion) return;
                                  onFocusQuestion(q.id);
                                  // Picking an eliminated option restores it first.
                                  if (isElim) {
                                    onToggleEliminate(q.id, opt.key);
                                  }
                                  onSelectAnswer(q.id, opt.key);
                                }}
                                className={`flex flex-1 items-start gap-2.5 px-3 py-2 text-left text-xs ${
                                  canInteractQuestion
                                    ? "cursor-pointer"
                                    : "cursor-default"
                                } ${
                                  isElim && canInteractQuestion
                                    ? "opacity-45 line-through"
                                    : ""
                                }`}
                              >
                                <button
                                  type="button"
                                  disabled={!canInteractQuestion}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!canInteractQuestion) return;
                                    onFocusQuestion(q.id);
                                    if (isElim) {
                                      onToggleEliminate(q.id, opt.key);
                                    }
                                    onSelectAnswer(q.id, opt.key);
                                  }}
                                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums tracking-normal transition disabled:cursor-default ${
                                    canInteractQuestion ? "cursor-pointer" : ""
                                  } ${badgeCls}`}
                                  aria-label={`选择选项 ${opt.key}`}
                                >
                                  {opt.key}
                                </button>
                                <div className="min-w-0 flex-1 leading-relaxed">
                                  <div className="flex flex-wrap items-baseline gap-1.5">
                                    <span className="font-reading text-[13px]">
                                      <TokenizedText
                                        text={opt.text}
                                        sentenceId={`opt-${q.id}-${opt.key}`}
                                        allowWordLookup={
                                          !canInteractQuestion && allowWordLookup
                                        }
                                        interactionTool={
                                          canInteractQuestion
                                            ? "lookup"
                                            : effectiveTool
                                        }
                                        highlightedTokens={highlightedTokens}
                                        onToggleTokenHighlight={
                                          !canInteractQuestion &&
                                          onToggleReadingHighlight
                                            ? (tokKey) =>
                                                onToggleReadingHighlight(
                                                  unit.id,
                                                  tokKey
                                                )
                                            : undefined
                                        }
                                        onWordClick={onWordClick}
                                      />
                                    </span>
                                    {polarityBadge && (
                                      <span
                                        className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0 font-sans text-[10px] font-semibold ${polarityBadge.cls}`}
                                      >
                                        {polarityBadge.text}
                                      </span>
                                    )}
                                  </div>
                                  {shouldShowOptZhBlock && optZh && (
                                    <span className="mt-1 block text-[11px] leading-relaxed text-[var(--ink-muted)]">
                                      {optZh}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {(allowShowZh || canInteractQuestion) && (
                                <div className="flex shrink-0 items-stretch border-l border-[var(--paper-border)]/70">
                                  {allowShowZh && Boolean(optZh) && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onFocusQuestion(q.id);
                                        setOpenOptionZh((prev) => ({
                                          ...prev,
                                          [optZhKey]: !prev[optZhKey],
                                        }));
                                      }}
                                      className={`flex items-center justify-center px-2 text-[11px] font-medium transition ${
                                        isOptZhOpen ||
                                        (showAllZh && Boolean(optZh))
                                          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                                          : "text-[var(--ink-muted)]/75 hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                                      }`}
                                      title={
                                        isOptZhOpen
                                          ? "收起选项译文"
                                          : "查看选项译文"
                                      }
                                      aria-label={
                                        isOptZhOpen
                                          ? "收起选项译文"
                                          : "查看选项译文"
                                      }
                                    >
                                      译
                                    </button>
                                  )}
                                  {canInteractQuestion && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onFocusQuestion(q.id);
                                        if (!isElim && isPicked) {
                                          onSelectAnswer(q.id, "");
                                        }
                                        onToggleEliminate(q.id, opt.key);
                                      }}
                                      className={`flex min-h-[36px] min-w-[36px] items-center justify-center px-2.5 transition ${
                                        allowShowZh
                                          ? "border-l border-[var(--paper-border)]/70"
                                          : ""
                                      } ${
                                        isElim
                                          ? "text-[var(--wrong)]"
                                          : "text-[var(--ink-muted)]/60 hover:text-[var(--ink)]"
                                      }`}
                                      title={
                                        isElim
                                          ? "取消划掉排除"
                                          : "划掉排除此选项"
                                      }
                                      aria-label={
                                        isElim
                                          ? "取消划掉排除"
                                          : "划掉排除此选项"
                                      }
                                    >
                                      <Strikethrough className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {unit.type === "long_reading" && (
                      <div className="mt-3 grid grid-cols-6 gap-1.5 sm:flex sm:flex-wrap">
                        {paragraphLabels.map((label) => {
                          const isPicked = selected === label;
                          const isElim = elimList.includes(label);
                          const isRightOpt = label === q.answer;
                          const usedByOtherNums = (
                            usedParagraphByNumbers.get(label) ?? []
                          ).filter((num) => num !== q.number);
                          const usedElsewhere = usedByOtherNums.length > 0;

                          let pillCls =
                            "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]";
                          if (isQuestionChecked) {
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
                              disabled={!canInteractQuestion}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!canInteractQuestion) return;
                                onFocusQuestion(q.id);
                                if (touchEliminateMode) {
                                  if (!isElim && isPicked) {
                                    onSelectAnswer(q.id, "");
                                  }
                                  onToggleEliminate(q.id, label);
                                } else {
                                  if (isElim) {
                                    onToggleEliminate(q.id, label);
                                  }
                                  onSelectAnswer(q.id, label);
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (!canInteractQuestion) return;
                                onFocusQuestion(q.id);
                                if (!isElim && isPicked) {
                                  onSelectAnswer(q.id, "");
                                }
                                onToggleEliminate(q.id, label);
                              }}
                              className={`relative h-11 rounded-lg border text-xs font-bold tabular-nums tracking-normal transition disabled:cursor-default sm:h-9 sm:w-9 ${pillCls} ${
                                isElim && canInteractQuestion
                                  ? "opacity-35 line-through"
                                  : ""
                              }`}
                              title={
                                canInteractQuestion
                                  ? usedElsewhere
                                    ? `已被第 ${usedByOtherNums.join("、")} 题选用 · 左键选择 / 右键排除`
                                    : "左键选择 · 右键划掉排除"
                                  : undefined
                              }
                            >
                              {label}
                              {canInteractQuestion &&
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
                        <select
                          disabled={!canInteractQuestion}
                          value={selected}
                          onChange={(e) => {
                            onFocusQuestion(q.id);
                            setBankHint(null);
                            onSelectAnswer(q.id, e.target.value);
                            // Move focus off the native select so the F flag shortcut
                            // (a window-level keydown) keeps working after a pick.
                            e.currentTarget.blur();
                          }}
                          className="min-h-[44px] rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-80"
                        >
                          <option value="">-- 选择词库选项 --</option>
                          {unit.wordBank.map((w) => {
                            const usedByOtherNums = (
                              usedBankByNumbers.get(w.key) ?? []
                            ).filter((num) => num !== q.number);
                            return (
                              <option
                                key={w.key}
                                value={w.key}
                                disabled={usedByOtherNums.length > 0}
                              >
                                {w.key}. {w.text}
                                {usedByOtherNums.length > 0
                                  ? `（已用于第 ${usedByOtherNums.join("、")} 题）`
                                  : ""}
                              </option>
                            );
                          })}
                        </select>
                        {isQuestionChecked && (
                          <span className="text-xs font-semibold text-[var(--correct)]">
                            正确答案：{q.answer}.{" "}
                            {
                              unit.wordBank.find((w) => w.key === q.answer)
                                ?.text
                            }
                          </span>
                        )}
                      </div>
                    )}

                    {/* Study-Mode Single-Question Immediate Check / View Review Button */}
                    {studyMode === "study" && !isQuestionChecked && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-3 flex items-center justify-end"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCheckedQuestionIds((prev) => {
                              const next = new Set(prev);
                              next.add(q.id);
                              return next;
                            });
                            setOpenReviewQuestionIds((prev) => {
                              const next = new Set(prev);
                              next.add(q.id);
                              return next;
                            });
                            onFocusQuestion(q.id);
                            if (quickPickQuestionId === q.id) {
                              setQuickPickQuestionId(null);
                            }
                          }}
                          className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:min-h-0 sm:px-3 ${
                            selected
                              ? "bg-[var(--accent)] text-white shadow-xs hover:brightness-95"
                              : "border border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          }`}
                        >
                          {selected ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>核对并查看解析</span>
                            </>
                          ) : (
                            <>
                              <BookOpenCheck className="h-3.5 w-3.5" />
                              <span>查看解析</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* Post-check Inline AnswerReviewPanel (replaces CoachReviewCard) */}
                    {isQuestionChecked && (
                      <div
                        ref={(el) => {
                          reviewPanelRefs.current[q.id] = el;
                        }}
                        data-rewrong-qid={isRewrong ? q.id : undefined}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-3"
                      >
                        {openReviewQuestionIds.has(q.id) ? (
                          <AnswerReviewPanel
                            paperId={paperId}
                            contentHash={contentHash}
                            userId={userId}
                            partType="reading"
                            questionId={q.id}
                            questionNumber={q.number}
                            flagged={isFlagged}
                            userAnswer={selected || undefined}
                            questionIndex={qIdx}
                            totalQuestions={questionsToRender.length}
                            hasPrev={qIdx > 0}
                            hasNext={qIdx < questionsToRender.length - 1}
                            onPrev={
                              qIdx > 0
                                ? () => {
                                    const prevQ = questionsToRender[qIdx - 1];
                                    const proceed = () => {
                                      setCheckedQuestionIds((prev) => {
                                        const next = new Set(prev);
                                        next.add(prevQ.id);
                                        return next;
                                      });
                                      setOpenReviewQuestionIds((prev) => {
                                        const next = new Set(prev);
                                        next.add(prevQ.id);
                                        return next;
                                      });
                                      onFocusQuestion(prevQ.id);
                                    };
                                    if (
                                      wrongRetestActive &&
                                      onBeforeReviewNavigate
                                    ) {
                                      onBeforeReviewNavigate(
                                        q.id,
                                        prevQ.id,
                                        questionsToRender.map(
                                          (item) => item.id
                                        ),
                                        proceed
                                      );
                                      return;
                                    }
                                    proceed();
                                  }
                                : undefined
                            }
                            onNext={
                              qIdx < questionsToRender.length - 1
                                ? () => {
                                    const nextQ = questionsToRender[qIdx + 1];
                                    const proceed = () => {
                                      setCheckedQuestionIds((prev) => {
                                        const next = new Set(prev);
                                        next.add(nextQ.id);
                                        return next;
                                      });
                                      setOpenReviewQuestionIds((prev) => {
                                        const next = new Set(prev);
                                        next.add(nextQ.id);
                                        return next;
                                      });
                                      onFocusQuestion(nextQ.id);
                                    };
                                    if (
                                      wrongRetestActive &&
                                      onBeforeReviewNavigate
                                    ) {
                                      onBeforeReviewNavigate(
                                        q.id,
                                        nextQ.id,
                                        questionsToRender.map(
                                          (item) => item.id
                                        ),
                                        proceed
                                      );
                                      return;
                                    }
                                    proceed();
                                  }
                                : undefined
                            }
                            onHighlightEvidence={handleLocateAndDissect}
                            onResultLoaded={handleAnswerCheckResult}
                            onToggleWrongErrorTag={onToggleWrongErrorTag}
                            wrongRetest={isRewrong}
                            autoHighlightEvidence={studyMode !== "wrong"}
                            onReviewAction={onMarkRewrongViewed}
                            compact
                          />
                        ) : (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenReviewQuestionIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(q.id);
                                  return next;
                                });
                                onFocusQuestion(q.id);
                              }}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95 sm:min-h-0 sm:px-3"
                            >
                              <BookOpenCheck className="h-3.5 w-3.5" />
                              <span>查看解析</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Post-check Wrong Question Error Tagging Row (hidden when AnswerReviewPanel is open to avoid duplicate tag rows) */}
                    {isQuestionChecked &&
                      !openReviewQuestionIds.has(q.id) &&
                      Boolean(selected) &&
                      selected !== q.answer &&
                      onToggleWrongErrorTag &&
                      (showResultMarks || Boolean(wrongRec)) && (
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
                    {isQuestionChecked &&
                      Boolean(selected) &&
                      selected !== q.answer &&
                      !showResultMarks &&
                      !wrongRec && (
                        <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
                          提示：提交本篇或整卷后，可将此错题及错因标签同步至错题本。
                        </p>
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
        quickPickQuestion &&
        !(studyMode === "study" && checkedQuestionIds.has(quickPickQuestion.id)) && (
          <div
            role="dialog"
            aria-label={`第 ${quickPickQuestion.number} 空快速选词`}
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-3 bottom-[4.75rem] z-40 mx-auto max-w-xl rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl ring-1 ring-black/5"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center whitespace-nowrap rounded-md bg-[var(--accent)] px-1.5 text-xs font-bold tabular-nums tracking-normal text-white">
                  {quickPickQuestion.number}
                </span>
                <span className="text-xs font-semibold text-[var(--ink)]">
                  快速选择第 {quickPickQuestion.number} 空答案
                </span>
                {answers[quickPickQuestion.id] && (
                  <button
                    type="button"
                    onClick={() => {
                      onFocusQuestion(quickPickQuestion.id);
                      onSelectAnswer(quickPickQuestion.id, "");
                      setBankHint(
                        `已清除第 ${quickPickQuestion.number} 空的作答，可重新选词。`
                      );
                    }}
                    className="min-h-[36px] rounded-md border border-[var(--paper-border)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)] hover:border-[var(--wrong)] hover:text-[var(--wrong)]"
                  >
                    清除已选
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepQuickPick(-1)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--paper-border)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  title="上一空"
                  aria-label="上一空"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepQuickPick(1)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--paper-border)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  title="下一空"
                  aria-label="下一空"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setQuickPickQuestionId(null)}
                  className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                  aria-label="关闭快速选词"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {bankHint && (
              <div
                role="status"
                aria-live="polite"
                className="mb-2.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-900"
              >
                {bankHint}
              </div>
            )}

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
                    onClick={() => handleQuickPickWord(item.key)}
                    className={`min-h-[44px] rounded-lg border px-2 py-1.5 text-left transition ${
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
                        <span className="shrink-0 whitespace-nowrap text-[10px] tabular-nums tracking-normal opacity-75">
                          第{usedNums[0]}题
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
