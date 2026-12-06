"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Headphones,
  Languages,
  LayoutGrid,
  Loader2,
  PenTool,
  Radio,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import type { PaperAudioRuntimeStatus } from "@/lib/papers/audio";
import type { PaperCompleteness } from "@/lib/papers/types";
import { parseErrorTags } from "@/lib/knowledge/reading-error-tags";
import {
  applyModeAvailability,
  DEFAULT_MODE_STORAGE_KEY,
  getPaperModeStorageKey,
  getUnitModeStorageKey,
  isValidStudyMode,
  normalizeStudyModeParam,
  resolvePreferredMode,
  STUDY_MODE_LIST,
  type StudyMode,
} from "@/lib/practice/modes";
import { writeLastPracticePosition } from "@/lib/practice/last-position";
import type { ObjectiveQuestion, Paper } from "@/lib/schema/paper";
import type { ScoreReport, SkippablePaperPart } from "@/lib/scoring/cet4";
import type {
  ReadingWrongRecord,
  UnitAttemptRecord,
} from "@/lib/practice/types";
import { ListeningPlayer } from "./ListeningPlayer";
import type { PaperAudioInfo } from "./PracticePaperClient";
import { TokenReader } from "./TokenReader";
import { TranslationView } from "./TranslationView";
import { WordPopover, type SelectedWordState } from "./WordPopover";
import { WritingView } from "./WritingView";

type ActivePartKey = "reading" | "listening" | "writing" | "translation";

interface SavedAttemptSummary extends UnitAttemptRecord {
  eliminatedJson: string;
}

export interface UnresolvedWrongItem {
  questionId: string;
  unitId: string;
}

export interface InitialPaperWrongItem {
  id?: number;
  questionId: string;
  unitId: string;
  status: string;
  errorTags: string | string[];
}

interface PracticeWorkspaceProps {
  paper: Paper;
  audio?: PaperAudioInfo;
  completeness?: PaperCompleteness;
  latestAttempt: SavedAttemptSummary | null;
  paperAttempts?: UnitAttemptRecord[];
  initialUnresolvedWrongs?: UnresolvedWrongItem[];
  initialPaperWrongs?: InitialPaperWrongItem[];
  contentHash?: string;
  userId?: string;
}

interface ExamSkipDialogState {
  kind: "enter_exam" | "skip_listening" | "submit_without_listening";
  title: string;
  description: string;
  confirmLabel: string;
}

interface FlatNavQuestion {
  id: string;
  number: number;
  answer: string;
  part: "listening" | "reading";
  unitId: string;
  groupKey: string;
  groupLabel: string;
}

interface AnswerSheetGroup {
  key: string;
  label: string;
  questions: FlatNavQuestion[];
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function PracticeWorkspace({
  paper,
  audio,
  completeness,
  latestAttempt,
  paperAttempts: initialPaperAttempts = [],
  initialUnresolvedWrongs = [],
  initialPaperWrongs = [],
  contentHash,
  userId,
}: PracticeWorkspaceProps) {
  const searchParams = useSearchParams();

  const hasListeningUnits = (paper.parts.listening?.units.length ?? 0) > 0;
  const isReadingOnlyPaper =
    completeness === "reading_only" || !hasListeningUnits;
  const resolvedAudioStatus: PaperAudioRuntimeStatus =
    audio?.status ?? "missing";
  const hasPlayableListeningAudio =
    hasListeningUnits &&
    resolvedAudioStatus === "ok" &&
    Boolean(audio?.audioUrl);

  // Build ordered objective question index + grouped sections for bottom answer sheet
  const { allObjectiveQuestions, answerSheetGroups, allUnitIds } = useMemo(() => {
    const list: FlatNavQuestion[] = [];
    const groupMap = new Map<string, AnswerSheetGroup>();
    const unitIds: string[] = [];

    const pushToGroup = (q: FlatNavQuestion) => {
      list.push(q);
      let g = groupMap.get(q.groupKey);
      if (!g) {
        g = { key: q.groupKey, label: q.groupLabel, questions: [] };
        groupMap.set(q.groupKey, g);
      }
      g.questions.push(q);
    };

    paper.parts.listening?.units.forEach((u) => {
      unitIds.push(u.id);
      u.questions.forEach((q) => {
        pushToGroup({
          id: q.id,
          number: q.number,
          answer: q.answer,
          part: "listening",
          unitId: u.id,
          groupKey: "listening",
          groupLabel: "听力理解",
        });
      });
    });

    paper.parts.reading?.units.forEach((u) => {
      unitIds.push(u.id);
      const groupKey =
        u.type === "banked_cloze"
          ? "reading-banked"
          : u.type === "long_reading"
            ? "reading-long"
            : "reading-careful";
      const groupLabel =
        u.type === "banked_cloze"
          ? "选词填空"
          : u.type === "long_reading"
            ? "长篇阅读匹配"
            : "仔细阅读";
      u.questions.forEach((q) => {
        pushToGroup({
          id: q.id,
          number: q.number,
          answer: q.answer,
          part: "reading",
          unitId: u.id,
          groupKey,
          groupLabel,
        });
      });
    });

    if (paper.parts.writing) unitIds.push(paper.parts.writing.id);
    if (paper.parts.translation) unitIds.push(paper.parts.translation.id);

    return {
      allObjectiveQuestions: list,
      answerSheetGroups: Array.from(groupMap.values()),
      allUnitIds: unitIds,
    };
  }, [paper]);

  // Determine initial part & unit from URL query params (?part=...&unit=...&q=...&mode=...)
  const initialSelection = useMemo(() => {
    const qUnit = searchParams.get("unit");
    const qPart = searchParams.get("part") as ActivePartKey | null;
    const urlMode = normalizeStudyModeParam(searchParams.get("mode"));
    const qFocus = searchParams.get("q");

    let part: ActivePartKey = "reading";
    let unitId = paper.parts.reading?.units[0]?.id ?? "";

    if (qUnit) {
      const lHit = paper.parts.listening?.units.find((u) => u.id === qUnit);
      const rHit = paper.parts.reading?.units.find((u) => u.id === qUnit);
      if (lHit) {
        part = "listening";
        unitId = lHit.id;
      } else if (rHit) {
        part = "reading";
        unitId = rHit.id;
      } else if (paper.parts.writing?.id === qUnit) {
        part = "writing";
        unitId = qUnit;
      } else if (paper.parts.translation?.id === qUnit) {
        part = "translation";
        unitId = qUnit;
      }
    } else if (qPart && paper.parts[qPart]) {
      part = qPart;
      if (qPart === "listening") {
        unitId = paper.parts.listening?.units[0]?.id ?? "";
      } else if (qPart === "reading") {
        unitId = paper.parts.reading?.units[0]?.id ?? "";
      } else if (qPart === "writing") {
        unitId = paper.parts.writing?.id ?? "part1-writing";
      } else if (qPart === "translation") {
        unitId = paper.parts.translation?.id ?? "part4-translation";
      }
    } else if (!paper.parts.reading && paper.parts.listening) {
      part = "listening";
      unitId = paper.parts.listening.units[0]?.id ?? "";
    }

    return { part, unitId, urlMode, focusQuestionId: qFocus };
  }, [paper, searchParams]);

  const [activePart, setActivePart] = useState<ActivePartKey>(
    initialSelection.part
  );
  const [activeUnitId, setActiveUnitId] = useState<string>(
    initialSelection.unitId
  );
  const [studyMode, setStudyMode] = useState<StudyMode>(() => {
    if (initialSelection.urlMode) {
      if (initialSelection.urlMode === "wrong") {
        const hasWrongs = initialUnresolvedWrongs.some(
          (w) => w.unitId === initialSelection.unitId
        );
        return hasWrongs ? "wrong" : "study";
      }
      return initialSelection.urlMode;
    }
    return "study";
  });
  const [focusedQuestionId, setFocusedQuestionId] = useState<string | null>(
    initialSelection.focusQuestionId
  );

  // Main draft state (strictly preserved across all mode switches)
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [eliminated, setEliminated] = useState<Record<string, string[]>>({});
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<string[]>([]);
  const [readingHighlights, setReadingHighlights] = useState<
    Record<string, string[]>
  >({});
  const [writingText, setWritingText] = useState("");
  const [translationText, setTranslationText] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);

  // Tracking & Wrong-mode state
  const [paperAttempts, setPaperAttempts] = useState<UnitAttemptRecord[]>(
    initialPaperAttempts
  );
  const [paperWrongs, setPaperWrongs] = useState<ReadingWrongRecord[]>(() =>
    initialPaperWrongs.map((w) => ({
      id: w.id,
      questionId: w.questionId,
      unitId: w.unitId,
      status: w.status,
      errorTags: Array.isArray(w.errorTags)
        ? w.errorTags
        : parseErrorTags(w.errorTags),
    }))
  );
  const paperWrongsRef = useRef<ReadingWrongRecord[]>(paperWrongs);
  paperWrongsRef.current = paperWrongs;
  const [unresolvedWrongs, setUnresolvedWrongs] = useState<
    UnresolvedWrongItem[]
  >(() =>
    initialUnresolvedWrongs.length > 0
      ? initialUnresolvedWrongs
      : initialPaperWrongs
          .filter((w) => w.status === "unresolved")
          .map((w) => ({ questionId: w.questionId, unitId: w.unitId }))
  );
  const [wrongModeAnswers, setWrongModeAnswers] = useState<
    Record<string, string>
  >({});
  const [submittedUnits, setSubmittedUnits] = useState<Record<string, boolean>>(
    {}
  );
  const [wrongSubmittedUnits, setWrongSubmittedUnits] = useState<
    Record<string, boolean>
  >({});
  const [wrongSessionIds, setWrongSessionIds] = useState<
    Record<string, string[]>
  >({});

  const [submittingScope, setSubmittingScope] = useState<
    "full" | "unit" | "wrong" | null
  >(null);
  const [scoreReport, setScoreReport] = useState<ScoreReport | null>(null);
  const [lastSubmitMeta, setLastSubmitMeta] = useState<{
    scope: "full" | "unit" | "wrong";
    unitLabel?: string;
    wrongCorrect?: number;
    wrongTotal?: number;
  } | null>(null);
  const [selectedWord, setSelectedWord] = useState<SelectedWordState | null>(
    null
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [draftVersion, setDraftVersion] = useState(0);

  // Real exam continuous listening session state & skipped parts tracking
  const [skippedParts, setSkippedParts] = useState<SkippablePaperPart[]>([]);
  const [examSkipDialog, setExamSkipDialog] =
    useState<ExamSkipDialogState | null>(null);
  const examSkipDismissedRef = useRef(false);
  const [examSessionActive, setExamSessionActive] = useState(false);
  const [examAudioFinished, setExamAudioFinished] = useState(false);
  const [examPlayingUnitId, setExamPlayingUnitId] = useState<string | null>(
    null
  );
  const [examManualBrowsing, setExamManualBrowsing] = useState(false);
  const examManualBrowsingRef = useRef(false);
  examManualBrowsingRef.current = examManualBrowsing;
  const examPlayingUnitIdRef = useRef<string | null>(null);
  examPlayingUnitIdRef.current = examPlayingUnitId;
  const activeUnitIdRef = useRef<string>(activeUnitId);
  activeUnitIdRef.current = activeUnitId;

  const hydratedRef = useRef(false);
  const listeningTimeMapRef = useRef<Record<string, number>>({});
  const lastListeningSaveAtRef = useRef(0);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  // Content-versioned & user-scoped draft key: isolates drafts per user and paper version.
  const legacyStorageKey = contentHash
    ? `cet4-draft:${paper.id}:${contentHash}`
    : `cet4-draft:${paper.id}`;
  const storageKey = userId
    ? contentHash
      ? `cet4-draft:${userId}:${paper.id}:${contentHash}`
      : `cet4-draft:${userId}:${paper.id}`
    : null;

  const latestDraftRef = useRef({
    answers,
    eliminated,
    flaggedQuestionIds,
    readingHighlights,
    writingText,
    translationText,
    elapsedSec,
  });
  latestDraftRef.current = {
    answers,
    eliminated,
    flaggedQuestionIds,
    readingHighlights,
    writingText,
    translationText,
    elapsedSec,
  };

  const saveDraftNow = useCallback(() => {
    if (!hydratedRef.current || !storageKey) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          ...latestDraftRef.current,
          listeningTimes: listeningTimeMapRef.current,
        })
      );
    } catch {
      // ignore quota error
    }
  }, [storageKey]);

  // Group unresolved wrong questionIds by unitId
  const unresolvedIdsByUnit = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const w of unresolvedWrongs) {
      const list = map.get(w.unitId) ?? [];
      if (!list.includes(w.questionId)) list.push(w.questionId);
      map.set(w.unitId, list);
    }
    return map;
  }, [unresolvedWrongs]);

  const currentUnitWrongIds = useMemo(
    () => unresolvedIdsByUnit.get(activeUnitId) ?? [],
    [unresolvedIdsByUnit, activeUnitId]
  );

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const readModeDecisionFromStorage = useCallback(
    (unitId: string, urlMode: StudyMode | null = null) => {
      let unitMode: StudyMode | null = null;
      let paperMode: StudyMode | null = null;
      let defaultMode: StudyMode | null = null;
      try {
        if (unitId) {
          const rawUnit = localStorage.getItem(
            getUnitModeStorageKey(paper.id, unitId)
          );
          if (isValidStudyMode(rawUnit)) unitMode = rawUnit;
        }
        const rawPaper = localStorage.getItem(
          getPaperModeStorageKey(paper.id)
        );
        if (isValidStudyMode(rawPaper)) paperMode = rawPaper;
        const rawDefault = localStorage.getItem(DEFAULT_MODE_STORAGE_KEY);
        if (isValidStudyMode(rawDefault)) defaultMode = rawDefault;
      } catch {
        // ignore storage errors
      }
      const preferred = resolvePreferredMode({
        urlMode,
        unitMode,
        paperMode,
        defaultMode,
      });
      return applyModeAvailability(preferred, {
        unresolvedWrongCount: unitId
          ? (unresolvedIdsByUnit.get(unitId)?.length ?? 0)
          : 0,
        examAudioAvailable: hasPlayableListeningAudio,
      });
    },
    [paper.id, unresolvedIdsByUnit, hasPlayableListeningAudio]
  );

  const buildExamSkipDialog = useCallback((): ExamSkipDialogState => {
    return {
      kind: "enter_exam",
      title: isReadingOnlyPaper
        ? "确认进入只测阅读模式"
        : "本卷暂无可用音频，确认跳过听力进入考试？",
      description: isReadingOnlyPaper
        ? "本卷无听力，只能测阅读（约 40 分钟）。进入考试模式将记录为跳过听力，成绩报告中的估分仅覆盖阅读部分。"
        : `${
            resolvedAudioStatus === "disabled"
              ? "音频服务当前已暂停"
              : "本卷暂无可用听力音频"
          }，进入考试模式将跳过听力部分（记录 skippedParts: ['listening']），成绩报告中的估分仅覆盖阅读部分。`,
      confirmLabel: "确认跳过听力并进入",
    };
  }, [isReadingOnlyPaper, resolvedAudioStatus]);

  const dismissExamSkipDialog = useCallback(() => {
    if (examSkipDialog?.kind === "enter_exam") {
      examSkipDismissedRef.current = true;
    }
    setExamSkipDialog(null);
  }, [examSkipDialog]);

  // Sync state on initial mount or genuine URL navigation (skip our own replaceState)
  const searchParamsKey = searchParams.toString();
  const handledSearchParamsKeyRef = useRef<string | null>(null);
  const lastSyncedSearchRef = useRef<string | null>(null);
  const readModeDecisionRef = useRef(readModeDecisionFromStorage);
  readModeDecisionRef.current = readModeDecisionFromStorage;

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      lastSyncedSearchRef.current !== null &&
      window.location.search === lastSyncedSearchRef.current
    ) {
      handledSearchParamsKeyRef.current = searchParamsKey;
      return;
    }
    if (handledSearchParamsKeyRef.current === searchParamsKey) {
      return;
    }
    handledSearchParamsKeyRef.current = searchParamsKey;

    setActivePart(initialSelection.part);
    setActiveUnitId(initialSelection.unitId);
    setFocusedQuestionId(initialSelection.focusQuestionId);

    const decision = readModeDecisionRef.current(
      initialSelection.unitId,
      initialSelection.urlMode
    );

    if (decision.examNeedsSkipConfirm) {
      setStudyMode("study");
      if (!examSkipDismissedRef.current) {
        setExamSkipDialog(buildExamSkipDialog());
      }
      return;
    }

    if (decision.wrongFallbackNotice) {
      showToast("本篇暂无未解决错题，已切到精学");
    }

    setStudyMode(decision.mode);
    if (decision.mode === "analysis" || decision.mode === "reading") {
      setSheetOpen(false);
    }
  }, [
    searchParamsKey,
    initialSelection,
    buildExamSkipDialog,
    showToast,
  ]);

  // Remember most recently visited paper + exact part/unit/question for quick resume
  useEffect(() => {
    writeLastPracticePosition({
      paperId: paper.id,
      part: activePart,
      unitId: activeUnitId || null,
      questionId: focusedQuestionId,
    });
  }, [paper.id, activePart, activeUnitId, focusedQuestionId]);

  // Close Answer Sheet drawer on Escape
  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  // Close Learning Mode dropdown on outside click or Escape
  useEffect(() => {
    if (!modeMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModeMenuOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        modeMenuRef.current &&
        !modeMenuRef.current.contains(e.target as Node)
      ) {
        setModeMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [modeMenuOpen]);

  // Prevent accidental page reload/close during active exam continuous playback
  useEffect(() => {
    if (!examSessionActive) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [examSessionActive]);

  // Hydrate answers & listeningTimes from localStorage draft OR latest saved SQLite attempt
  useEffect(() => {
    hydratedRef.current = false;
    if (storageKey) {
      try {
        let savedRaw = localStorage.getItem(storageKey);
        if (!savedRaw) {
          const legacyRaw = localStorage.getItem(legacyStorageKey);
          if (legacyRaw) {
            savedRaw = legacyRaw;
            try {
              localStorage.setItem(storageKey, legacyRaw);
              localStorage.removeItem(legacyStorageKey);
            } catch {
              // ignore storage errors
            }
          }
        }
        if (savedRaw) {
          const parsed = JSON.parse(savedRaw) as {
            answers?: Record<string, string>;
            eliminated?: Record<string, string[]>;
            flaggedQuestionIds?: string[];
            readingHighlights?: Record<string, string[]>;
            writingText?: string;
            translationText?: string;
            elapsedSec?: number;
            listeningTimes?: Record<string, number>;
          };
          if (parsed.answers) setAnswers(parsed.answers);
          if (parsed.eliminated) setEliminated(parsed.eliminated);
          if (Array.isArray(parsed.flaggedQuestionIds)) {
            setFlaggedQuestionIds(
              parsed.flaggedQuestionIds.filter(
                (id): id is string => typeof id === "string"
              )
            );
          }
          if (
            parsed.readingHighlights &&
            typeof parsed.readingHighlights === "object"
          ) {
            setReadingHighlights(parsed.readingHighlights);
          }
          if (typeof parsed.writingText === "string")
            setWritingText(parsed.writingText);
          if (typeof parsed.translationText === "string")
            setTranslationText(parsed.translationText);
          if (typeof parsed.elapsedSec === "number" && parsed.elapsedSec >= 0)
            setElapsedSec(parsed.elapsedSec);
          if (parsed.listeningTimes && typeof parsed.listeningTimes === "object") {
            listeningTimeMapRef.current = { ...parsed.listeningTimes };
            setDraftVersion((v) => v + 1);
          }
          hydratedRef.current = true;
          return;
        }
      } catch {
        // ignore malformed local draft
      }
    }

    if (latestAttempt) {
      try {
        const parsed = JSON.parse(latestAttempt.answersJson) as {
          objective?: Record<string, string>;
          subjective?: { writingText?: string; translationText?: string };
        };
        if (parsed.objective) setAnswers(parsed.objective);
        if (parsed.subjective?.writingText)
          setWritingText(parsed.subjective.writingText);
        if (parsed.subjective?.translationText)
          setTranslationText(parsed.subjective.translationText);
      } catch {
        // ignore
      }
      try {
        const parsedElim = JSON.parse(latestAttempt.eliminatedJson) as Record<
          string,
          string[]
        >;
        if (parsedElim) setEliminated(parsedElim);
      } catch {
        // ignore
      }
    }
    hydratedRef.current = true;
  }, [storageKey, legacyStorageKey, latestAttempt]);

  // Persist draft locally only AFTER hydration completes
  useEffect(() => {
    saveDraftNow();
  }, [
    saveDraftNow,
    answers,
    eliminated,
    flaggedQuestionIds,
    readingHighlights,
    writingText,
    translationText,
    elapsedSec,
  ]);

  // Flush draft (including latest listeningTimes) on pagehide
  useEffect(() => {
    const onPageHide = () => {
      saveDraftNow();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [saveDraftNow]);

  // Timer ticks only in active answering modes (study / exam / wrong)
  useEffect(() => {
    if (studyMode === "analysis" || studyMode === "reading") return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [studyMode]);

  // Keep URL query synchronized gently so refreshing preserves part & unit
  const syncUrlLocation = useCallback(
    (part: ActivePartKey, unitId: string) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      url.searchParams.set("part", part);
      if (unitId) {
        url.searchParams.set("unit", unitId);
      } else {
        url.searchParams.delete("unit");
      }
      url.searchParams.delete("q");
      url.searchParams.delete("mode");
      lastSyncedSearchRef.current = url.search;
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    },
    []
  );

  const resetExamContinuousSession = useCallback(() => {
    setExamSessionActive(false);
    setExamAudioFinished(false);
    setExamPlayingUnitId(null);
    setExamManualBrowsing(false);
  }, []);

  // Exam continuous playback callbacks
  const handleExamSessionStart = useCallback(() => {
    const firstUnitId =
      paper.parts.listening?.units[0]?.id ?? activeUnitIdRef.current;
    setExamSessionActive(true);
    setExamAudioFinished(false);
    setExamPlayingUnitId(firstUnitId);
    setExamManualBrowsing(false);
    if (firstUnitId && firstUnitId !== activeUnitIdRef.current) {
      setActivePart("listening");
      setActiveUnitId(firstUnitId);
      setFocusedQuestionId(null);
      syncUrlLocation("listening", firstUnitId);
    }
  }, [paper.parts.listening?.units, syncUrlLocation]);

  const handleExamTrackTimeUpdate = useCallback(
    (_timeSec: number, matchedUnitId: string | null) => {
      if (!matchedUnitId) return;
      if (examPlayingUnitIdRef.current !== matchedUnitId) {
        setExamPlayingUnitId(matchedUnitId);
      }
      if (
        !examManualBrowsingRef.current &&
        activeUnitIdRef.current !== matchedUnitId
      ) {
        setActivePart("listening");
        setActiveUnitId(matchedUnitId);
        setFocusedQuestionId(null);
        syncUrlLocation("listening", matchedUnitId);
      }
    },
    [syncUrlLocation]
  );

  const handleExamUnitEnded = useCallback(
    (currentUnitId: string): boolean => {
      const units = paper.parts.listening?.units ?? [];
      const idx = units.findIndex((u) => u.id === currentUnitId);
      if (idx >= 0 && idx + 1 < units.length) {
        const nextUnit = units[idx + 1];
        setExamPlayingUnitId(nextUnit.id);
        if (!examManualBrowsingRef.current) {
          setActivePart("listening");
          setActiveUnitId(nextUnit.id);
          setFocusedQuestionId(null);
          syncUrlLocation("listening", nextUnit.id);
        }
        return true;
      }
      return false;
    },
    [paper.parts.listening?.units, syncUrlLocation]
  );

  const handleExamResumeFollow = useCallback(() => {
    setExamManualBrowsing(false);
    const targetId = examPlayingUnitIdRef.current;
    if (targetId && targetId !== activeUnitIdRef.current) {
      setActivePart("listening");
      setActiveUnitId(targetId);
      setFocusedQuestionId(null);
      syncUrlLocation("listening", targetId);
    }
  }, [syncUrlLocation]);

  const handleSelectAnswer = useCallback((questionId: string, key: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: key }));
  }, []);

  const handleSelectWrongAnswer = useCallback(
    (questionId: string, key: string) => {
      setWrongModeAnswers((prev) => ({ ...prev, [questionId]: key }));
    },
    []
  );

  const handleToggleEliminate = useCallback(
    (questionId: string, key: string) => {
      setEliminated((prev) => {
        const current = prev[questionId] ?? [];
        const exists = current.includes(key);
        const next = exists
          ? current.filter((k) => k !== key)
          : [...current, key];
        return { ...prev, [questionId]: next };
      });
    },
    []
  );

  const handleToggleFlag = useCallback((questionId: string) => {
    setFlaggedQuestionIds((prev) =>
      prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId]
    );
  }, []);

  // Keyboard shortcut: F toggles the flag on the currently focused question.
  useEffect(() => {
    if (!focusedQuestionId) return;
    if (
      studyMode !== "study" &&
      studyMode !== "exam" &&
      studyMode !== "wrong"
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true']"
        )
      ) {
        return;
      }
      if (e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      handleToggleFlag(focusedQuestionId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusedQuestionId, handleToggleFlag, studyMode]);

  const handleToggleReadingHighlight = useCallback(
    (unitId: string, key: string) => {
      setReadingHighlights((prev) => {
        const current = prev[unitId] ?? [];
        const exists = current.includes(key);
        const nextList = exists
          ? current.filter((item) => item !== key)
          : [...current, key];
        if (nextList.length === 0) {
          const next = { ...prev };
          delete next[unitId];
          return next;
        }
        return { ...prev, [unitId]: nextList };
      });
    },
    []
  );

  const handleClearReadingHighlights = useCallback((unitId: string) => {
    setReadingHighlights((prev) => {
      if (!(unitId in prev)) return prev;
      const next = { ...prev };
      delete next[unitId];
      return next;
    });
  }, []);

  const handleToggleWrongErrorTag = useCallback(
    async (questionId: string, tag: string) => {
      const existing = paperWrongsRef.current.find(
        (w) => w.questionId === questionId
      );
      const prevTags = existing?.errorTags ?? [];
      const nextTags = prevTags.includes(tag)
        ? prevTags.filter((t) => t !== tag)
        : [...prevTags, tag];

      setPaperWrongs((prev) => {
        const idx = prev.findIndex((w) => w.questionId === questionId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...copy[idx], errorTags: nextTags };
          return copy;
        }
        return [
          ...prev,
          {
            questionId,
            unitId: activeUnitId,
            status: "unresolved",
            errorTags: nextTags,
          },
        ];
      });

      try {
        const payload =
          typeof existing?.id === "number"
            ? { id: existing.id, errorTags: nextTags }
            : { paperId: paper.id, questionId, errorTags: nextTags };
        const res = await fetch("/api/review/wrong", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error("Failed to update error tags");
        const json = (await res.json()) as {
          item?: {
            id?: number;
            questionId: string;
            unitId: string;
            status?: string;
            errorTags?: string;
          };
        };
        if (json.item) {
          const saved = json.item;
          setPaperWrongs((prev) => {
            const idx = prev.findIndex((w) => w.questionId === questionId);
            const updatedRec: ReadingWrongRecord = {
              id: saved.id,
              questionId: saved.questionId,
              unitId: saved.unitId,
              status: saved.status ?? "unresolved",
              errorTags: parseErrorTags(saved.errorTags),
            };
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = updatedRec;
              return copy;
            }
            return [...prev, updatedRec];
          });
        }
      } catch {
        setPaperWrongs((prev) => {
          if (!existing) {
            return prev.filter((w) => w.questionId !== questionId);
          }
          return prev.map((w) =>
            w.questionId === questionId ? { ...w, errorTags: prevTags } : w
          );
        });
      }
    },
    [activeUnitId, paper.id]
  );

  const handleWordClick = useCallback(
    (word: string, contextSentence: string, rect: DOMRect) => {
      setSelectedWord({
        word,
        contextSentence,
        x: rect.left + rect.width / 2,
        y: rect.bottom,
      });
    },
    []
  );

  const handleListeningTimePersist = useCallback(
    (unitId: string, sec: number) => {
      listeningTimeMapRef.current[unitId] = sec;
      const now = Date.now();
      if (now - lastListeningSaveAtRef.current >= 1500) {
        lastListeningSaveAtRef.current = now;
        saveDraftNow();
      }
    },
    [saveDraftNow]
  );

  // Clean up a previously submitted wrong-mode session when leaving that unit/mode
  const cleanupSubmittedWrongSession = useCallback(
    (unitId: string) => {
      if (!unitId || !wrongSubmittedUnits[unitId]) return;
      const sessionIds = wrongSessionIds[unitId] ?? [];
      setWrongSubmittedUnits((prev) => {
        const next = { ...prev };
        delete next[unitId];
        return next;
      });
      setWrongSessionIds((prev) => {
        const next = { ...prev };
        delete next[unitId];
        return next;
      });
      if (sessionIds.length > 0) {
        setWrongModeAnswers((prev) => {
          const next = { ...prev };
          for (const qId of sessionIds) delete next[qId];
          return next;
        });
      }
    },
    [wrongSubmittedUnits, wrongSessionIds]
  );

  const switchUnitOrPart = (nextPart: ActivePartKey, nextUnitId: string) => {
    // During active exam continuous playback:
    // - Leaving listening module requires confirmation and aborts the continuous audio session
    // - Switching between listening units enters manual pre-read browsing without stopping audio
    if (examSessionActive) {
      if (nextPart !== "listening") {
        if (
          !window.confirm(
            "全真模考听力正在连续播放中，离开听力模块将中断本次模考连播。确认离开吗？"
          )
        ) {
          return;
        }
        resetExamContinuousSession();
      } else {
        setActivePart("listening");
        setActiveUnitId(nextUnitId);
        setSelectedWord(null);
        setFocusedQuestionId(null);
        setModeMenuOpen(false);
        setExamManualBrowsing(nextUnitId !== examPlayingUnitIdRef.current);
        syncUrlLocation("listening", nextUnitId);
        return;
      }
    }

    if (nextUnitId !== activeUnitId) {
      cleanupSubmittedWrongSession(activeUnitId);
    }
    saveDraftNow();
    setActivePart(nextPart);
    setActiveUnitId(nextUnitId);
    setSelectedWord(null);
    setFocusedQuestionId(null);
    setModeMenuOpen(false);
    const decision = readModeDecisionFromStorage(nextUnitId);
    if (decision.examNeedsSkipConfirm && studyMode !== "exam") {
      setStudyMode("study");
      if (!examSkipDismissedRef.current) {
        setExamSkipDialog(buildExamSkipDialog());
      }
    } else {
      setStudyMode(decision.mode);
    }
    if (decision.mode === "analysis" || decision.mode === "reading") {
      setSheetOpen(false);
    }
    syncUrlLocation(nextPart, nextUnitId);
  };

  const switchPart = (part: ActivePartKey) => {
    let nextUnitId = "";
    if (part === "reading") {
      nextUnitId = paper.parts.reading?.units[0]?.id ?? "";
    } else if (part === "listening") {
      nextUnitId = paper.parts.listening?.units[0]?.id ?? "";
    } else if (part === "writing") {
      nextUnitId = paper.parts.writing?.id ?? "part1-writing";
    } else if (part === "translation") {
      nextUnitId = paper.parts.translation?.id ?? "part4-translation";
    }
    switchUnitOrPart(part, nextUnitId);
  };

  const applyModeChange = useCallback(
    (nextMode: StudyMode, overrideSkippedParts?: SkippablePaperPart[]) => {
      if (studyMode === "wrong") {
        cleanupSubmittedWrongSession(activeUnitId);
      }
      if (overrideSkippedParts !== undefined) {
        setSkippedParts(overrideSkippedParts);
      } else if (nextMode !== "exam") {
        setSkippedParts([]);
      }
      setStudyMode(nextMode);
      setSelectedWord(null);
      if (
        nextMode === "analysis" ||
        nextMode === "reading" ||
        nextMode === "wrong"
      ) {
        setSheetOpen(false);
      }
      if (activeUnitId) {
        try {
          localStorage.setItem(
            getUnitModeStorageKey(paper.id, activeUnitId),
            nextMode
          );
          localStorage.setItem(getPaperModeStorageKey(paper.id), nextMode);
          localStorage.setItem(DEFAULT_MODE_STORAGE_KEY, nextMode);
        } catch {
          // ignore storage errors
        }
      }
      syncUrlLocation(activePart, activeUnitId);
    },
    [
      studyMode,
      cleanupSubmittedWrongSession,
      activeUnitId,
      paper.id,
      syncUrlLocation,
      activePart,
    ]
  );

  const handleModeChange = (nextMode: StudyMode) => {
    if (nextMode === "wrong" && currentUnitWrongIds.length === 0) {
      return;
    }
    setModeMenuOpen(false);
    if (nextMode === studyMode) return;
    if (nextMode === "exam") {
      examSkipDismissedRef.current = false;
    }

    if (examSessionActive && nextMode !== "exam") {
      if (
        !window.confirm(
          "全真模考听力正在连续播放中，切换学习模式将中断本次模考连播。确认切换吗？"
        )
      ) {
        return;
      }
      resetExamContinuousSession();
    } else if (nextMode !== "exam") {
      resetExamContinuousSession();
    }

    if (
      nextMode === "exam" &&
      (isReadingOnlyPaper || !hasPlayableListeningAudio)
    ) {
      setExamSkipDialog(buildExamSkipDialog());
      return;
    }

    applyModeChange(nextMode, nextMode === "exam" ? [] : undefined);
  };

  const handleReadListeningTranscript = useCallback(() => {
    const firstListeningUnitId =
      paper.parts.listening?.units[0]?.id ?? activeUnitId;
    if (!firstListeningUnitId) return;

    if (examSessionActive) {
      resetExamContinuousSession();
    }
    setModeMenuOpen(false);
    setSelectedWord(null);
    setFocusedQuestionId(null);
    setActivePart("listening");
    setActiveUnitId(firstListeningUnitId);
    if (studyMode === "exam" || studyMode === "wrong") {
      setStudyMode("study");
      setSkippedParts([]);
      try {
        localStorage.setItem(
          getUnitModeStorageKey(paper.id, firstListeningUnitId),
          "study"
        );
      } catch {
        // ignore storage errors
      }
    }
    syncUrlLocation("listening", firstListeningUnitId);
  }, [
    paper.parts.listening?.units,
    paper.id,
    activeUnitId,
    examSessionActive,
    resetExamContinuousSession,
    studyMode,
    syncUrlLocation,
  ]);

  const handleSkipListeningExam = useCallback(() => {
    setExamSkipDialog({
      kind: "skip_listening",
      title: "确认跳过听力部分？",
      description:
        "跳过后本次模考将记录为仅测阅读（skippedParts: ['listening']），成绩报告中的估分仅覆盖阅读部分，并跳转至阅读模块。",
      confirmLabel: "确认跳过听力",
    });
  }, []);

  const jumpToQuestion = (q: FlatNavQuestion) => {
    if (examSessionActive) {
      if (q.part !== "listening") {
        if (
          !window.confirm(
            "全真模考听力正在连续播放中，跳转到非听力题目将中断本次模考连播。确认跳转吗？"
          )
        ) {
          return;
        }
        resetExamContinuousSession();
      } else {
        setActivePart("listening");
        setActiveUnitId(q.unitId);
        setFocusedQuestionId(q.id);
        setSelectedWord(null);
        setSheetOpen(false);
        setExamManualBrowsing(q.unitId !== examPlayingUnitIdRef.current);
        syncUrlLocation("listening", q.unitId);
        return;
      }
    }

    if (q.unitId !== activeUnitId) {
      cleanupSubmittedWrongSession(activeUnitId);
      saveDraftNow();
      const decision = readModeDecisionFromStorage(q.unitId);
      if (decision.examNeedsSkipConfirm && studyMode !== "exam") {
        setStudyMode("study");
        if (!examSkipDismissedRef.current) {
          setExamSkipDialog(buildExamSkipDialog());
        }
      } else {
        setStudyMode(decision.mode);
      }
      if (decision.mode === "analysis" || decision.mode === "reading") {
        setSheetOpen(false);
      }
    }
    setActivePart(q.part);
    setActiveUnitId(q.unitId);
    setFocusedQuestionId(q.id);
    setSelectedWord(null);
    setSheetOpen(false);
    setOnlyFlagged(false);
    syncUrlLocation(q.part, q.unitId);
  };

  const activeReadingUnit =
    activePart === "reading"
      ? paper.parts.reading?.units.find((u) => u.id === activeUnitId) ??
        paper.parts.reading?.units[0]
      : null;

  const activeListeningUnit =
    activePart === "listening"
      ? paper.parts.listening?.units.find((u) => u.id === activeUnitId) ??
        paper.parts.listening?.units[0]
      : null;

  const activeObjectiveUnit = activeReadingUnit ?? activeListeningUnit ?? null;
  const currentUnitQuestions = useMemo(() => {
    if (!activeObjectiveUnit) return [];
    return allObjectiveQuestions.filter(
      (q) => q.unitId === activeObjectiveUnit.id
    );
  }, [allObjectiveQuestions, activeObjectiveUnit]);

  const activeWrongIdsForDisplay = useMemo(() => {
    if (
      wrongSubmittedUnits[activeUnitId] &&
      (wrongSessionIds[activeUnitId]?.length ?? 0) > 0
    ) {
      return wrongSessionIds[activeUnitId];
    }
    return currentUnitWrongIds;
  }, [wrongSubmittedUnits, wrongSessionIds, activeUnitId, currentUnitWrongIds]);

  const wrongQuestionsForUnit = useMemo<ObjectiveQuestion[]>(() => {
    if (!activeObjectiveUnit) return [];
    const wrongSet = new Set(activeWrongIdsForDisplay);
    return activeObjectiveUnit.questions.filter((q) => wrongSet.has(q.id));
  }, [activeObjectiveUnit, activeWrongIdsForDisplay]);

  const wrongAnsweredCount = useMemo(
    () =>
      wrongQuestionsForUnit.filter((q) =>
        Boolean(wrongModeAnswers[q.id]?.trim())
      ).length,
    [wrongQuestionsForUnit, wrongModeAnswers]
  );

  const answeredCount = allObjectiveQuestions.filter((q) =>
    Boolean(answers[q.id])
  ).length;
  const flaggedSet = useMemo(
    () => new Set(flaggedQuestionIds),
    [flaggedQuestionIds]
  );
  const flaggedCount = allObjectiveQuestions.filter((q) =>
    flaggedSet.has(q.id)
  ).length;
  const currentUnitAnsweredCount = currentUnitQuestions.filter((q) =>
    Boolean(answers[q.id])
  ).length;

  const hasMultipleObjectiveUnits =
    (paper.parts.reading?.units.length ?? 0) +
      (paper.parts.listening?.units.length ?? 0) >
    1;

  const refreshPaperTracking = useCallback(async () => {
    const encodedId = encodeURIComponent(paper.id);
    const [attemptsRes, wrongRes] = await Promise.all([
      fetch(`/api/attempts?paperId=${encodedId}`, { cache: "no-store" }),
      fetch(`/api/review/wrong?paperId=${encodedId}`, {
        cache: "no-store",
      }),
    ]);
    if (attemptsRes.ok) {
      const data = (await attemptsRes.json()) as {
        attempts?: UnitAttemptRecord[];
      };
      if (Array.isArray(data.attempts)) {
        setPaperAttempts(data.attempts);
      }
    }
    if (wrongRes.ok) {
      const data = (await wrongRes.json()) as {
        items?: Array<{
          id?: number;
          questionId: string;
          unitId: string;
          status?: string;
          errorTags?: string;
        }>;
      };
      if (Array.isArray(data.items)) {
        const mappedWrongs: ReadingWrongRecord[] = data.items.map((item) => ({
          id: item.id,
          questionId: item.questionId,
          unitId: item.unitId,
          status: item.status ?? "unresolved",
          errorTags: parseErrorTags(item.errorTags),
        }));
        setPaperWrongs(mappedWrongs);
        setUnresolvedWrongs(
          mappedWrongs
            .filter((item) => item.status === "unresolved")
            .map((item) => ({
              questionId: item.questionId,
              unitId: item.unitId,
            }))
        );
      }
    }
  }, [paper.id]);

  const handleSubmit = async (
    targetScope: "full" | "unit",
    options?: {
      skipConfirm?: boolean;
      overrideSkippedParts?: SkippablePaperPart[];
    }
  ) => {
    const isUnitSubmit = targetScope === "unit" && activeObjectiveUnit !== null;

    if (!options?.skipConfirm) {
      if (isUnitSubmit && activeObjectiveUnit) {
        const unitTotal = currentUnitQuestions.length;
        const unitUnanswered = unitTotal - currentUnitAnsweredCount;
        if (currentUnitAnsweredCount === 0) {
          if (
            !window.confirm(
              `本篇（${activeObjectiveUnit.sectionLabel}）尚未勾选任何选项，确认直接提交查看答案与解析吗？`
            )
          ) {
            return;
          }
        } else if (unitUnanswered > 0) {
          if (
            !window.confirm(
              `本篇已完成 ${currentUnitAnsweredCount}/${unitTotal} 题，还有 ${unitUnanswered} 题未作答。确认现在提交本篇判分吗？（未作答题目不会计入错题本）`
            )
          ) {
            return;
          }
        }
      } else {
        const listeningQuestions =
          paper.parts.listening?.units.flatMap((u) => u.questions) ?? [];
        const answeredListening = listeningQuestions.filter((q) =>
          Boolean(answers[q.id])
        ).length;
        const effectiveSkippedForCheck =
          options?.overrideSkippedParts ?? skippedParts;

        if (
          studyMode === "exam" &&
          hasListeningUnits &&
          answeredListening === 0 &&
          !effectiveSkippedForCheck.includes("listening")
        ) {
          setExamSkipDialog({
            kind: "submit_without_listening",
            title: "听力部分未作答，确认跳过听力交卷？",
            description:
              "你在考试模式下尚未作答任何听力题。确认将记录 skippedParts: ['listening'] 并按仅阅读部分估分。",
            confirmLabel: "确认跳过听力并交卷",
          });
          return;
        }

        const total = allObjectiveQuestions.length;
        const unanswered = total - answeredCount;
        const activeExamPrefix = examSessionActive
          ? "【全真模考听力仍在播放中】"
          : "";
        if (answeredCount === 0) {
          if (
            !window.confirm(
              `${activeExamPrefix}当前尚未勾选任何客观题选项，确认直接整卷交卷判分吗？`
            )
          ) {
            return;
          }
        } else if (unanswered > 0) {
          if (
            !window.confirm(
              `${activeExamPrefix}当前已完成 ${answeredCount}/${total} 道客观题，还有 ${unanswered} 题未作答。确认现在整卷交卷判分吗？（未作答题目不会计入错题本）`
            )
          ) {
            return;
          }
        } else if (examSessionActive) {
          if (
            !window.confirm(
              "全真模考听力仍在播放中，确认提前交卷并解锁复盘吗？"
            )
          ) {
            return;
          }
        }
      }
    }

    const submitSkippedParts: SkippablePaperPart[] = isUnitSubmit
      ? []
      : Array.from(
          new Set(
            options?.overrideSkippedParts ??
              (skippedParts.length > 0
                ? skippedParts
                : isReadingOnlyPaper && studyMode === "exam"
                  ? ["listening"]
                  : [])
          )
        );

    setSubmittingScope(isUnitSubmit ? "unit" : "full");
    try {
      const scopeValue =
        isUnitSubmit && activeObjectiveUnit ? activeObjectiveUnit.id : "full";
      const res = await fetch("/api/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: paper.id,
          scope: scopeValue,
          mode: studyMode === "exam" ? "exam" : "practice",
          answers,
          eliminated,
          subjective: { writingText, translationText },
          skippedParts: submitSkippedParts,
          durationSec: elapsedSec,
        }),
      });
      if (!res.ok) throw new Error("提交失败");
      const json = (await res.json()) as { report: ScoreReport };
      setScoreReport(json.report);
      setLastSubmitMeta({
        scope: isUnitSubmit ? "unit" : "full",
        unitLabel: isUnitSubmit ? activeObjectiveUnit?.sectionLabel : undefined,
      });

      if (isUnitSubmit && activeObjectiveUnit) {
        setSubmittedUnits((prev) => ({
          ...prev,
          [activeObjectiveUnit.id]: true,
        }));
      } else {
        setSubmittedUnits((prev) => {
          const next = { ...prev };
          for (const id of allUnitIds) next[id] = true;
          return next;
        });
        resetExamContinuousSession();
      }

      setSheetOpen(false);
      await refreshPaperTracking().catch(() => {});
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      alert("提交判分失败，请检查本地服务状态。");
    } finally {
      setSubmittingScope(null);
    }
  };

  const handleExamAllAudioFinished = useCallback(() => {
    setExamSessionActive(false);
    setExamAudioFinished(true);
    setExamManualBrowsing(false);
    const total = allObjectiveQuestions.length;
    const answered = allObjectiveQuestions.filter((q) =>
      Boolean(answers[q.id])
    ).length;
    const shouldSubmitNow = window.confirm(
      `整卷听力已播放完毕！当前已完成 ${answered}/${total} 道客观题。\n\n点击「确定」立即整卷交卷并进入复盘解析；点击「取消」留在当前页面手动核对后再交卷。`
    );
    if (shouldSubmitNow) {
      void handleSubmit("full", { skipConfirm: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allObjectiveQuestions, answers]);

  const handleExamForceSubmit = useCallback(() => {
    if (
      !window.confirm(
        "确定放弃继续听音并立即强制交卷吗？交卷后将立即判分并解锁完整原文与解析。"
      )
    ) {
      return;
    }
    void handleSubmit("full", { skipConfirm: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, eliminated, writingText, translationText, elapsedSec]);

  const handleWrongSubmit = async () => {
    if (!activeObjectiveUnit || wrongQuestionsForUnit.length === 0) return;

    const scopedWrongAnswers: Record<string, string> = {};
    for (const q of wrongQuestionsForUnit) {
      const val = wrongModeAnswers[q.id]?.trim();
      if (val) scopedWrongAnswers[q.id] = val;
    }

    const answeredInWrong = Object.keys(scopedWrongAnswers).length;
    if (answeredInWrong === 0) {
      alert("请至少作答 1 道错题后再提交重考。");
      return;
    }
    if (answeredInWrong < wrongQuestionsForUnit.length) {
      const ok = window.confirm(
        `本篇待攻克错题共 ${wrongQuestionsForUnit.length} 题，已作答 ${answeredInWrong} 题。确认现在提交判分吗？（未作答题目将保持待攻克状态）`
      );
      if (!ok) return;
    }

    const snapshotIds = wrongQuestionsForUnit.map((q) => q.id);
    setSubmittingScope("wrong");
    try {
      const res = await fetch("/api/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: paper.id,
          scope: activeUnitId,
          mode: "exam",
          answers: scopedWrongAnswers,
          eliminated,
          durationSec: elapsedSec,
        }),
      });
      if (!res.ok) throw new Error("提交失败");
      const json = (await res.json()) as { report: ScoreReport };

      const retestCorrect = wrongQuestionsForUnit.filter(
        (q) =>
          scopedWrongAnswers[q.id]?.trim().toUpperCase() ===
          q.answer.trim().toUpperCase()
      ).length;

      setWrongSessionIds((prev) => ({
        ...prev,
        [activeUnitId]: snapshotIds,
      }));
      setWrongSubmittedUnits((prev) => ({
        ...prev,
        [activeUnitId]: true,
      }));
      setScoreReport(json.report);
      setLastSubmitMeta({
        scope: "wrong",
        unitLabel: activeObjectiveUnit.sectionLabel,
        wrongCorrect: retestCorrect,
        wrongTotal: wrongQuestionsForUnit.length,
      });

      await refreshPaperTracking().catch(() => {});
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      alert("错题重考提交失败，请检查本地服务状态。");
    } finally {
      setSubmittingScope(null);
    }
  };

  const handleRetryRemainingWrongs = () => {
    cleanupSubmittedWrongSession(activeUnitId);
    setScoreReport(null);
    setLastSubmitMeta(null);
  };

  const handleReset = () => {
    if (
      !window.confirm(
        "确定清空当前作答记录（含作文与翻译草稿）重新做一遍吗？（历史成绩和错题本仍会保留）"
      )
    ) {
      return;
    }
    setAnswers({});
    setEliminated({});
    setFlaggedQuestionIds([]);
    setReadingHighlights({});
    setWritingText("");
    setTranslationText("");
    setWrongModeAnswers({});
    setSubmittedUnits({});
    setWrongSubmittedUnits({});
    setWrongSessionIds({});
    setScoreReport(null);
    setLastSubmitMeta(null);
    setElapsedSec(0);
    setSkippedParts([]);
    setExamSkipDialog(null);
    listeningTimeMapRef.current = {};
    resetExamContinuousSession();
    setStudyMode("study");
    setSheetOpen(false);
    setOnlyFlagged(false);
    setModeMenuOpen(false);
    if (storageKey) {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore storage errors
      }
    }
    if (activeUnitId) {
      try {
        localStorage.setItem(
          getUnitModeStorageKey(paper.id, activeUnitId),
          "study"
        );
      } catch {
        // ignore
      }
    }
    syncUrlLocation(activePart, activeUnitId);
  };

  const activeUnitSubmitted =
    studyMode === "wrong"
      ? Boolean(wrongSubmittedUnits[activeUnitId])
      : Boolean(submittedUnits[activeUnitId]);
  const currentModeMeta =
    STUDY_MODE_LIST.find((m) => m.id === studyMode) ?? STUDY_MODE_LIST[0];
  const hideBottomBar = studyMode === "analysis" || studyMode === "reading";
  const submitting = submittingScope !== null;

  const handleConfirmExamSkipDialog = () => {
    const dialog = examSkipDialog;
    if (!dialog) return;
    setExamSkipDialog(null);

    if (dialog.kind === "enter_exam") {
      applyModeChange("exam", ["listening"]);
      if (
        activePart === "listening" &&
        !hasPlayableListeningAudio &&
        paper.parts.reading
      ) {
        const firstReadingUnitId = paper.parts.reading.units[0]?.id ?? "";
        setActivePart("reading");
        setActiveUnitId(firstReadingUnitId);
        syncUrlLocation("reading", firstReadingUnitId);
      }
      return;
    }

    if (dialog.kind === "skip_listening") {
      resetExamContinuousSession();
      setSkippedParts(["listening"]);
      if (paper.parts.reading) {
        const firstReadingUnitId = paper.parts.reading.units[0]?.id ?? "";
        setActivePart("reading");
        setActiveUnitId(firstReadingUnitId);
        setFocusedQuestionId(null);
        syncUrlLocation("reading", firstReadingUnitId);
      }
      return;
    }

    if (dialog.kind === "submit_without_listening") {
      const nextSkipped: SkippablePaperPart[] = ["listening"];
      setSkippedParts(nextSkipped);
      void handleSubmit("full", {
        skipConfirm: true,
        overrideSkippedParts: nextSkipped,
      });
    }
  };

  return (
    <div
      className={`mx-auto max-w-7xl px-4 pt-4 sm:px-6 ${
        hideBottomBar ? "pb-12" : "pb-28"
      }`}
      onClick={() => {
        if (selectedWord) setSelectedWord(null);
        if (sheetOpen) setSheetOpen(false);
      }}
    >
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 top-20 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-950 shadow-lg"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>{toastMessage}</span>
        </div>
      )}
      {/* Workspace Header Toolbar */}
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <Link
            href="/"
            className="mb-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:text-[var(--accent)]"
          >
            <ArrowLeft className="h-3 w-3" />
            <span>返回卷库</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold text-[var(--ink)] sm:text-lg">
              {paper.title}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--paper-subtle)] px-2 py-0.5 font-mono text-xs text-[var(--ink-muted)]">
              <Clock className="h-3 w-3" />
              {formatTimer(elapsedSec)}
            </span>
          </div>

          {/* Part Tabs */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {paper.parts.reading && (
              <button
                type="button"
                onClick={() => switchPart("reading")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "reading"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>阅读 ({paper.parts.reading.units.length}篇)</span>
              </button>
            )}
            {paper.parts.listening && (
              <button
                type="button"
                onClick={() => switchPart("listening")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "listening"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>听力 ({paper.parts.listening.units.length}段)</span>
              </button>
            )}
            {paper.parts.writing && (
              <button
                type="button"
                onClick={() => switchPart("writing")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "writing"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <PenTool className="h-3.5 w-3.5" />
                <span>写作</span>
              </button>
            )}
            {paper.parts.translation && (
              <button
                type="button"
                onClick={() => switchPart("translation")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "translation"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                <span>翻译</span>
              </button>
            )}
          </div>
        </div>

        {/* Learning Mode Dropdown Selector + Reset */}
        <div className="flex flex-wrap items-center gap-2">
          <div ref={modeMenuRef} className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setModeMenuOpen((v) => !v);
              }}
              aria-haspopup="listbox"
              aria-expanded={modeMenuOpen}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition ${
                studyMode === "wrong"
                  ? "border-rose-300 bg-rose-50 text-rose-700"
                  : studyMode === "exam"
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]"
              }`}
            >
              <span className="text-[var(--ink-muted)] font-medium">
                学习模式
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                  studyMode === "wrong"
                    ? "bg-rose-600 text-white"
                    : "bg-[var(--accent)] text-white"
                }`}
              >
                {currentModeMeta.label}
              </span>
              {currentUnitWrongIds.length > 0 && studyMode !== "wrong" && (
                <span
                  className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700"
                  title={`本篇待攻克 ${currentUnitWrongIds.length} 题`}
                >
                  错{currentUnitWrongIds.length}
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform ${
                  modeMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {modeMenuOpen && (
              <div
                role="listbox"
                aria-label="选择学习模式"
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1.5 shadow-xl ring-1 ring-black/5"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                  模式已记忆 · 新卷默认沿用最近一次选择
                </div>
                <div className="space-y-1">
                  {STUDY_MODE_LIST.map((item) => {
                    const isSelected = studyMode === item.id;
                    const isWrongItem = item.id === "wrong";
                    const wrongCount = currentUnitWrongIds.length;
                    const isDisabled = isWrongItem && wrongCount === 0;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={isDisabled}
                        onClick={() => handleModeChange(item.id)}
                        className={`flex w-full items-start justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                          isDisabled
                            ? "cursor-not-allowed opacity-50"
                            : isSelected
                              ? "bg-[var(--accent-soft)] text-[var(--ink)]"
                              : "hover:bg-[var(--paper-subtle)] text-[var(--ink)]"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-bold ${
                                isSelected
                                  ? "text-[var(--accent)]"
                                  : isWrongItem && wrongCount > 0
                                    ? "text-rose-700"
                                    : "text-[var(--ink)]"
                              }`}
                            >
                              {item.label}
                            </span>
                            <span className="rounded bg-[var(--paper-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                              {item.shortLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                            {item.description}
                          </p>
                          {isWrongItem && (
                            <p
                              className={`mt-1 inline-flex items-center gap-1 text-[11px] font-semibold ${
                                wrongCount > 0
                                  ? "text-rose-600"
                                  : "text-[var(--ink-muted)]"
                              }`}
                            >
                              <AlertCircle className="h-3 w-3 shrink-0" />
                              <span>
                                {wrongCount > 0
                                  ? `本篇待攻克 ${wrongCount} 题`
                                  : "本篇暂无待攻克错题"}
                              </span>
                            </p>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            title="清空本次草稿重做"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重做</span>
          </button>
        </div>
      </div>

      {/* Audio / Paper Availability Header Banner */}
      {isReadingOnlyPaper ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-sky-950">
          <span>本卷无听力，只能测阅读（约 40 分钟）</span>
        </div>
      ) : resolvedAudioStatus === "disabled" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
          <span>音频服务暂停，可看原文练习</span>
          {hasListeningUnits && (
            <button
              type="button"
              onClick={handleReadListeningTranscript}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100"
            >
              查看听力原文
            </button>
          )}
        </div>
      ) : resolvedAudioStatus === "missing" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
          <span>本卷暂无音频，可做阅读/写作/翻译</span>
          {hasListeningUnits && (
            <button
              type="button"
              onClick={handleReadListeningTranscript}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100"
            >
              查看听力原文
            </button>
          )}
        </div>
      ) : null}

      {/* Score Banner after submission */}
      {scoreReport && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-[var(--correct-soft)] px-5 py-4">
          <div className="flex items-center gap-3">
            <Award className="h-7 w-7 shrink-0 text-[var(--correct)]" />
            <div>
              <div className="text-sm font-bold text-[var(--correct)]">
                {lastSubmitMeta?.scope === "wrong"
                  ? `错题重考完成（${lastSubmitMeta.unitLabel ?? "本篇错题"}）· 本次攻克 ${lastSubmitMeta.wrongCorrect ?? 0} / ${lastSubmitMeta.wrongTotal ?? 0} 题`
                  : lastSubmitMeta?.scope === "unit"
                    ? `本篇判分完成（${lastSubmitMeta.unitLabel ?? "单篇练习"}）· 正确 ${scoreReport.objectiveCorrect} / ${scoreReport.objectiveTotal} 题（正确率 ${scoreReport.accuracyPercent}%）`
                    : `整卷判分完成 · 客观题正确 ${scoreReport.objectiveCorrect} / ${scoreReport.objectiveTotal} 题（正确率 ${scoreReport.accuracyPercent}%）`}
              </div>
              <div className="mt-0.5 text-xs text-emerald-900/80">
                {lastSubmitMeta?.scope === "wrong" ? (
                  <>
                    做对的错题已在错题本自动标为「已攻克」，且「本篇记录」已同步更新；仍保留你的主草稿不变。
                  </>
                ) : lastSubmitMeta?.scope === "unit" ? (
                  <>
                    本次为单篇精练判分，仅将已作答的错题同步至错题本（未作答题目不污染错题本），本篇已显示标准答案与解析。
                  </>
                ) : (
                  <>
                    折合四级 710 分制估分约{" "}
                    <strong>{scoreReport.projectedTotal710}</strong> 分
                    {scoreReport.listeningScore248 !== null
                      ? `（听力 ${scoreReport.listeningScore248}/248.5`
                      : ""}
                    {scoreReport.readingScore248 !== null
                      ? `${scoreReport.listeningScore248 !== null ? " · " : "（"}阅读 ${scoreReport.readingScore248}/248.5）`
                      : scoreReport.listeningScore248 !== null
                        ? "）"
                        : ""}
                    · 已作答的错题已自动同步至错题本。
                    {scoreReport.isReadingOnlyEstimate && (
                      <span className="mt-1 block font-medium text-amber-900">
                        {scoreReport.skippedParts.includes("listening")
                          ? "说明：本次已跳过听力，以上估分仅覆盖阅读部分。"
                          : "说明：本卷无听力部分，以上估分仅覆盖阅读部分。"}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <Link
            href="/review"
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--correct)] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-95"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>去错题与生词本复盘</span>
          </Link>
        </div>
      )}

      {/* Sub-unit selector pills for Reading / Listening */}
      {activePart === "reading" && paper.parts.reading && (
        <div className="mb-4 flex flex-wrap gap-2">
          {paper.parts.reading.units.map((u) => {
            const uAnswered = u.questions.filter((q) =>
              Boolean(answers[q.id])
            ).length;
            const uWrongCount = unresolvedIdsByUnit.get(u.id)?.length ?? 0;
            const active = activeReadingUnit?.id === u.id;
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => switchUnitOrPart("reading", u.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <span>
                  {u.sectionLabel} ({uAnswered}/{u.questions.length})
                </span>
                {uWrongCount > 0 && (
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                    错{uWrongCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {activePart === "listening" && paper.parts.listening && (
        <div className="mb-4 flex flex-wrap gap-2">
          {paper.parts.listening.units.map((u) => {
            const uAnswered = u.questions.filter((q) =>
              Boolean(answers[q.id])
            ).length;
            const uWrongCount = unresolvedIdsByUnit.get(u.id)?.length ?? 0;
            const active = activeListeningUnit?.id === u.id;
            const isCurrentlyPlayingUnit =
              examSessionActive && examPlayingUnitId === u.id;
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => switchUnitOrPart("listening", u.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  isCurrentlyPlayingUnit
                    ? active
                      ? "border-amber-500 bg-amber-100 text-amber-950 font-semibold ring-2 ring-amber-400/50"
                      : "border-amber-400 bg-amber-50 text-amber-900 font-semibold"
                    : active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {isCurrentlyPlayingUnit && (
                  <Radio
                    className="h-3 w-3 shrink-0 animate-pulse text-rose-600"
                    aria-label="当前正在播放本篇"
                  />
                )}
                <span>
                  {u.sectionLabel} ({uAnswered}/{u.questions.length})
                </span>
                {uWrongCount > 0 && (
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                    错{uWrongCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content View */}
      {activePart === "reading" && activeReadingUnit && (
        <TokenReader
          paperId={paper.id}
          contentHash={contentHash}
          userId={userId}
          unit={activeReadingUnit}
          studyMode={studyMode}
          unitSubmitted={activeUnitSubmitted}
          visibleQuestions={
            studyMode === "wrong" ? wrongQuestionsForUnit : undefined
          }
          answers={studyMode === "wrong" ? wrongModeAnswers : answers}
          eliminated={eliminated}
          flaggedQuestionIds={flaggedQuestionIds}
          focusedQuestionId={focusedQuestionId}
          paperAttempts={paperAttempts}
          unitWrongs={paperWrongs.filter(
            (w) => w.unitId === activeReadingUnit.id
          )}
          readingHighlights={readingHighlights}
          onSelectAnswer={
            studyMode === "wrong"
              ? handleSelectWrongAnswer
              : handleSelectAnswer
          }
          onToggleEliminate={handleToggleEliminate}
          onToggleFlag={handleToggleFlag}
          onWordClick={handleWordClick}
          onFocusQuestion={setFocusedQuestionId}
          onToggleReadingHighlight={handleToggleReadingHighlight}
          onClearReadingHighlights={handleClearReadingHighlights}
          onToggleWrongErrorTag={handleToggleWrongErrorTag}
        />
      )}

      {activePart === "listening" && activeListeningUnit && (
        <ListeningPlayer
          key={draftVersion}
          paperId={paper.id}
          contentHash={contentHash}
          userId={userId}
          defaultAudioFile={paper.parts.listening?.audioFile}
          audioStatus={resolvedAudioStatus}
          audioUrl={audio?.audioUrl ?? null}
          manifestDurationSec={audio?.durationSec ?? null}
          allListeningUnits={paper.parts.listening?.units}
          unit={activeListeningUnit}
          studyMode={studyMode}
          unitSubmitted={activeUnitSubmitted}
          visibleQuestions={
            studyMode === "wrong" ? wrongQuestionsForUnit : undefined
          }
          paperAttempts={paperAttempts}
          answers={studyMode === "wrong" ? wrongModeAnswers : answers}
          eliminated={eliminated}
          flaggedQuestionIds={flaggedQuestionIds}
          focusedQuestionId={focusedQuestionId}
          savedTimeSec={listeningTimeMapRef.current[activeListeningUnit.id]}
          examSessionActive={examSessionActive}
          examAudioFinished={examAudioFinished}
          examManualBrowsing={examManualBrowsing}
          onExamSessionStart={handleExamSessionStart}
          onExamTrackTimeUpdate={handleExamTrackTimeUpdate}
          onExamUnitEnded={handleExamUnitEnded}
          onExamAllAudioFinished={handleExamAllAudioFinished}
          onExamResumeFollow={handleExamResumeFollow}
          onExamForceSubmit={handleExamForceSubmit}
          onReadTranscript={handleReadListeningTranscript}
          onSkipListeningExam={
            studyMode === "exam" && !activeUnitSubmitted
              ? handleSkipListeningExam
              : undefined
          }
          onTimePersist={handleListeningTimePersist}
          onSelectAnswer={
            studyMode === "wrong"
              ? handleSelectWrongAnswer
              : handleSelectAnswer
          }
          onToggleEliminate={handleToggleEliminate}
          onToggleFlag={handleToggleFlag}
          onWordClick={handleWordClick}
          onFocusQuestion={setFocusedQuestionId}
          onToggleWrongErrorTag={handleToggleWrongErrorTag}
        />
      )}

      {activePart === "writing" && paper.parts.writing && (
        <WritingView
          section={paper.parts.writing}
          studyMode={studyMode}
          unitSubmitted={activeUnitSubmitted}
          value={writingText}
          onChange={setWritingText}
          onWordClick={handleWordClick}
        />
      )}

      {activePart === "translation" && paper.parts.translation && (
        <TranslationView
          section={paper.parts.translation}
          studyMode={studyMode}
          unitSubmitted={activeUnitSubmitted}
          value={translationText}
          onChange={setTranslationText}
          onWordClick={handleWordClick}
        />
      )}

      {/* Confirmation Dialog when listening is skipped on exam entry / submission */}
      {examSkipDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-skip-dialog-title"
          onClick={(e) => {
            e.stopPropagation();
            dismissExamSkipDialog();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1">
                <h2
                  id="exam-skip-dialog-title"
                  className="text-sm font-bold text-[var(--ink)]"
                >
                  {examSkipDialog.title}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {examSkipDialog.description}
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={dismissExamSkipDialog}
                className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3.5 py-2 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmExamSkipDialog}
                className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-95"
              >
                {examSkipDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Dictionary Popover */}
      <WordPopover
        selected={selectedWord}
        paperId={paper.id}
        unitId={activeUnitId}
        onClose={() => setSelectedWord(null)}
      />

      {/* Expandable Section-Grouped Answer Sheet Drawer (only in study / exam) */}
      {sheetOpen && !hideBottomBar && studyMode !== "wrong" && (
        <div
          role="dialog"
          aria-label="全卷答题卡"
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-3 bottom-[4.25rem] z-40 mx-auto max-w-4xl rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl ring-1 ring-black/5 sm:inset-x-6 sm:p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-bold text-[var(--ink)]">
                答题卡总览（已答 {answeredCount} /{" "}
                {allObjectiveQuestions.length}）
              </span>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />
                  已答
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm border border-[var(--paper-border)] bg-[var(--paper-bg)]" />
                  未答
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[var(--correct)]" />
                  已判对
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[var(--wrong)]" />
                  已判错
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm border border-amber-400 bg-amber-100" />
                  已标记
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyFlagged((v) => !v)}
                aria-pressed={onlyFlagged}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  onlyFlagged
                    ? "border-amber-400 bg-amber-100 text-amber-900"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-amber-300 hover:text-amber-900"
                }`}
              >
                <Flag className="h-3 w-3" />
                <span>
                  只看标记 ({flaggedCount})
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false);
                  setOnlyFlagged(false);
                }}
                className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                aria-label="收起答题卡"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-[52vh] space-y-3.5 overflow-y-auto pr-1">
            {onlyFlagged && flaggedCount === 0 && (
              <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/60 px-4 py-10 text-center text-xs text-amber-900">
                暂无标记题目 · 在题号旁点旗标即可标记
              </div>
            )}
            {answerSheetGroups.map((group) => {
              const groupQuestions = onlyFlagged
                ? group.questions.filter((q) => flaggedSet.has(q.id))
                : group.questions;
              if (groupQuestions.length === 0) return null;
              const gAnswered = groupQuestions.filter((q) =>
                Boolean(answers[q.id])
              ).length;
              return (
                <div key={group.key}>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--ink)]">
                      {group.label}
                    </span>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {gAnswered}/{groupQuestions.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {groupQuestions.map((q) => {
                      const picked = answers[q.id];
                      const isCurrent =
                        activeUnitId === q.unitId && focusedQuestionId === q.id;
                      const unitDone = Boolean(submittedUnits[q.unitId]);
                      const isFlagged = flaggedSet.has(q.id);
                      let pillCls =
                        "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)]";
                      if (unitDone) {
                        pillCls =
                          picked === q.answer
                            ? "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)] font-bold"
                            : "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)] font-bold";
                      } else if (picked) {
                        pillCls =
                          "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-bold";
                      }

                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => jumpToQuestion(q)}
                          className={`relative h-8 min-w-8 rounded-lg border px-2 text-xs transition ${pillCls} ${
                            isFlagged ? "ring-2 ring-amber-400/70" : ""
                          } ${
                            isCurrent ? "ring-2 ring-[var(--accent)]/50" : ""
                          }`}
                          title={`第 ${q.number} 题（${group.label}）`}
                        >
                          {q.number}
                          {isFlagged && (
                            <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Sticky Bottom Bar (hidden in analysis & reading modes) */}
      {!hideBottomBar && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--paper-border)] bg-[var(--paper-surface)]/95 shadow-lg backdrop-blur"
        >
          {studyMode === "wrong" ? (
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    本篇错题重考进度{" "}
                    <strong className="font-mono">
                      {wrongAnsweredCount}/{wrongQuestionsForUnit.length}
                    </strong>
                  </span>
                </span>
                {wrongSubmittedUnits[activeUnitId] && (
                  <span className="hidden text-xs text-[var(--ink-muted)] sm:inline">
                    {currentUnitWrongIds.length === 0
                      ? "本篇错题已全部攻克！"
                      : `还剩 ${currentUnitWrongIds.length} 题未攻克`}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {wrongSubmittedUnits[activeUnitId] ? (
                  <>
                    {currentUnitWrongIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleRetryRemainingWrongs}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>继续重考剩余 {currentUnitWrongIds.length} 题</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleModeChange("study")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>返回精学模式</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={submitting || wrongQuestionsForUnit.length === 0}
                    onClick={handleWrongSubmit}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-50"
                  >
                    {submittingScope === "wrong" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>提交本篇错题重考</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6">
              {/* Left: Answer Sheet Drawer Toggle + Current Unit Pills (sm+) */}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen((v) => !v);
                    setOnlyFlagged(false);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    sheetOpen
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>
                    答题卡{" "}
                    <strong className="font-mono">
                      {answeredCount}/{allObjectiveQuestions.length}
                    </strong>
                  </span>
                  {sheetOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={flaggedCount === 0}
                  onClick={() => {
                    setOnlyFlagged(true);
                    setSheetOpen(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-amber-50"
                  title="打开答题卡，只看已标记的题目"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>
                    标记 <strong className="font-mono">{flaggedCount}</strong>
                  </span>
                </button>

                {currentUnitQuestions.length > 0 && (
                  <div className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5 sm:flex">
                    <span className="mr-1 shrink-0 text-[11px] font-medium text-[var(--ink-muted)]">
                      本篇:
                    </span>
                    {currentUnitQuestions.map((q) => {
                      const picked = answers[q.id];
                      const isCurrent =
                        activeUnitId === q.unitId && focusedQuestionId === q.id;
                      const unitDone = Boolean(submittedUnits[q.unitId]);
                      let pillCls =
                        "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)]";
                      if (unitDone) {
                        pillCls =
                          picked === q.answer
                            ? "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)]"
                            : "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)]";
                      } else if (picked) {
                        pillCls =
                          "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-bold";
                      }

                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => jumpToQuestion(q)}
                          className={`h-7 min-w-7 shrink-0 rounded-md border px-1.5 text-xs transition ${pillCls} ${
                            isCurrent ? "ring-2 ring-[var(--accent)]/40" : ""
                          }`}
                          title={`第 ${q.number} 题`}
                        >
                          {q.number}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Dual-scope Submit Buttons */}
              <div className="flex shrink-0 items-center gap-2">
                {activeObjectiveUnit && hasMultipleObjectiveUnits && !examSessionActive && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmit("unit")}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95 disabled:opacity-50"
                    title={`仅判分当前篇目（${activeObjectiveUnit.sectionLabel}，${currentUnitAnsweredCount}/${currentUnitQuestions.length}）`}
                  >
                    {submittingScope === "unit" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {submittedUnits[activeObjectiveUnit.id]
                        ? "重新提交本篇"
                        : "提交本篇"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit("full")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50 sm:px-4"
                >
                  {submittingScope === "full" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{scoreReport ? "再次整卷交卷" : "整卷交卷"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
