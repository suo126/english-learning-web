"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Flag,
  Headphones,
  Languages,
  LayoutGrid,
  Loader2,
  Pause,
  PenTool,
  Play,
  Printer,
  Radio,
  RotateCcw,
  Send,
  Settings2,
} from "lucide-react";
import type { PaperAudioRuntimeStatus } from "@/lib/papers/audio";
import { getAudioAvailabilityBanner } from "@/lib/papers/library-clarity";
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
import {
  buildDraftPayload,
  hasRestoredSubjectiveDraft,
  parseDraftPayload,
  shouldFlushOnVisibility,
} from "@/lib/practice/draft-persist";
import {
  hasMeaningfulDraftContent,
  mergeDraftSources,
  mergeLateServerProgress,
  type DraftSource,
} from "@/lib/practice/late-hydrate";
import { writeLastPracticePosition } from "@/lib/practice/last-position";
import {
  getResetMarkerKey,
  isAttemptBeforeReset,
  pickLatestResetMarker,
} from "@/lib/practice/reset-marker";
import {
  EMPTY_WRONG_MODE_TOAST,
  resolveDeferredWrongMode,
  shouldSuppressReviewSnapshot,
} from "@/lib/practice/wrong-mode-gate";
import {
  collectRewrongQuestionIds,
  isWrongRetestState,
  resolveWrongReviewGate,
} from "@/lib/practice/wrong-review-gate";
import type { ObjectiveQuestion, Paper } from "@/lib/schema/paper";
import {
  estimateObjectiveAnswers,
  getPaperRealMaxScore,
  gradeObjectiveSubmission,
  isObjectiveAnswerCorrect,
  type PaperSectionPart,
  type ScoreReport,
  type SkippablePaperPart,
} from "@/lib/scoring/cet4";
import type {
  ReadingWrongRecord,
  UnitAttemptRecord,
} from "@/lib/practice/types";
import type { SubjectiveGradeReport } from "@/lib/scoring/subjective";
import { ListeningPlayer } from "./ListeningPlayer";
import { DrillBanner } from "./DrillBanner";
import {
  buildOfficialMockStages,
  TimedMockExamBar,
} from "./TimedMockExamBar";
import {
  PaperDirectoryDrawer,
  type DirectoryGroup,
} from "./PaperDirectoryDrawer";
import type { PaperAudioInfo } from "./PracticePaperClient";
import {
  ConfirmDialog,
  SubmitConfirmSheet,
  type SubmitScope,
  type SubmitSheetEstimate,
  type SubmitSheetPartRow,
  type SubmitSheetQuestionRef,
} from "./SubmitConfirmSheet";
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
  meRevision?: number;
  onIdentityMaybeChanged?: () => void;
}

interface ExamSkipDialogState {
  kind: "enter_exam" | "skip_listening";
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

interface TimerSettings {
  /** Exam countdown reaching zero submits automatically (opt-in). */
  examAutoSubmit: boolean;
  /** Practice / study shows a countdown by default (opt-in). */
  practiceCountdown: boolean;
}

interface SubmitSheetState {
  scope: SubmitScope;
  scopeValue: string;
  scopeLabel: string;
  rows: SubmitSheetPartRow[];
  estimate: SubmitSheetEstimate;
  answeredCount: number;
  objectiveTotal: number;
  flaggedCount: number;
  blockedEmpty: boolean;
  notice: string | null;
  pendingSkippedParts: SkippablePaperPart[];
  errorMessage: string | null;
}

interface SubmissionSnapshotMeta {
  scope: "full" | "unit";
  unitId?: string;
  unitLabel?: string;
}

interface SubmissionSnapshot {
  report: ScoreReport;
  meta: SubmissionSnapshotMeta;
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds: string[];
  writingText: string;
  translationText: string;
  elapsedSec: number;
  skippedParts: SkippablePaperPart[];
  submittedAt: string;
}

interface ConfirmDialogState {
  title: string;
  description?: string;
  confirmLabel: string;
  tone?: "default" | "danger";
  onConfirm: () => void;
}

/** CET-4 suggested minutes per module; a full paper sums to 125 minutes. */
const PART_SUGGESTED_MINUTES: Record<PaperSectionPart, number> = {
  writing: 30,
  listening: 25,
  reading: 40,
  translation: 30,
};

const TIMER_SETTINGS_STORAGE_KEY = "cet4-timer-settings:v1";
const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  examAutoSubmit: false,
  practiceCountdown: false,
};

const PART_LABELS: Record<ActivePartKey, string> = {
  reading: "阅读",
  listening: "听力",
  writing: "写作",
  translation: "翻译",
};

function formatTimer(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function emptyDraftPayload() {
  return {
    answers: {},
    eliminated: {},
    flaggedQuestionIds: [],
    readingHighlights: {},
    writingText: "",
    translationText: "",
    elapsedSec: 0,
    listeningTimes: {},
  };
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
  meRevision = 0,
  onIdentityMaybeChanged,
}: PracticeWorkspaceProps) {
  const searchParams = useSearchParams();
  const router = useRouter();

  const hasListeningUnits = (paper.parts.listening?.units.length ?? 0) > 0;
  const isReadingOnlyPaper =
    completeness === "reading_only" || !hasListeningUnits;
  const resolvedAudioStatus: PaperAudioRuntimeStatus =
    audio?.status ?? "missing";
  const hasPlayableListeningAudio =
    hasListeningUnits &&
    resolvedAudioStatus === "ok" &&
    Boolean(audio?.audioUrl);
  const audioBanner = getAudioAvailabilityBanner({
    hasListeningUnits,
    resolvedAudioStatus,
  });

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

  // Question metadata used by the submit sheet, directory drawer and the
  // word-bank duplicate guard (#38 / P1-D).
  const questionMetaById = useMemo(() => {
    const map = new Map<
      string,
      {
        number: number;
        unitId: string;
        unitLabel: string;
        part: "listening" | "reading";
        isBankedCloze: boolean;
      }
    >();
    paper.parts.listening?.units.forEach((u) => {
      u.questions.forEach((q) => {
        map.set(q.id, {
          number: q.number,
          unitId: u.id,
          unitLabel: `${u.sectionLabel} · ${u.title}`,
          part: "listening",
          isBankedCloze: false,
        });
      });
    });
    paper.parts.reading?.units.forEach((u) => {
      u.questions.forEach((q) => {
        map.set(q.id, {
          number: q.number,
          unitId: u.id,
          unitLabel: `${u.sectionLabel} · ${u.title}`,
          part: "reading",
          isBankedCloze: u.type === "banked_cloze",
        });
      });
    });
    return map;
  }, [paper]);

  // Determine initial part & unit from URL query params (?part=...&unit=...&q=...&mode=...)
  // Issue #41-3: an invalid ?part= / ?unit= must fall back to a legal default and
  // report a one-time correction message so the caller can fix the URL.
  const initialSelection = useMemo(() => {
    const qUnit = searchParams.get("unit");
    const qPartRaw = searchParams.get("part");
    const urlMode = normalizeStudyModeParam(searchParams.get("mode"));
    const qFocus = searchParams.get("q");

    const isPartKey = (value: string | null): value is ActivePartKey =>
      value === "reading" ||
      value === "listening" ||
      value === "writing" ||
      value === "translation";

    const defaultPart: ActivePartKey = paper.parts.reading
      ? "reading"
      : paper.parts.listening
        ? "listening"
        : paper.parts.writing
          ? "writing"
          : "translation";
    const defaultUnitId =
      defaultPart === "reading"
        ? paper.parts.reading?.units[0]?.id ?? ""
        : defaultPart === "listening"
          ? paper.parts.listening?.units[0]?.id ?? ""
          : defaultPart === "writing"
            ? paper.parts.writing?.id ?? "part1-writing"
            : paper.parts.translation?.id ?? "part4-translation";

    let part: ActivePartKey = defaultPart;
    let unitId = defaultUnitId;
    let correction: string | null = null;

    if (qPartRaw) {
      if (!isPartKey(qPartRaw) || !paper.parts[qPartRaw]) {
        correction =
          qPartRaw === "listening" && !paper.parts.listening
            ? `本卷未收录听力模块，已为你切换至${PART_LABELS[defaultPart]}`
            : `链接中的模块「${qPartRaw}」在本卷不存在，已切换至${PART_LABELS[defaultPart]}`;
      } else {
        part = qPartRaw;
        if (qPartRaw === "listening") {
          unitId = paper.parts.listening?.units[0]?.id ?? "";
        } else if (qPartRaw === "reading") {
          unitId = paper.parts.reading?.units[0]?.id ?? "";
        } else if (qPartRaw === "writing") {
          unitId = paper.parts.writing?.id ?? "part1-writing";
        } else {
          unitId = paper.parts.translation?.id ?? "part4-translation";
        }
      }
    }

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
      } else {
        correction =
          correction ??
          `链接中的篇目「${qUnit}」不存在，已切换至${PART_LABELS[part]}的默认篇目`;
      }
    }

    return { part, unitId, urlMode, focusQuestionId: qFocus, correction };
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
        if (meRevision <= 0) {
          return "study";
        }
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
  const answersRef = useRef<Record<string, string>>({});
  answersRef.current = answers;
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
  const [viewedWrongReviewIds, setViewedWrongReviewIds] = useState<string[]>(
    []
  );
  const [wrongReviewGateDismissed, setWrongReviewGateDismissed] =
    useState(false);
  const [wrongReviewGateHintOpen, setWrongReviewGateHintOpen] = useState(false);
  const [wrongSubmitNonce, setWrongSubmitNonce] = useState(0);
  const [scrollToReviewRequest, setScrollToReviewRequest] = useState<{
    questionId: string;
    nonce: number;
  } | null>(null);
  const pendingWrongGateActionRef = useRef<(() => void) | null>(null);
  const wrongReviewGateStateRef = useRef<{
    active: boolean;
    rewrongIds: string[];
    viewedIds: string[];
    dismissed: boolean;
  }>({
    active: false,
    rewrongIds: [],
    viewedIds: [],
    dismissed: false,
  });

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
  const [directoryFilter, setDirectoryFilter] = useState<
    "all" | "unanswered" | "flagged"
  >("all");
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [draftVersion, setDraftVersion] = useState(0);

  // P0-A submit pre-check sheet + self-owned confirm dialog (no window.confirm)
  const [submitSheet, setSubmitSheet] = useState<SubmitSheetState | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(
    null
  );
  // Issue #39: latest judged submission, used to restore review state on re-entry
  const [submissionSnapshot, setSubmissionSnapshot] =
    useState<SubmissionSnapshot | null>(null);
  const [readingOnlyView, setReadingOnlyView] = useState(false);

  // P0-B exam countdown / practice stopwatch settings
  const [timerSettings, setTimerSettings] = useState<TimerSettings>(
    DEFAULT_TIMER_SETTINGS
  );
  const [timerPaused, setTimerPaused] = useState(false);
  const [timerSettingsOpen, setTimerSettingsOpen] = useState(false);
  const timerSettingsRef = useRef<HTMLDivElement | null>(null);
  const [examIntroDismissed, setExamIntroDismissed] = useState(false);
  const timeoutHandledRef = useRef(false);
  const urlCorrectionHandledRef = useRef(false);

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
  const skipNextSaveRef = useRef(false);
  const submitLockRef = useRef(false);
  const wrongSubmitLockRef = useRef(false);
  const hasUserEditedSinceMountRef = useRef(false);
  const lastAppliedMeRevisionRef = useRef(0);
  const [appliedMeRevision, setAppliedMeRevision] = useState(meRevision);
  const pendingUrlModeRef = useRef<StudyMode | null>(null);
  const userChangedModeRef = useRef(false);
  const userIdRef = useRef<string | undefined>(userId);
  userIdRef.current = userId;
  const submissionSnapshotRef = useRef<SubmissionSnapshot | null>(
    submissionSnapshot
  );
  submissionSnapshotRef.current = submissionSnapshot;
  const suppressedReviewSnapshotRef = useRef<SubmissionSnapshot | null>(null);
  const paperAttemptsRef = useRef<UnitAttemptRecord[]>(paperAttempts);
  paperAttemptsRef.current = paperAttempts;
  const unresolvedWrongsRef = useRef<UnresolvedWrongItem[]>(unresolvedWrongs);
  unresolvedWrongsRef.current = unresolvedWrongs;
  const onIdentityMaybeChangedRef = useRef(onIdentityMaybeChanged);
  onIdentityMaybeChangedRef.current = onIdentityMaybeChanged;
  const [restoredDraft, setRestoredDraft] = useState<{
    writing: boolean;
    translation: boolean;
  }>({ writing: false, translation: false });
  const listeningTimeMapRef = useRef<Record<string, number>>({});
  const lastListeningSaveAtRef = useRef(0);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  // Content-versioned & user-scoped draft key: isolates drafts per user and paper version.
  // When /api/me/paper temporarily fails and userId is unavailable, degrade to a
  // paper-scoped pending key instead of dropping drafts, then migrate once userId arrives.
  const legacyStorageKey = contentHash
    ? `cet4-draft:${paper.id}:${contentHash}`
    : `cet4-draft:${paper.id}`;
  const pendingStorageKey = contentHash
    ? `cet4-draft:pending:${paper.id}:${contentHash}`
    : `cet4-draft:pending:${paper.id}`;
  const storageKey = userId
    ? contentHash
      ? `cet4-draft:${userId}:${paper.id}:${contentHash}`
      : `cet4-draft:${userId}:${paper.id}`
    : pendingStorageKey;
  const submissionStorageKey = userId
    ? contentHash
      ? `cet4-submission:${userId}:${paper.id}:${contentHash}`
      : `cet4-submission:${userId}:${paper.id}`
    : null;
  const pendingResetMarkerKey = getResetMarkerKey(paper.id, null);
  const resetMarkerKey = getResetMarkerKey(paper.id, userId ?? null);

  const readResetMarker = useCallback((): string | null => {
    try {
      const userMarker = localStorage.getItem(resetMarkerKey);
      const pendingMarker =
        resetMarkerKey !== pendingResetMarkerKey
          ? localStorage.getItem(pendingResetMarkerKey)
          : null;
      const latest = pickLatestResetMarker(userMarker, pendingMarker);
      if (
        userId &&
        resetMarkerKey !== pendingResetMarkerKey &&
        pendingMarker &&
        latest === pendingMarker
      ) {
        try {
          localStorage.setItem(resetMarkerKey, pendingMarker);
          localStorage.removeItem(pendingResetMarkerKey);
        } catch {
          // ignore storage errors
        }
      }
      return latest;
    } catch {
      return null;
    }
  }, [resetMarkerKey, pendingResetMarkerKey, userId]);

  // Honest full-paper ceiling + exam timing derived from the modules the paper
  // actually contains (writing 30 / listening 25 / reading 40 / translation 30).
  const paperRealMax = useMemo(() => getPaperRealMaxScore(paper), [paper]);
  const suggestedTotalMinutes = useMemo(() => {
    let total = 0;
    if (paper.parts.writing) total += PART_SUGGESTED_MINUTES.writing;
    if (hasListeningUnits) total += PART_SUGGESTED_MINUTES.listening;
    if ((paper.parts.reading?.units.length ?? 0) > 0) {
      total += PART_SUGGESTED_MINUTES.reading;
    }
    if (paper.parts.translation) total += PART_SUGGESTED_MINUTES.translation;
    return total;
  }, [paper, hasListeningUnits]);
  const suggestedTotalSec = suggestedTotalMinutes * 60;

  /** Issue #39: re-entering a fully submitted paper lands in review mode. */
  const reviewMode =
    submissionSnapshot !== null &&
    scoreReport !== null &&
    lastSubmitMeta?.scope === "full";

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
    const draftPayload = {
      ...latestDraftRef.current,
      listeningTimes: listeningTimeMapRef.current,
    };
    // While anonymous/loading (no userId yet), avoid writing an empty timer-only
    // pending draft that could race with a real user-scoped draft.
    if (!userIdRef.current && !hasMeaningfulDraftContent(draftPayload)) {
      return;
    }
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(buildDraftPayload(draftPayload))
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

  // Load & persist timer preferences (auto-submit / practice countdown display)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(TIMER_SETTINGS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<TimerSettings>;
      setTimerSettings({
        examAutoSubmit: Boolean(parsed.examAutoSubmit),
        practiceCountdown: Boolean(parsed.practiceCountdown),
      });
    } catch {
      // ignore malformed settings
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        TIMER_SETTINGS_STORAGE_KEY,
        JSON.stringify(timerSettings)
      );
    } catch {
      // ignore storage errors
    }
  }, [timerSettings]);

  // Close the timer settings popover on outside click / Escape
  useEffect(() => {
    if (!timerSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTimerSettingsOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        timerSettingsRef.current &&
        !timerSettingsRef.current.contains(e.target as Node)
      ) {
        setTimerSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [timerSettingsOpen]);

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
        ? "本卷无听力，确认跳过听力进入考试？"
        : "本卷暂无可用音频，确认跳过听力进入考试？",
      description: isReadingOnlyPaper
        ? "进入考试模式将记录为跳过听力，成绩报告中的估分仅覆盖客观题（阅读）部分，其余可作答模块照常练习。"
        : `${
            resolvedAudioStatus === "disabled"
              ? "音频服务当前已暂停"
              : "本卷暂无可用听力音频"
          }，进入考试模式将自动跳过听力部分，成绩报告中的估分仅覆盖客观题（阅读）部分，其余可作答模块照常练习。`,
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

    if (initialSelection.urlMode === "wrong" && meRevision <= 0) {
      pendingUrlModeRef.current = "wrong";
      setStudyMode("study");
      return;
    }

    pendingUrlModeRef.current = null;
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

    if (decision.wrongFallbackNotice && meRevision > 0) {
      showToast(EMPTY_WRONG_MODE_TOAST);
    }

    setStudyMode(decision.mode);
    if (decision.mode === "analysis" || decision.mode === "reading") {
      setSheetOpen(false);
    }
  }, [
    searchParamsKey,
    initialSelection,
    meRevision,
    buildExamSkipDialog,
    showToast,
  ]);

  const applySnapshot = useCallback(
    (snap: SubmissionSnapshot) => {
      setSubmissionSnapshot(snap);
      submissionSnapshotRef.current = snap;
      setScoreReport(snap.report);
      setLastSubmitMeta(
        snap.meta.scope === "full"
          ? { scope: "full" }
          : { scope: "unit", unitLabel: snap.meta.unitLabel }
      );
      setSkippedParts(
        Array.isArray(snap.skippedParts) ? snap.skippedParts : []
      );
      setSubmittedUnits((prev) => {
        const next = { ...prev };
        if (snap.meta.scope === "full") {
          for (const id of allUnitIds) next[id] = true;
        } else if (snap.meta.unitId) {
          next[snap.meta.unitId] = true;
        }
        return next;
      });
    },
    [allUnitIds]
  );

  // B5: Defer `?mode=wrong` availability judgement until `/api/me/paper` has
  // settled and merged into `unresolvedIdsByUnit`.
  useEffect(() => {
    const meSettled = meRevision > 0 && appliedMeRevision >= meRevision;
    const currentCount = activeUnitId
      ? (unresolvedIdsByUnit.get(activeUnitId)?.length ?? 0)
      : 0;
    const decision = resolveDeferredWrongMode({
      urlMode: pendingUrlModeRef.current,
      meSettled,
      userChangedMode: userChangedModeRef.current,
      unresolvedWrongCount: currentCount,
    });
    if (decision.action === "wait") {
      return;
    }
    pendingUrlModeRef.current = null;
    if (decision.action === "idle") {
      return;
    }
    if (decision.action === "apply_wrong") {
      const availability = applyModeAvailability("wrong", {
        unresolvedWrongCount: currentCount,
        examAudioAvailable: hasPlayableListeningAudio,
      });
      if (availability.mode === "wrong") {
        setStudyMode("wrong");
        setSheetOpen(false);
        return;
      }
    }
    setStudyMode("study");
    if (
      suppressedReviewSnapshotRef.current &&
      !submissionSnapshotRef.current
    ) {
      const suppressed = suppressedReviewSnapshotRef.current;
      suppressedReviewSnapshotRef.current = null;
      applySnapshot(suppressed);
    }
    if (decision.toast) {
      showToast(decision.toast);
    }
  }, [
    meRevision,
    appliedMeRevision,
    activeUnitId,
    unresolvedIdsByUnit,
    hasPlayableListeningAudio,
    applySnapshot,
    showToast,
  ]);

  // Issue #41-3: fix an illegal ?part= / ?unit= link once, toast the fallback,
  // and replace the URL so refresh / sharing keeps working.
  useEffect(() => {
    if (urlCorrectionHandledRef.current) return;
    if (!initialSelection.correction) return;
    urlCorrectionHandledRef.current = true;
    showToast(initialSelection.correction);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("part", initialSelection.part);
    if (initialSelection.unitId) {
      url.searchParams.set("unit", initialSelection.unitId);
    } else {
      url.searchParams.delete("unit");
    }
    url.searchParams.delete("q");
    lastSyncedSearchRef.current = url.search;
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
  }, [initialSelection, router, showToast]);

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

  // Initial mount-only hydration: reads local draft immediately (pending key
  // while /api/me/paper is in flight, or user-scoped key if already resolved).
  // Late-arriving /api/me/paper payloads merge safely in the effect below.
  useEffect(() => {
    hydratedRef.current = false;
    hasUserEditedSinceMountRef.current = false;
    setRestoredDraft({ writing: false, translation: false });
    const initialUrlMode = pendingUrlModeRef.current ?? initialSelection.urlMode;
    const initialUnitWrongCount = initialSelection.unitId
      ? (unresolvedIdsByUnit.get(initialSelection.unitId)?.length ?? 0)
      : 0;
    const suppressInitialReviewSnapshot =
      shouldSuppressReviewSnapshot({
        studyMode,
        urlMode: initialUrlMode,
        meSettled: meRevision > 0,
        userChangedMode: userChangedModeRef.current,
        unresolvedWrongCount: initialUnitWrongCount,
      }) ||
      (initialUrlMode === "wrong" &&
        meRevision <= 0 &&
        !userChangedModeRef.current);
    const resetAt = readResetMarker();
    const effectiveLatestAttempt =
      latestAttempt && !isAttemptBeforeReset(resetAt, latestAttempt.submittedAt)
        ? latestAttempt
        : null;
    let snapshot: SubmissionSnapshot | null = null;
    if (submissionStorageKey) {
      try {
        const rawSnapshot = localStorage.getItem(submissionStorageKey);
        if (rawSnapshot) {
          const parsed = JSON.parse(rawSnapshot) as SubmissionSnapshot;
          if (
            parsed &&
            parsed.report &&
            parsed.answers &&
            !isAttemptBeforeReset(resetAt, parsed.submittedAt)
          ) {
            snapshot = parsed;
          }
        }
      } catch {
        // ignore malformed snapshot
      }
    }

    if (storageKey) {
      try {
        let userParsed = parseDraftPayload(localStorage.getItem(storageKey));
        if (userId && storageKey !== pendingStorageKey) {
          const pendingParsed = parseDraftPayload(
            localStorage.getItem(pendingStorageKey)
          );
          if (pendingParsed) {
            const merged = mergeDraftSources(pendingParsed, userParsed);
            userParsed = { ...merged, savedAt: pendingParsed.savedAt ?? userParsed?.savedAt ?? null };
            try {
              localStorage.setItem(storageKey, JSON.stringify(buildDraftPayload(merged)));
              localStorage.removeItem(pendingStorageKey);
            } catch {
              // ignore storage errors
            }
          }
        }
        if (!userParsed && userId) {
          const legacyRaw = localStorage.getItem(legacyStorageKey);
          const legacyParsed = parseDraftPayload(legacyRaw);
          if (legacyParsed && legacyRaw) {
            userParsed = legacyParsed;
            try {
              localStorage.setItem(storageKey, legacyRaw);
              localStorage.removeItem(legacyStorageKey);
            } catch {
              // ignore storage errors
            }
          }
        }
        if (userParsed) {
          const parsed = userParsed;
          const draftAnswers = parsed.answers;
          const draftFlags = parsed.flaggedQuestionIds;
          const hasDraftAnswers = Object.values(draftAnswers).some(
            (v) => typeof v === "string" && v.trim().length > 0
          );
          const hasSnapAnswers =
            snapshot !== null &&
            Object.values(snapshot.answers ?? {}).some(
              (v) => typeof v === "string" && v.trim().length > 0
            );
          const resolvedAnswers =
            !hasDraftAnswers && hasSnapAnswers && snapshot
              ? snapshot.answers
              : draftAnswers;
          const resolvedEliminated =
            !hasDraftAnswers && hasSnapAnswers && snapshot
              ? snapshot.eliminated ?? {}
              : parsed.eliminated;
          const resolvedFlags =
            draftFlags.length > 0
              ? draftFlags
              : snapshot && Array.isArray(snapshot.flaggedQuestionIds)
                ? snapshot.flaggedQuestionIds
                : [];
          const resolvedWriting =
            parsed.writingText.length > 0
              ? parsed.writingText
              : snapshot?.writingText ?? "";
          const resolvedTranslation =
            parsed.translationText.length > 0
              ? parsed.translationText
              : snapshot?.translationText ?? "";
          const resolvedElapsed =
            parsed.elapsedSec > 0
              ? parsed.elapsedSec
              : snapshot &&
                  typeof snapshot.elapsedSec === "number" &&
                  snapshot.elapsedSec >= 0
                ? snapshot.elapsedSec
                : parsed.elapsedSec;

          const restoredSubjective = hasRestoredSubjectiveDraft(parsed);
          setRestoredDraft({
            writing:
              restoredSubjective.writing || resolvedWriting.trim().length > 0,
            translation:
              restoredSubjective.translation ||
              resolvedTranslation.trim().length > 0,
          });
          setAnswers(resolvedAnswers);
          setEliminated(resolvedEliminated);
          setFlaggedQuestionIds(resolvedFlags);
          latestDraftRef.current = {
            ...latestDraftRef.current,
            answers: resolvedAnswers,
            eliminated: resolvedEliminated,
            flaggedQuestionIds: resolvedFlags,
            writingText: resolvedWriting,
            translationText: resolvedTranslation,
            elapsedSec: resolvedElapsed,
          };
          if (Object.keys(parsed.readingHighlights).length > 0) {
            setReadingHighlights(parsed.readingHighlights);
            latestDraftRef.current.readingHighlights = parsed.readingHighlights;
          }
          if (resolvedWriting) setWritingText(resolvedWriting);
          if (resolvedTranslation) setTranslationText(resolvedTranslation);
          if (resolvedElapsed >= 0) setElapsedSec(resolvedElapsed);
          if (Object.keys(parsed.listeningTimes).length > 0) {
            listeningTimeMapRef.current = { ...parsed.listeningTimes };
            setDraftVersion((v) => v + 1);
          }
          if (snapshot) {
            if (suppressInitialReviewSnapshot) {
              if (snapshot.meta.scope === "full") {
                suppressedReviewSnapshotRef.current = snapshot;
              }
            } else {
              applySnapshot(snapshot);
            }
            lastAppliedMeRevisionRef.current = meRevision;
            setAppliedMeRevision(meRevision);
            skipNextSaveRef.current = true;
            hydratedRef.current = true;
            return;
          }
          if (effectiveLatestAttempt && effectiveLatestAttempt.scope === "full") {
            try {
              const parsedAttempt = JSON.parse(
                effectiveLatestAttempt.answersJson
              ) as {
                objective?: Record<string, string>;
                subjective?: { writingText?: string; translationText?: string };
              };
              const attemptObj = parsedAttempt.objective ?? {};
              const attemptWriting =
                parsedAttempt.subjective?.writingText ?? resolvedWriting;
              const attemptTranslation =
                parsedAttempt.subjective?.translationText ??
                resolvedTranslation;
              const finalAnswers = hasDraftAnswers ? resolvedAnswers : attemptObj;
              if (!hasDraftAnswers && Object.keys(attemptObj).length > 0) {
                setAnswers(attemptObj);
                latestDraftRef.current.answers = attemptObj;
              }
              if (attemptWriting) {
                setWritingText(attemptWriting);
                latestDraftRef.current.writingText = attemptWriting;
              }
              if (attemptTranslation) {
                setTranslationText(attemptTranslation);
                latestDraftRef.current.translationText = attemptTranslation;
              }
              const reconstructedReport = gradeObjectiveSubmission(
                paper,
                finalAnswers,
                "full",
                {
                  subjective: {
                    writingText: attemptWriting,
                    translationText: attemptTranslation,
                  },
                }
              );
              const reconstructedSnapshot: SubmissionSnapshot = {
                report: reconstructedReport,
                meta: { scope: "full" },
                answers: finalAnswers,
                eliminated: resolvedEliminated,
                flaggedQuestionIds: resolvedFlags,
                writingText: attemptWriting,
                translationText: attemptTranslation,
                elapsedSec: resolvedElapsed,
                skippedParts: reconstructedReport.skippedParts,
                submittedAt: effectiveLatestAttempt.submittedAt,
              };
              if (suppressInitialReviewSnapshot) {
                suppressedReviewSnapshotRef.current = reconstructedSnapshot;
              } else {
                applySnapshot(reconstructedSnapshot);
              }
            } catch {
              // ignore malformed attempt JSON
            }
          }
          lastAppliedMeRevisionRef.current = meRevision;
          setAppliedMeRevision(meRevision);
          skipNextSaveRef.current = true;
          hydratedRef.current = true;
          return;
        }
      } catch {
        // ignore malformed local draft
      }
    }

    if (snapshot) {
      const snapFlags = Array.isArray(snapshot.flaggedQuestionIds)
        ? snapshot.flaggedQuestionIds
        : [];
      setAnswers(snapshot.answers ?? {});
      setEliminated(snapshot.eliminated ?? {});
      setFlaggedQuestionIds(snapFlags);
      latestDraftRef.current = {
        ...latestDraftRef.current,
        answers: snapshot.answers ?? {},
        eliminated: snapshot.eliminated ?? {},
        flaggedQuestionIds: snapFlags,
        writingText: typeof snapshot.writingText === "string" ? snapshot.writingText : "",
        translationText:
          typeof snapshot.translationText === "string" ? snapshot.translationText : "",
        elapsedSec:
          typeof snapshot.elapsedSec === "number" && snapshot.elapsedSec >= 0
            ? snapshot.elapsedSec
            : 0,
      };
      if (typeof snapshot.writingText === "string") {
        setWritingText(snapshot.writingText);
      }
      if (typeof snapshot.translationText === "string") {
        setTranslationText(snapshot.translationText);
      }
      if (typeof snapshot.elapsedSec === "number" && snapshot.elapsedSec >= 0) {
        setElapsedSec(snapshot.elapsedSec);
      }
      if (suppressInitialReviewSnapshot) {
        if (snapshot.meta.scope === "full") {
          suppressedReviewSnapshotRef.current = snapshot;
        }
      } else {
        applySnapshot(snapshot);
      }
      lastAppliedMeRevisionRef.current = meRevision;
      setAppliedMeRevision(meRevision);
      skipNextSaveRef.current = true;
      hydratedRef.current = true;
      return;
    }

    if (effectiveLatestAttempt) {
      let attemptObjective: Record<string, string> = {};
      let attemptWriting = "";
      let attemptTranslation = "";
      let attemptEliminated: Record<string, string[]> = {};
      try {
        const parsed = JSON.parse(effectiveLatestAttempt.answersJson) as {
          objective?: Record<string, string>;
          subjective?: { writingText?: string; translationText?: string };
        };
        if (parsed.objective) {
          attemptObjective = parsed.objective;
          setAnswers(parsed.objective);
        }
        if (parsed.subjective?.writingText) {
          attemptWriting = parsed.subjective.writingText;
          setWritingText(parsed.subjective.writingText);
        }
        if (parsed.subjective?.translationText) {
          attemptTranslation = parsed.subjective.translationText;
          setTranslationText(parsed.subjective.translationText);
        }
      } catch {
        // ignore
      }
      try {
        const parsedElim = JSON.parse(
          effectiveLatestAttempt.eliminatedJson
        ) as Record<
          string,
          string[]
        >;
        if (parsedElim) {
          attemptEliminated = parsedElim;
          setEliminated(parsedElim);
        }
      } catch {
        // ignore
      }
      if (effectiveLatestAttempt.scope === "full") {
        const reconstructedReport = gradeObjectiveSubmission(
          paper,
          attemptObjective,
          "full",
          {
            subjective: {
              writingText: attemptWriting,
              translationText: attemptTranslation,
            },
          }
        );
        latestDraftRef.current = {
          ...latestDraftRef.current,
          answers: attemptObjective,
          eliminated: attemptEliminated,
          writingText: attemptWriting,
          translationText: attemptTranslation,
        };
        const reconstructedSnapshot: SubmissionSnapshot = {
          report: reconstructedReport,
          meta: { scope: "full" },
          answers: attemptObjective,
          eliminated: attemptEliminated,
          flaggedQuestionIds: [],
          writingText: attemptWriting,
          translationText: attemptTranslation,
          elapsedSec: 0,
          skippedParts: reconstructedReport.skippedParts,
          submittedAt: effectiveLatestAttempt.submittedAt,
        };
        if (suppressInitialReviewSnapshot) {
          suppressedReviewSnapshotRef.current = reconstructedSnapshot;
        } else {
          applySnapshot(reconstructedSnapshot);
        }
      }
    }
    lastAppliedMeRevisionRef.current = meRevision;
    setAppliedMeRevision(meRevision);
    skipNextSaveRef.current = true;
    hydratedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper, allUnitIds, applySnapshot]);

  // Late-arrival merge effect: runs when /api/me/paper finishes AFTER mount
  // (or when a guest cookie is minted after an anonymous write). Strictly
  // merges without remounting or clobbering user edits made since mount.
  useEffect(() => {
    if (
      !hydratedRef.current ||
      meRevision <= 0 ||
      meRevision <= lastAppliedMeRevisionRef.current
    ) {
      return;
    }
    lastAppliedMeRevisionRef.current = meRevision;

    // Anonymous /api/me/paper empty response: keep current memory & pending key untouched
    if (!userId) {
      setAppliedMeRevision(meRevision);
      return;
    }

    const resetAt = readResetMarker();
    const effectiveLatestAttempt =
      latestAttempt && !isAttemptBeforeReset(resetAt, latestAttempt.submittedAt)
        ? latestAttempt
        : null;

    let localSnapshot: SubmissionSnapshot | null = null;
    if (submissionStorageKey) {
      if (submissionSnapshotRef.current) {
        // Persist in-memory submission snapshot now that userId has arrived
        try {
          localStorage.setItem(
            submissionStorageKey,
            JSON.stringify(submissionSnapshotRef.current)
          );
        } catch {
          // ignore quota errors
        }
      } else {
        try {
          const rawSnapshot = localStorage.getItem(submissionStorageKey);
          if (rawSnapshot) {
            const parsed = JSON.parse(rawSnapshot) as SubmissionSnapshot;
            if (
              parsed &&
              parsed.report &&
              parsed.answers &&
              !isAttemptBeforeReset(resetAt, parsed.submittedAt)
            ) {
              localSnapshot = parsed;
            }
          }
        } catch {
          // ignore malformed snapshot
        }
      }
    }

    const inMemoryDraft: DraftSource = {
      ...latestDraftRef.current,
      listeningTimes: { ...listeningTimeMapRef.current },
    };

    let pendingDraft = null as ReturnType<typeof parseDraftPayload>;
    let userScopedDraft = null as ReturnType<typeof parseDraftPayload>;
    let migratedLegacy = false;
    try {
      if (storageKey !== pendingStorageKey) {
        pendingDraft = parseDraftPayload(localStorage.getItem(pendingStorageKey));
      }
      userScopedDraft = parseDraftPayload(localStorage.getItem(storageKey));
      if (!userScopedDraft) {
        const legacyParsed = parseDraftPayload(
          localStorage.getItem(legacyStorageKey)
        );
        if (legacyParsed) {
          userScopedDraft = legacyParsed;
          migratedLegacy = true;
        }
      }
    } catch {
      // ignore storage errors
    }

    const primaryDraft = mergeDraftSources(inMemoryDraft, pendingDraft);
    let mergedDraft = mergeDraftSources(primaryDraft, userScopedDraft);

    if (localSnapshot && !hasUserEditedSinceMountRef.current) {
      mergedDraft = mergeDraftSources(mergedDraft, {
        answers: localSnapshot.answers ?? {},
        eliminated: localSnapshot.eliminated ?? {},
        flaggedQuestionIds: Array.isArray(localSnapshot.flaggedQuestionIds)
          ? localSnapshot.flaggedQuestionIds
          : [],
        readingHighlights: {},
        writingText:
          typeof localSnapshot.writingText === "string"
            ? localSnapshot.writingText
            : "",
        translationText:
          typeof localSnapshot.translationText === "string"
            ? localSnapshot.translationText
            : "",
        elapsedSec:
          typeof localSnapshot.elapsedSec === "number" &&
          localSnapshot.elapsedSec >= 0
            ? localSnapshot.elapsedSec
            : 0,
        listeningTimes: {},
      });
    }

    const normalizedServerWrongs: ReadingWrongRecord[] = initialPaperWrongs.map(
      (w) => ({
        id: w.id,
        questionId: w.questionId,
        unitId: w.unitId,
        status: w.status,
        errorTags: Array.isArray(w.errorTags)
          ? w.errorTags
          : parseErrorTags(w.errorTags),
      })
    );

    const prevWriting = latestDraftRef.current.writingText;
    const prevTranslation = latestDraftRef.current.translationText;

    const merged = mergeLateServerProgress(
      {
        answers: latestDraftRef.current.answers,
        eliminated: latestDraftRef.current.eliminated,
        flaggedQuestionIds: mergedDraft.flaggedQuestionIds,
        writingText: latestDraftRef.current.writingText,
        translationText: latestDraftRef.current.translationText,
        elapsedSec: mergedDraft.elapsedSec,
        paperAttempts: paperAttemptsRef.current,
        paperWrongs: paperWrongsRef.current,
        unresolvedWrongs: unresolvedWrongsRef.current,
        hasSubmissionSnapshot:
          submissionSnapshotRef.current !== null || localSnapshot !== null,
        hasUserEditedSinceMount: hasUserEditedSinceMountRef.current,
      },
      {
        attempts: initialPaperAttempts,
        latestAttempt: effectiveLatestAttempt,
        paperWrongs: normalizedServerWrongs,
        wrongQuestionIds: initialUnresolvedWrongs.map((w) => w.questionId),
      },
      {
        paper,
        localDraft: mergedDraft,
      }
    );

    const finalDraftToPersist: DraftSource = {
      ...mergedDraft,
      answers: merged.answers,
      eliminated: merged.eliminated,
      writingText: merged.writingText,
      translationText: merged.translationText,
    };

    try {
      if (
        hasMeaningfulDraftContent(finalDraftToPersist) ||
        userScopedDraft !== null ||
        pendingDraft !== null
      ) {
        localStorage.setItem(
          storageKey,
          JSON.stringify(buildDraftPayload(finalDraftToPersist))
        );
      }
      if (storageKey !== pendingStorageKey) {
        localStorage.removeItem(pendingStorageKey);
      }
      if (migratedLegacy) {
        localStorage.removeItem(legacyStorageKey);
      }
    } catch {
      // ignore storage errors
    }

    setPaperAttempts(merged.paperAttempts);
    setPaperWrongs(merged.paperWrongs);
    setUnresolvedWrongs(merged.unresolvedWrongs);
    setAnswers(merged.answers);
    setEliminated(merged.eliminated);
    setFlaggedQuestionIds(mergedDraft.flaggedQuestionIds);
    if (Object.keys(mergedDraft.readingHighlights).length > 0) {
      setReadingHighlights(mergedDraft.readingHighlights);
    }
    setWritingText(merged.writingText);
    setTranslationText(merged.translationText);
    setElapsedSec(mergedDraft.elapsedSec);

    latestDraftRef.current = {
      answers: merged.answers,
      eliminated: merged.eliminated,
      flaggedQuestionIds: mergedDraft.flaggedQuestionIds,
      readingHighlights:
        Object.keys(mergedDraft.readingHighlights).length > 0
          ? mergedDraft.readingHighlights
          : latestDraftRef.current.readingHighlights,
      writingText: merged.writingText,
      translationText: merged.translationText,
      elapsedSec: mergedDraft.elapsedSec,
    };

    const prevListeningJson = JSON.stringify(listeningTimeMapRef.current);
    const nextListeningJson = JSON.stringify(mergedDraft.listeningTimes);
    if (
      Object.keys(mergedDraft.listeningTimes).length > 0 &&
      prevListeningJson !== nextListeningJson
    ) {
      listeningTimeMapRef.current = { ...mergedDraft.listeningTimes };
      setDraftVersion((v) => v + 1);
    }

    const restoredFromDraft = hasRestoredSubjectiveDraft(userScopedDraft);
    const writingNewlyRestored =
      prevWriting.trim().length === 0 &&
      (restoredFromDraft.writing || merged.writingText.trim().length > 0);
    const translationNewlyRestored =
      prevTranslation.trim().length === 0 &&
      (restoredFromDraft.translation ||
        merged.translationText.trim().length > 0);
    if (writingNewlyRestored || translationNewlyRestored) {
      setRestoredDraft((prev) => ({
        writing: prev.writing || writingNewlyRestored,
        translation: prev.translation || translationNewlyRestored,
      }));
    }

    const mergedUnitWrongCount = activeUnitId
      ? merged.unresolvedWrongs.filter((w) => w.unitId === activeUnitId).length
      : 0;
    const suppressLateSnapshot = shouldSuppressReviewSnapshot({
      studyMode,
      urlMode: pendingUrlModeRef.current,
      meSettled: true,
      userChangedMode: userChangedModeRef.current,
      unresolvedWrongCount: mergedUnitWrongCount,
    });

    if (
      localSnapshot &&
      !hasUserEditedSinceMountRef.current &&
      !submissionSnapshotRef.current
    ) {
      if (suppressLateSnapshot) {
        if (localSnapshot.meta.scope === "full") {
          suppressedReviewSnapshotRef.current = localSnapshot;
        }
      } else {
        applySnapshot(localSnapshot);
      }
    } else if (merged.shouldApplySnapshot && merged.snapshot) {
      if (suppressLateSnapshot) {
        if (merged.snapshot.meta.scope === "full") {
          suppressedReviewSnapshotRef.current = merged.snapshot;
        }
      } else {
        applySnapshot(merged.snapshot);
      }
    }

    skipNextSaveRef.current = true;
    setAppliedMeRevision(meRevision);
  }, [
    meRevision,
    userId,
    storageKey,
    pendingStorageKey,
    submissionStorageKey,
    legacyStorageKey,
    readResetMarker,
    paper,
    latestAttempt,
    initialPaperAttempts,
    initialPaperWrongs,
    initialUnresolvedWrongs,
    studyMode,
    activeUnitId,
    applySnapshot,
  ]);

  // Persist draft locally only AFTER hydration completes
  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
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

  // Flush draft (including latest listeningTimes) on pagehide, visibilitychange (iOS Safari), and beforeunload
  useEffect(() => {
    const onPageHide = () => {
      saveDraftNow();
    };
    const onVisibilityChange = () => {
      if (
        document.visibilityState === "hidden" ||
        shouldFlushOnVisibility(document.visibilityState)
      ) {
        saveDraftNow();
      }
    };
    const onBeforeUnload = () => {
      saveDraftNow();
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [saveDraftNow]);

  // The workspace clock. Study / wrong modes count up (pausable); exam mode
  // counts toward the paper's suggested time and only starts after the exam
  // intro card is dismissed. A submitted paper is frozen (#39).
  useEffect(() => {
    if (studyMode === "analysis" || studyMode === "reading") return;
    if (reviewMode) return;
    if (studyMode === "exam" && !examIntroDismissed) return;
    if (studyMode !== "exam" && timerPaused) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [studyMode, reviewMode, examIntroDismissed, timerPaused]);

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

  // Issue #38: selecting an answer focuses that question, lifts an eliminated
  // option, supports clearing with an empty key, and blocks reusing a word-bank
  // letter across two blanks of the same unit.
  const handleSelectAnswer = useCallback(
    (questionId: string, key: string) => {
      const meta = questionMetaById.get(questionId);
      if (key && meta?.isBankedCloze) {
        const duplicate = Object.entries(answersRef.current).find(
          ([otherId, otherKey]) =>
            otherId !== questionId &&
            otherKey === key &&
            questionMetaById.get(otherId)?.unitId === meta.unitId
        );
        if (duplicate) {
          const dupMeta = questionMetaById.get(duplicate[0]);
          showToast(
            `字母 ${key} 已被第 ${dupMeta?.number ?? "?"} 题使用，选词填空每个字母只能使用一次。`
          );
          if (typeof window !== "undefined") {
            window.setTimeout(() => {
              setFocusedQuestionId(duplicate[0]);
            }, 0);
          }
          return;
        }
      }

      hasUserEditedSinceMountRef.current = true;
      setFocusedQuestionId(questionId);
      if (key) {
        setEliminated((prev) => {
          const current = prev[questionId];
          if (!current || !current.includes(key)) return prev;
          return {
            ...prev,
            [questionId]: current.filter((option) => option !== key),
          };
        });
      }
      setAnswers((prev) => {
        if (key) return { ...prev, [questionId]: key };
        if (!(questionId in prev)) return prev;
        const next = { ...prev };
        delete next[questionId];
        return next;
      });
    },
    [questionMetaById, showToast]
  );

  const handleSelectWrongAnswer = useCallback(
    (questionId: string, key: string) => {
      setFocusedQuestionId(questionId);
      // #38: choosing an eliminated option always un-eliminates it.
      if (key) {
        setEliminated((prev) => {
          const current = prev[questionId];
          if (!current || !current.includes(key)) return prev;
          return {
            ...prev,
            [questionId]: current.filter((option) => option !== key),
          };
        });
      }
      setWrongModeAnswers((prev) => ({ ...prev, [questionId]: key }));
    },
    []
  );

  const handleToggleEliminate = useCallback(
    (questionId: string, key: string) => {
      hasUserEditedSinceMountRef.current = true;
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
    hasUserEditedSinceMountRef.current = true;
    setFlaggedQuestionIds((prev) =>
      prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId]
    );
  }, []);

  const handleWritingTextChange = useCallback((nextText: string) => {
    hasUserEditedSinceMountRef.current = true;
    latestDraftRef.current.writingText = nextText;
    setWritingText(nextText);
  }, []);

  const handleTranslationTextChange = useCallback((nextText: string) => {
    hasUserEditedSinceMountRef.current = true;
    latestDraftRef.current.translationText = nextText;
    setTranslationText(nextText);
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
      hasUserEditedSinceMountRef.current = true;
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
    hasUserEditedSinceMountRef.current = true;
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
        if (!userIdRef.current) {
          onIdentityMaybeChangedRef.current?.();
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

  const resetWrongReviewGate = useCallback(() => {
    setViewedWrongReviewIds([]);
    setWrongReviewGateDismissed(false);
    setWrongReviewGateHintOpen(false);
    setScrollToReviewRequest(null);
    pendingWrongGateActionRef.current = null;
  }, []);

  const guardWrongReviewExit = useCallback((action: () => void): boolean => {
    const state = wrongReviewGateStateRef.current;
    if (!state.active) {
      action();
      return true;
    }
    const gate = resolveWrongReviewGate({
      rewrongIds: state.rewrongIds,
      viewedIds: state.viewedIds,
      dismissed: state.dismissed,
    });
    if (gate.allow) {
      action();
      return true;
    }
    pendingWrongGateActionRef.current = action;
    setWrongReviewGateHintOpen(true);
    return false;
  }, []);

  const handleMarkWrongReviewViewed = useCallback((questionId: string) => {
    const state = wrongReviewGateStateRef.current;
    if (!state.active || !state.rewrongIds.includes(questionId)) return;
    setViewedWrongReviewIds((prev) => {
      if (prev.includes(questionId)) return prev;
      const next = [...prev, questionId];
      const gate = resolveWrongReviewGate({
        rewrongIds: state.rewrongIds,
        viewedIds: next,
        dismissed: state.dismissed,
      });
      if (gate.allow) {
        setWrongReviewGateHintOpen(false);
        pendingWrongGateActionRef.current = null;
      }
      return next;
    });
  }, []);

  const handleBeforeWrongReviewNavigate = useCallback(
    (
      fromQuestionId: string,
      toQuestionId: string,
      orderedQuestionIds: string[],
      proceed: () => void
    ) => {
      const state = wrongReviewGateStateRef.current;
      if (!state.active || state.dismissed) {
        proceed();
        return;
      }
      const gate = resolveWrongReviewGate({
        rewrongIds: state.rewrongIds,
        viewedIds: state.viewedIds,
        dismissed: state.dismissed,
      });
      if (gate.allow) {
        proceed();
        return;
      }
      const unviewedSet = new Set(gate.unviewedIds);
      const fromIdx = orderedQuestionIds.indexOf(fromQuestionId);
      const toIdx = orderedQuestionIds.indexOf(toQuestionId);
      let touchesUnviewed = unviewedSet.has(fromQuestionId);
      if (!touchesUnviewed && fromIdx >= 0 && toIdx >= 0) {
        const lo = Math.min(fromIdx, toIdx);
        const hi = Math.max(fromIdx, toIdx);
        for (let i = lo; i <= hi; i += 1) {
          if (i !== toIdx && unviewedSet.has(orderedQuestionIds[i])) {
            touchesUnviewed = true;
            break;
          }
        }
      }
      if (!touchesUnviewed) {
        proceed();
        return;
      }
      pendingWrongGateActionRef.current = proceed;
      setWrongReviewGateHintOpen(true);
    },
    []
  );

  // Clean up a previously submitted wrong-mode session when leaving that unit/mode
  const cleanupSubmittedWrongSession = useCallback(
    (unitId: string) => {
      resetWrongReviewGate();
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
    [resetWrongReviewGate, wrongSubmittedUnits, wrongSessionIds]
  );

  const performSwitchUnitOrPart = (
    nextPart: ActivePartKey,
    nextUnitId: string
  ) => {
    // During active exam continuous playback, switching between listening units
    // enters manual pre-read browsing without stopping the audio.
    if (examSessionActive && nextPart === "listening") {
      setActivePart("listening");
      setActiveUnitId(nextUnitId);
      setSelectedWord(null);
      setFocusedQuestionId(null);
      setModeMenuOpen(false);
      setExamManualBrowsing(nextUnitId !== examPlayingUnitIdRef.current);
      syncUrlLocation("listening", nextUnitId);
      return;
    }

    if (nextUnitId !== activeUnitId) {
      cleanupSubmittedWrongSession(activeUnitId);
    }
    pendingUrlModeRef.current = null;
    saveDraftNow();
    setActivePart(nextPart);
    setActiveUnitId(nextUnitId);
    setSelectedWord(null);
    setFocusedQuestionId(null);
    setModeMenuOpen(false);
    const decision = readModeDecisionFromStorage(nextUnitId);
    const nextMode: StudyMode =
      decision.examNeedsSkipConfirm && studyMode !== "exam"
        ? "study"
        : decision.mode;
    if (
      studyMode === "wrong" &&
      nextMode !== "wrong" &&
      suppressedReviewSnapshotRef.current
    ) {
      const suppressed = suppressedReviewSnapshotRef.current;
      suppressedReviewSnapshotRef.current = null;
      if (!submissionSnapshotRef.current) {
        applySnapshot(suppressed);
      }
    }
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

  const switchUnitOrPart = (nextPart: ActivePartKey, nextUnitId: string) => {
    if (examSessionActive && nextPart !== "listening") {
      setConfirmState({
        title: "中断模考听力连播？",
        description:
          "全真模考听力正在连续播放中，离开听力模块将中断本次模考连播，但作答与计时都会保留。",
        confirmLabel: "确认离开",
        tone: "danger",
        onConfirm: () => {
          setConfirmState(null);
          resetExamContinuousSession();
          performSwitchUnitOrPart(nextPart, nextUnitId);
        },
      });
      return;
    }
    if (nextUnitId !== activeUnitId) {
      guardWrongReviewExit(() => performSwitchUnitOrPart(nextPart, nextUnitId));
      return;
    }
    performSwitchUnitOrPart(nextPart, nextUnitId);
  };

  const switchPart = (part: ActivePartKey) => {
    if (
      stagedMockActive &&
      studyMode === "exam" &&
      !reviewMode &&
      activeMockStage &&
      !activeMockStage.allowedParts.includes(part)
    ) {
      showToast(
        `当前处于「${activeMockStage.label}」限时阶段，完成本阶段或点击「进入下一阶段」后解锁其他模块。`
      );
      return;
    }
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
      if (
        studyMode === "wrong" &&
        nextMode !== "wrong" &&
        suppressedReviewSnapshotRef.current
      ) {
        const suppressed = suppressedReviewSnapshotRef.current;
        suppressedReviewSnapshotRef.current = null;
        if (!submissionSnapshotRef.current) {
          applySnapshot(suppressed);
        }
      }
      setStudyMode(nextMode);
      setSelectedWord(null);
      if (nextMode === "exam") {
        setExamIntroDismissed(false);
        timeoutHandledRef.current = false;
        setReadingOnlyView(false);
      }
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
      applySnapshot,
      paper.id,
      syncUrlLocation,
      activePart,
    ]
  );

  const performModeChange = (nextMode: StudyMode) => {
    if (nextMode !== "exam") {
      resetExamContinuousSession();
    }

    if (
      nextMode === "exam" &&
      (isReadingOnlyPaper || !hasPlayableListeningAudio)
    ) {
      examSkipDismissedRef.current = false;
      setExamSkipDialog(buildExamSkipDialog());
      return;
    }

    applyModeChange(nextMode, nextMode === "exam" ? [] : undefined);
  };

  const handleModeChange = (nextMode: StudyMode) => {
    userChangedModeRef.current = true;
    pendingUrlModeRef.current = null;
    if (nextMode === "wrong" && currentUnitWrongIds.length === 0) {
      return;
    }
    setModeMenuOpen(false);
    if (nextMode === studyMode) return;
    if (nextMode === "exam") {
      examSkipDismissedRef.current = false;
    }

    if (examSessionActive && nextMode !== "exam") {
      setConfirmState({
        title: "切换学习模式？",
        description:
          "全真模考听力正在连续播放中，切换学习模式将中断本次模考连播，但作答与计时都会保留，可随时回来继续。",
        confirmLabel: "确认切换",
        tone: "danger",
        onConfirm: () => {
          setConfirmState(null);
          resetExamContinuousSession();
          performModeChange(nextMode);
        },
      });
      return;
    }

    if (studyMode === "wrong") {
      guardWrongReviewExit(() => performModeChange(nextMode));
      return;
    }

    performModeChange(nextMode);
  };

  const handleReadListeningTranscript = useCallback(() => {
    const firstListeningUnitId =
      paper.parts.listening?.units[0]?.id ?? activeUnitId;
    if (!firstListeningUnitId) return;

    const executeReadTranscript = () => {
      if (examSessionActive) {
        resetExamContinuousSession();
      }
      setModeMenuOpen(false);
      setSelectedWord(null);
      setFocusedQuestionId(null);
      setActivePart("listening");
      setActiveUnitId(firstListeningUnitId);
      if (studyMode === "exam" || studyMode === "wrong") {
        if (studyMode === "wrong") {
          resetWrongReviewGate();
        }
        setStudyMode("study");
        setSkippedParts([]);
        if (studyMode === "wrong" && suppressedReviewSnapshotRef.current) {
          const suppressed = suppressedReviewSnapshotRef.current;
          suppressedReviewSnapshotRef.current = null;
          if (!submissionSnapshotRef.current) {
            applySnapshot(suppressed);
          }
        }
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
    };

    if (studyMode === "wrong") {
      guardWrongReviewExit(executeReadTranscript);
      return;
    }
    executeReadTranscript();
  }, [
    paper.parts.listening?.units,
    paper.id,
    activeUnitId,
    examSessionActive,
    resetExamContinuousSession,
    resetWrongReviewGate,
    guardWrongReviewExit,
    studyMode,
    applySnapshot,
    syncUrlLocation,
  ]);

  const handleSkipListeningExam = useCallback(() => {
    setExamSkipDialog({
      kind: "skip_listening",
      title: "确认跳过听力部分？",
      description:
        "跳过后本次模考将仅测阅读部分，成绩报告中的估分仅覆盖阅读，并立即跳转至阅读模块。",
      confirmLabel: "确认跳过听力",
    });
  }, []);

  const performJumpToQuestion = (q: FlatNavQuestion) => {
    if (q.unitId !== activeUnitId) {
      cleanupSubmittedWrongSession(activeUnitId);
      saveDraftNow();
      const decision = readModeDecisionFromStorage(q.unitId);
      const nextMode: StudyMode =
        decision.examNeedsSkipConfirm && studyMode !== "exam"
          ? "study"
          : decision.mode;
      if (
        studyMode === "wrong" &&
        nextMode !== "wrong" &&
        suppressedReviewSnapshotRef.current
      ) {
        const suppressed = suppressedReviewSnapshotRef.current;
        suppressedReviewSnapshotRef.current = null;
        if (!submissionSnapshotRef.current) {
          applySnapshot(suppressed);
        }
      }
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
    syncUrlLocation(q.part, q.unitId);
  };

  const jumpToQuestion = (q: FlatNavQuestion) => {
    if (examSessionActive) {
      if (q.part === "listening") {
        setActivePart("listening");
        setActiveUnitId(q.unitId);
        setFocusedQuestionId(q.id);
        setSelectedWord(null);
        setSheetOpen(false);
        setExamManualBrowsing(q.unitId !== examPlayingUnitIdRef.current);
        syncUrlLocation("listening", q.unitId);
        return;
      }
      setConfirmState({
        title: "中断模考听力连播？",
        description:
          "全真模考听力正在连续播放中，跳转到非听力题目将中断本次模考连播，但作答与计时都会保留。",
        confirmLabel: "确认跳转",
        tone: "danger",
        onConfirm: () => {
          setConfirmState(null);
          resetExamContinuousSession();
          performJumpToQuestion(q);
        },
      });
      return;
    }
    if (q.unitId !== activeUnitId) {
      guardWrongReviewExit(() => performJumpToQuestion(q));
      return;
    }
    performJumpToQuestion(q);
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

  const inWrongRetest = isWrongRetestState(
    studyMode,
    Boolean(wrongSubmittedUnits[activeUnitId])
  );
  const rewrongQuestionIds = useMemo(() => {
    if (!inWrongRetest) return [];
    return collectRewrongQuestionIds(wrongQuestionsForUnit, wrongModeAnswers);
  }, [inWrongRetest, wrongQuestionsForUnit, wrongModeAnswers]);

  const wrongReviewGateResult = useMemo(
    () =>
      inWrongRetest
        ? resolveWrongReviewGate({
            rewrongIds: rewrongQuestionIds,
            viewedIds: viewedWrongReviewIds,
            dismissed: wrongReviewGateDismissed,
          })
        : { allow: true, unviewedIds: [], firstUnviewedId: null },
    [
      inWrongRetest,
      rewrongQuestionIds,
      viewedWrongReviewIds,
      wrongReviewGateDismissed,
    ]
  );

  wrongReviewGateStateRef.current = {
    active: inWrongRetest,
    rewrongIds: rewrongQuestionIds,
    viewedIds: viewedWrongReviewIds,
    dismissed: wrongReviewGateDismissed,
  };

  const handleGoToUnviewedWrongReview = useCallback(() => {
    const firstId = wrongReviewGateResult.firstUnviewedId;
    setWrongReviewGateHintOpen(false);
    pendingWrongGateActionRef.current = null;
    if (!firstId) return;
    setFocusedQuestionId(firstId);
    setScrollToReviewRequest({ questionId: firstId, nonce: Date.now() });
  }, [wrongReviewGateResult.firstUnviewedId]);

  const handleDismissWrongReviewGate = useCallback(() => {
    setWrongReviewGateDismissed(true);
    setWrongReviewGateHintOpen(false);
    const pending = pendingWrongGateActionRef.current;
    pendingWrongGateActionRef.current = null;
    wrongReviewGateStateRef.current = {
      ...wrongReviewGateStateRef.current,
      dismissed: true,
    };
    pending?.();
  }, []);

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

  type OpenSubmitSheetOptions = {
    overrideSkippedParts?: SkippablePaperPart[];
    notice?: string | null;
  };

  /**
   * P0-A / P1-D: builds the submit pre-check sheet. Empty papers open in a
   * blocking warning state instead of firing a request (#33); skipped
   * listening and missing modules are recorded honestly (#35).
   */
  const buildSubmitSheet = (
    scope: SubmitScope,
    options?: OpenSubmitSheetOptions
  ): SubmitSheetState | null => {
    const unit = activeObjectiveUnit;
    if (scope === "unit" && !unit) return null;

    const hasSubjectiveText = Boolean(
      writingText.trim() || translationText.trim()
    );

    const baseSkipped: SkippablePaperPart[] =
      scope === "unit"
        ? []
        : options?.overrideSkippedParts ??
          (skippedParts.length > 0
            ? skippedParts
            : isReadingOnlyPaper && studyMode === "exam"
              ? ["listening"]
              : []);
    const pendingSkippedParts = Array.from(
      new Set<SkippablePaperPart>(baseSkipped)
    );

    const listeningFlat = allObjectiveQuestions.filter(
      (q) => q.part === "listening"
    );
    const readingFlat = allObjectiveQuestions.filter(
      (q) => q.part === "reading"
    );
    const answeredListening = listeningFlat.filter((q) =>
      Boolean(answers[q.id])
    ).length;

    let notice = options?.notice ?? null;
    if (
      scope === "full" &&
      studyMode === "exam" &&
      listeningFlat.length > 0 &&
      answeredListening === 0 &&
      !pendingSkippedParts.includes("listening")
    ) {
      pendingSkippedParts.push("listening");
      notice =
        notice ??
        "你在考试模式下尚未作答任何听力题，本次将按「跳过听力」交卷，估分仅按阅读口径折算。若想补答听力，可先点「稍后交卷」。";
    }
    if (
      scope === "full" &&
      examSessionActive &&
      !pendingSkippedParts.includes("listening")
    ) {
      notice =
        notice ??
        "听力连播仍在进行中，交卷后会立即中断播放并进入复盘解析。";
    }

    const scopeValue = scope === "unit" && unit ? unit.id : "full";
    const unitPart: "listening" | "reading" = activeListeningUnit
      ? "listening"
      : "reading";
    const scopeQuestions = scope === "unit" ? currentUnitQuestions : [];
    const scopeLabel =
      scope === "unit" && unit
        ? `${unit.sectionLabel} · ${unit.title}`
        : "整卷";

    const flaggedIn = (questions: FlatNavQuestion[]) =>
      questions.filter((q) => flaggedSet.has(q.id)).length;
    const unansweredIn = (questions: FlatNavQuestion[]) =>
      questions
        .filter((q) => !answers[q.id])
        .map<SubmitSheetQuestionRef>((q) => ({
          questionId: q.id,
          number: q.number,
          part: q.part,
          unitId: q.unitId,
        }));

    const objectiveRow = (
      part: "listening" | "reading",
      label: string,
      questions: FlatNavQuestion[]
    ): SubmitSheetPartRow => ({
      part,
      label,
      present: questions.length > 0,
      answered: questions.filter((q) => Boolean(answers[q.id])).length,
      total: questions.length,
      flagged: flaggedIn(questions),
      subjective: false,
      unanswered: unansweredIn(questions),
      subjectiveEmpty: false,
    });

    const rows: SubmitSheetPartRow[] =
      scope === "unit" && unit
        ? [
            {
              part: unitPart,
              label: scopeLabel,
              present: true,
              answered: scopeQuestions.filter((q) => Boolean(answers[q.id]))
                .length,
              total: scopeQuestions.length,
              flagged: flaggedIn(scopeQuestions),
              subjective: false,
              unanswered: unansweredIn(scopeQuestions),
              subjectiveEmpty: false,
            },
          ]
        : [
            {
              part: "writing",
              label: "写作",
              present: Boolean(paper.parts.writing),
              answered: writingText.trim() ? 1 : 0,
              total: 1,
              flagged: 0,
              subjective: true,
              unanswered: [],
              subjectiveEmpty:
                Boolean(paper.parts.writing) && !writingText.trim(),
            },
            objectiveRow("listening", "听力", listeningFlat),
            objectiveRow("reading", "阅读", readingFlat),
            {
              part: "translation",
              label: "翻译",
              present: Boolean(paper.parts.translation),
              answered: translationText.trim() ? 1 : 0,
              total: 1,
              flagged: 0,
              subjective: true,
              unanswered: [],
              subjectiveEmpty:
                Boolean(paper.parts.translation) && !translationText.trim(),
            },
          ];

    const estimateRaw = estimateObjectiveAnswers(paper, answers, scopeValue, {
      skippedParts: pendingSkippedParts,
    });
    const estimate: SubmitSheetEstimate = {
      answeredCount: estimateRaw.answeredCount,
      objectiveTotal: estimateRaw.objectiveTotal,
      objectiveMaxScore:
        scope === "unit"
          ? estimateRaw.scopeMaxScore
          : estimateRaw.objectiveMaxScore,
      answeredMaxScore: estimateRaw.answeredMaxScore,
      realMaxScore: estimateRaw.realMaxScore,
      missingParts: estimateRaw.missingParts,
      missingWritingTranslation:
        estimateRaw.missingParts.includes("writing") ||
        estimateRaw.missingParts.includes("translation"),
    };

    const blockedEmpty =
      estimateRaw.answeredCount === 0 &&
      (scope === "unit" || !hasSubjectiveText);

    return {
      scope,
      scopeValue,
      scopeLabel,
      rows,
      estimate,
      answeredCount: estimateRaw.answeredCount,
      objectiveTotal: estimateRaw.objectiveTotal,
      flaggedCount:
        scope === "unit" ? flaggedIn(scopeQuestions) : flaggedCount,
      blockedEmpty,
      notice,
      pendingSkippedParts,
      errorMessage: null,
    };
  };

  const openSubmitSheet = (
    scope: SubmitScope,
    options?: OpenSubmitSheetOptions
  ) => {
    if (submitLockRef.current || submittingScope !== null) return;
    const sheet = buildSubmitSheet(scope, options);
    if (!sheet) {
      showToast("当前没有可提交的篇目，请刷新页面后重试。");
      return;
    }
    setSubmitSheet(sheet);
    setExamSkipDialog(null);
    setSheetOpen(false);
    setModeMenuOpen(false);
    if (sheet.blockedEmpty) {
      showToast(
        scope === "full"
          ? "还没有作答任何题目，请至少作答 1 题后再交卷。"
          : "本篇还没有作答任何题目，请至少作答 1 题后再交卷。"
      );
    }
  };

  const executeSubmit = async (sheet: SubmitSheetState) => {
    if (sheet.blockedEmpty || submitLockRef.current || submittingScope !== null) {
      return;
    }
    submitLockRef.current = true;
    saveDraftNow();
    setSubmitSheet((prev) => (prev ? { ...prev, errorMessage: null } : prev));
    setSubmittingScope(sheet.scope);
    try {
      const res = await fetch("/api/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: paper.id,
          scope: sheet.scopeValue,
          mode: studyMode === "exam" ? "exam" : "practice",
          answers,
          eliminated,
          subjective: { writingText, translationText },
          skippedParts: sheet.pendingSkippedParts,
          durationSec: elapsedSec,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        report?: ScoreReport;
        error?: string;
        deduplicated?: boolean;
        submittedAt?: string;
      } | null;
      if (!res.ok || !json?.report) {
        const message =
          json?.error ?? `交卷失败（HTTP ${res.status}），请稍后重试。`;
        setSubmitSheet((prev) =>
          prev
            ? { ...prev, errorMessage: message }
            : { ...sheet, errorMessage: message }
        );
        showToast(message);
        return;
      }

      const report = json.report;
      const isUnit = sheet.scope === "unit";
      setScoreReport(report);
      setLastSubmitMeta({
        scope: sheet.scope,
        unitLabel: isUnit ? sheet.scopeLabel : undefined,
      });
      if (sheet.scope === "full") {
        setSkippedParts(report.skippedParts);
      }

      if (isUnit) {
        setSubmittedUnits((prev) => ({ ...prev, [sheet.scopeValue]: true }));
      } else {
        setSubmittedUnits((prev) => {
          const next = { ...prev };
          for (const id of allUnitIds) next[id] = true;
          return next;
        });
        resetExamContinuousSession();
      }

      const snapshot: SubmissionSnapshot = {
        report,
        meta: {
          scope: sheet.scope,
          unitId: isUnit ? sheet.scopeValue : undefined,
          unitLabel: isUnit ? sheet.scopeLabel : undefined,
        },
        answers,
        eliminated,
        flaggedQuestionIds,
        writingText,
        translationText,
        elapsedSec,
        skippedParts: sheet.scope === "full" ? report.skippedParts : [],
        submittedAt: json.submittedAt ?? new Date().toISOString(),
      };
      suppressedReviewSnapshotRef.current = null;
      setSubmissionSnapshot(snapshot);
      if (submissionStorageKey) {
        try {
          localStorage.setItem(submissionStorageKey, JSON.stringify(snapshot));
        } catch {
          // ignore quota errors
        }
      }
      try {
        localStorage.removeItem(resetMarkerKey);
        if (resetMarkerKey !== pendingResetMarkerKey) {
          localStorage.removeItem(pendingResetMarkerKey);
        }
      } catch {
        // ignore storage errors
      }

      setSubmitSheet(null);
      setSheetOpen(false);
      await refreshPaperTracking().catch(() => {});
      if (!userIdRef.current) {
        onIdentityMaybeChangedRef.current?.();
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      showToast(
        json.deduplicated
          ? "已判分：与最近一次提交完全一致，记录已合并，不会重复计入成绩。"
          : isUnit
            ? "本篇已提交判分。"
            : "整卷已交卷判分，可查看成绩与解析。"
      );
    } catch {
      const message =
        "网络异常，提交未完成。你的作答已保存在本机，请检查网络后重试。";
      setSubmitSheet((prev) =>
        prev
          ? { ...prev, errorMessage: message }
          : { ...sheet, errorMessage: message }
      );
      showToast(message);
    } finally {
      submitLockRef.current = false;
      setSubmittingScope(null);
    }
  };

  const buildSubmitSheetRef = useRef(buildSubmitSheet);
  buildSubmitSheetRef.current = buildSubmitSheet;
  const openSubmitSheetRef = useRef(openSubmitSheet);
  openSubmitSheetRef.current = openSubmitSheet;
  const executeSubmitRef = useRef(executeSubmit);
  executeSubmitRef.current = executeSubmit;

  // P0-B: the exam countdown reaching zero opens the submit sheet, and only
  // submits automatically when the user opted in via timer settings.
  useEffect(() => {
    if (studyMode !== "exam" || reviewMode) return;
    if (!examIntroDismissed) return;
    if (suggestedTotalSec <= 0) return;
    if (elapsedSec < suggestedTotalSec) return;
    if (timeoutHandledRef.current) return;
    timeoutHandledRef.current = true;
    const sheet = buildSubmitSheetRef.current("full", {
      notice:
        "考试时间已到。请核对下方各模块作答情况；未作答题目按 0 分计入估分。",
    });
    if (!sheet) return;
    if (timerSettings.examAutoSubmit && !sheet.blockedEmpty) {
      void executeSubmitRef.current(sheet);
      return;
    }
    setSubmitSheet(sheet);
    setSheetOpen(false);
    showToast(
      sheet.blockedEmpty
        ? "考试时间已到，但还没有作答任何题目，请先作答再交卷。"
        : "考试时间已到，请确认后交卷。"
    );
  }, [
    studyMode,
    reviewMode,
    examIntroDismissed,
    elapsedSec,
    suggestedTotalSec,
    timerSettings.examAutoSubmit,
    showToast,
  ]);

  const handleExamAllAudioFinished = useCallback(() => {
    setExamSessionActive(false);
    setExamAudioFinished(true);
    setExamManualBrowsing(false);
    openSubmitSheetRef.current("full", {
      notice:
        "整卷听力已播放完毕，请核对各模块作答情况后再交卷；交卷后自动判分并进入复盘解析。",
    });
  }, []);

  const handleExamForceSubmit = useCallback(() => {
    openSubmitSheetRef.current("full", {
      notice:
        "你选择了放弃继续听音并立即交卷。交卷后会中断听力播放、立即判分并解锁完整原文与解析。",
    });
  }, []);

  const performWrongSubmit = async () => {
    if (wrongSubmitLockRef.current || submittingScope !== null) return;
    if (!activeObjectiveUnit || wrongQuestionsForUnit.length === 0) return;

    const scopedWrongAnswers: Record<string, string> = {};
    for (const q of wrongQuestionsForUnit) {
      const val = wrongModeAnswers[q.id]?.trim();
      if (val) scopedWrongAnswers[q.id] = val;
    }
    if (Object.keys(scopedWrongAnswers).length === 0) return;

    const snapshotIds = wrongQuestionsForUnit.map((q) => q.id);
    wrongSubmitLockRef.current = true;
    saveDraftNow();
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
      const json = (await res.json().catch(() => null)) as {
        report?: ScoreReport;
        error?: string;
      } | null;
      if (!res.ok || !json?.report) {
        showToast(
          json?.error ?? `错题重考提交失败（HTTP ${res.status}），请稍后重试。`
        );
        return;
      }

      const retestCorrect = wrongQuestionsForUnit.filter(
        (q) =>
          scopedWrongAnswers[q.id]?.trim().toUpperCase() ===
          q.answer.trim().toUpperCase()
      ).length;

      suppressedReviewSnapshotRef.current = null;
      resetWrongReviewGate();
      setWrongSubmitNonce((n) => n + 1);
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
      if (!userIdRef.current) {
        onIdentityMaybeChangedRef.current?.();
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      showToast("错题重考已判分，结果已同步到错题本。");
    } catch {
      showToast("网络异常，错题重考提交未完成，请稍后重试。");
    } finally {
      wrongSubmitLockRef.current = false;
      setSubmittingScope(null);
    }
  };

  const handleWrongSubmit = () => {
    if (!activeObjectiveUnit || wrongQuestionsForUnit.length === 0) return;

    const answeredInWrong = wrongQuestionsForUnit.filter((q) =>
      Boolean(wrongModeAnswers[q.id]?.trim())
    ).length;
    if (answeredInWrong === 0) {
      showToast("请至少作答 1 道错题后再提交重考。");
      return;
    }
    if (answeredInWrong < wrongQuestionsForUnit.length) {
      setConfirmState({
        title: "提交错题重考判分？",
        description: `本篇待攻克错题共 ${wrongQuestionsForUnit.length} 题，已作答 ${answeredInWrong} 题。未作答题目将保持待攻克状态。`,
        confirmLabel: "提交判分",
        onConfirm: () => {
          setConfirmState(null);
          void performWrongSubmit();
        },
      });
      return;
    }
    void performWrongSubmit();
  };

  const handleRetryRemainingWrongs = () => {
    guardWrongReviewExit(() => {
      cleanupSubmittedWrongSession(activeUnitId);
      setScoreReport(null);
      setLastSubmitMeta(null);
    });
  };

  const performReset = () => {
    suppressedReviewSnapshotRef.current = null;
    resetWrongReviewGate();
    hasUserEditedSinceMountRef.current = true;
    setAnswers({});
    setEliminated({});
    setFlaggedQuestionIds([]);
    setReadingHighlights({});
    setWritingText("");
    setTranslationText("");
    setRestoredDraft({ writing: false, translation: false });
    setWrongModeAnswers({});
    setSubmittedUnits({});
    setWrongSubmittedUnits({});
    setWrongSessionIds({});
    setScoreReport(null);
    setLastSubmitMeta(null);
    setElapsedSec(0);
    setSkippedParts([]);
    setExamSkipDialog(null);
    setSubmissionSnapshot(null);
    submissionSnapshotRef.current = null;
    setExamAudioFinished(false);
    setExamIntroDismissed(false);
    setTimerPaused(false);
    setDirectoryFilter("all");
    timeoutHandledRef.current = false;
    listeningTimeMapRef.current = {};
    resetExamContinuousSession();
    setStudyMode("study");
    setSheetOpen(false);
    setModeMenuOpen(false);
    try {
      localStorage.setItem(resetMarkerKey, new Date().toISOString());
      if (resetMarkerKey !== pendingResetMarkerKey) {
        localStorage.removeItem(pendingResetMarkerKey);
      }
    } catch {
      // ignore storage errors
    }
    if (storageKey) {
      try {
        // Write an empty draft (instead of deleting) so the hydration effect
        // stops resurrecting the old answers from history.
        localStorage.setItem(storageKey, JSON.stringify(emptyDraftPayload()));
        if (storageKey !== pendingStorageKey) {
          localStorage.removeItem(pendingStorageKey);
        }
      } catch {
        // ignore storage errors
      }
    }
    if (submissionStorageKey) {
      try {
        localStorage.removeItem(submissionStorageKey);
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

  const handleReset = () => {
    setConfirmState({
      title: "重新开考 / 清空作答？",
      description:
        "将清空本卷的作答、作文与翻译草稿、标旗与排除标记，计时归零并解除已交卷状态，重新以「学习模式」开始。历史成绩与错题本仍会保留。",
      confirmLabel: "清空并重新开考",
      tone: "danger",
      onConfirm: () => {
        setConfirmState(null);
        performReset();
      },
    });
  };

  const activeUnitSubmitted =
    studyMode === "wrong"
      ? Boolean(wrongSubmittedUnits[activeUnitId])
      : Boolean(submittedUnits[activeUnitId]);
  const currentModeMeta =
    STUDY_MODE_LIST.find((m) => m.id === studyMode) ?? STUDY_MODE_LIST[0];
  const hideBottomBar = studyMode === "analysis" || studyMode === "reading";
  const submitting = submittingScope !== null;

  // P0-B: exam countdown derived only from the exam timer, never from audio
  // progress. Tones escalate inside the last five minutes.
  const examRemainingSec = Math.max(0, suggestedTotalSec - elapsedSec);
  const examCountdownTone =
    examRemainingSec <= 60
      ? "border-rose-300 bg-rose-50 text-rose-700"
      : examRemainingSec <= 300
        ? "border-amber-300 bg-amber-50 text-amber-800"
        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)]";
  const judged =
    Boolean(scoreReport) || Object.values(submittedUnits).some(Boolean);
  const globalUnanswered = allObjectiveQuestions.length - answeredCount;
  const currentUnitProgressLabel = activeObjectiveUnit
    ? `已答 ${currentUnitAnsweredCount}/${currentUnitQuestions.length}`
    : activePart === "writing"
      ? writingText.trim()
        ? "已填写"
        : "未填写"
      : activePart === "translation"
        ? translationText.trim()
          ? "已填写"
          : "未填写"
        : "—";
  const readingOnlyEstimate497 =
    scoreReport?.readingScore248 != null
      ? Math.round((scoreReport.readingScore248 / 248.5) * 497)
      : null;
  const readingOnlyProjected710 =
    scoreReport?.readingScore248 != null
      ? Math.round((scoreReport.readingScore248 / 248.5) * 710)
      : null;

  // P1-D: unified directory / answer-card groups (writing & translation as
  // subjective rows, listening & reading expanded per unit).
  const directoryGroups = useMemo<DirectoryGroup[]>(() => {
    const groups: DirectoryGroup[] = [];
    if (paper.parts.writing) {
      groups.push({
        kind: "subjective",
        part: "writing",
        unitId: paper.parts.writing.id,
        label: "写作",
        filled: Boolean(writingText.trim()),
      });
    }
    const buildObjectiveGroup = (
      part: "listening" | "reading",
      unit: {
        id: string;
        sectionLabel: string;
        title: string;
        questions: { id: string; number: number; answer: string }[];
      }
    ): DirectoryGroup => ({
      kind: "objective",
      part,
      unitId: unit.id,
      sectionLabel: unit.sectionLabel,
      title: unit.title,
      questions: unit.questions.map((q) => {
        const answered = Boolean(answers[q.id]);
        return {
          id: q.id,
          number: q.number,
          answered,
          flagged: flaggedSet.has(q.id),
          isWrong:
            Boolean(submittedUnits[unit.id]) &&
            answered &&
            !isObjectiveAnswerCorrect(answers[q.id] ?? "", q.answer),
        };
      }),
    });
    paper.parts.listening?.units.forEach((u) =>
      groups.push(buildObjectiveGroup("listening", u))
    );
    paper.parts.reading?.units.forEach((u) =>
      groups.push(buildObjectiveGroup("reading", u))
    );
    if (paper.parts.translation) {
      groups.push({
        kind: "subjective",
        part: "translation",
        unitId: paper.parts.translation.id,
        label: "翻译",
        filled: Boolean(translationText.trim()),
      });
    }
    return groups;
  }, [
    paper,
    answers,
    flaggedSet,
    submittedUnits,
    writingText,
    translationText,
  ]);

  const [vocabStatusMap, setVocabStatusMap] = useState<
    Map<string, "learning" | "mastered">
  >(() => new Map());

  useEffect(() => {
    let alive = true;
    const loadVocab = () => {
      fetch("/api/review/vocab", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              items?: Array<{ word: string; mastered: number }>;
            } | null
          ) => {
            if (!alive || !Array.isArray(data?.items)) return;
            const next = new Map<string, "learning" | "mastered">();
            for (const row of data.items) {
              const key = row.word.trim().toLowerCase();
              if (key) next.set(key, row.mastered === 1 ? "mastered" : "learning");
            }
            setVocabStatusMap(next);
          }
        )
        .catch(() => {});
    };

    loadVocab();
    const onVocabChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ word?: string; status?: "learning" | "mastered" }>).detail;
      if (detail?.word && detail?.status) {
        setVocabStatusMap((prev) => {
          const next = new Map(prev);
          next.set(detail.word!.toLowerCase(), detail.status!);
          return next;
        });
      } else {
        loadVocab();
      }
      if (!userIdRef.current) {
        onIdentityMaybeChangedRef.current?.();
      }
    };
    window.addEventListener("cet4-vocab-changed", onVocabChanged);
    return () => {
      alive = false;
      window.removeEventListener("cet4-vocab-changed", onVocabChanged);
    };
  }, []);

  // P1-3: Cloud sync for reading highlights (hydrate from Turso + debounced PATCH)
  const cloudHighlightsHydratedRef = useRef(false);
  const cloudHighlightsTimerRef = useRef<number | null>(null);
  const lastSyncedHighlightsJsonRef = useRef<string>("{}");

  useEffect(() => {
    let alive = true;
    cloudHighlightsHydratedRef.current = false;
    fetch(`/api/me/paper-state?paperId=${encodeURIComponent(paper.id)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { highlights?: Record<string, string[]> } | null) => {
        if (!alive) return;
        const cloud = data?.highlights ?? {};
        if (Object.keys(cloud).length > 0) {
          setReadingHighlights((prev) => {
            const merged: Record<string, string[]> = { ...cloud };
            for (const [uId, keys] of Object.entries(prev)) {
              merged[uId] = Array.from(new Set([...(merged[uId] ?? []), ...keys]));
            }
            lastSyncedHighlightsJsonRef.current = JSON.stringify(merged);
            return merged;
          });
        } else {
          lastSyncedHighlightsJsonRef.current = "{}";
        }
        cloudHighlightsHydratedRef.current = true;
      })
      .catch(() => {
        cloudHighlightsHydratedRef.current = true;
      });
    return () => {
      alive = false;
    };
  }, [paper.id]);

  useEffect(() => {
    if (!cloudHighlightsHydratedRef.current) return;
    const serialized = JSON.stringify(readingHighlights);
    if (serialized === lastSyncedHighlightsJsonRef.current) return;
    if (cloudHighlightsTimerRef.current !== null) {
      window.clearTimeout(cloudHighlightsTimerRef.current);
    }
    cloudHighlightsTimerRef.current = window.setTimeout(() => {
      cloudHighlightsTimerRef.current = null;
      lastSyncedHighlightsJsonRef.current = serialized;
      fetch("/api/me/paper-state", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: paper.id,
          highlights: readingHighlights,
        }),
      })
        .then((res) => {
          if (res.ok && !userIdRef.current) {
            onIdentityMaybeChangedRef.current?.();
          }
        })
        .catch(() => {});
    }, 800);
    return () => {
      if (cloudHighlightsTimerRef.current !== null) {
        window.clearTimeout(cloudHighlightsTimerRef.current);
      }
    };
  }, [paper.id, readingHighlights]);

  const handleSubjectiveGraded = useCallback(
    (kind: "writing" | "translation", graded: SubjectiveGradeReport) => {
      setScoreReport((prev) => {
        if (!prev) return prev;
        const nextWriting =
          kind === "writing" ? graded.score106 : (prev.writingScore106 ?? null);
        const nextWritingSource =
          kind === "writing" ? graded.source : (prev.writingScoreSource ?? null);
        const nextTranslation =
          kind === "translation"
            ? graded.score106
            : (prev.translationScore106 ?? null);
        const nextTranslationSource =
          kind === "translation"
            ? graded.source
            : (prev.translationScoreSource ?? null);
        const hasObjective =
          prev.listeningScore248 !== null || prev.readingScore248 !== null;
        const combinedTotal710 =
          hasObjective && (nextWriting !== null || nextTranslation !== null)
            ? Math.round(
                (prev.listeningScore248 ?? 0) +
                  (prev.readingScore248 ?? 0) +
                  (nextWriting ?? 0) +
                  (nextTranslation ?? 0)
              )
            : prev.combinedTotal710 ?? null;
        return {
          ...prev,
          writingScore106: nextWriting,
          writingScoreSource: nextWritingSource,
          translationScore106: nextTranslation,
          translationScoreSource: nextTranslationSource,
          combinedTotal710,
        };
      });
    },
    []
  );

  // P1-4: 1:1 Official CET-4 3-stage timed mock flow (Writing -> Listening -> Reading+Translation)
  const [stagedMockActive, setStagedMockActive] = useState(false);
  const [stagedMockIndex, setStagedMockIndex] = useState(0);
  const officialMockStages = useMemo(
    () =>
      buildOfficialMockStages({
        writing: Boolean(paper.parts.writing),
        listening: hasPlayableListeningAudio && !skippedParts.includes("listening"),
        reading: Boolean(paper.parts.reading),
        translation: Boolean(paper.parts.translation),
      }),
    [paper, hasPlayableListeningAudio, skippedParts]
  );
  const activeMockStage = stagedMockActive
    ? officialMockStages[stagedMockIndex] ?? null
    : null;

  const navigateToPartDirect = (part: ActivePartKey) => {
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
    if (nextUnitId) {
      saveDraftNow();
      setActivePart(part);
      setActiveUnitId(nextUnitId);
      setSelectedWord(null);
      setFocusedQuestionId(null);
      setModeMenuOpen(false);
      setStudyMode("exam");
      syncUrlLocation(part, nextUnitId);
    }
  };

  const handleStartOfficialStagedMock = () => {
    if (officialMockStages.length === 0) {
      setExamIntroDismissed(true);
      return;
    }
    setExamIntroDismissed(true);
    setStagedMockActive(true);
    setStagedMockIndex(0);
    navigateToPartDirect(officialMockStages[0].defaultPart);
    showToast(`已开启 1:1 分阶段官方模考：当前阶段「${officialMockStages[0].label}」`);
  };

  const handleAdvanceMockStage = (nextIdx: number) => {
    const nextStage = officialMockStages[nextIdx];
    if (!nextStage) {
      setStagedMockActive(false);
      openSubmitSheet("full");
      return;
    }
    setStagedMockIndex(nextIdx);
    navigateToPartDirect(nextStage.defaultPart);
    showToast(`已进入下一阶段：${nextStage.label}`);
  };

  const handleFinishStagedMock = () => {
    setStagedMockActive(false);
    openSubmitSheet("full");
  };

  useEffect(() => {
    if (studyMode !== "exam" || reviewMode) {
      setStagedMockActive(false);
    }
  }, [studyMode, reviewMode]);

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
  };

  return (
    <div
      className={`mx-auto max-w-7xl px-4 pt-4 sm:px-6 ${
        hideBottomBar
          ? "pb-12"
          : wrongReviewGateHintOpen && !wrongReviewGateResult.allow
            ? studyMode === "wrong"
              ? "pb-64"
              : "pb-44"
            : studyMode === "wrong"
              ? "pb-40"
              : "pb-28"
      }`}
      onClick={() => {
        if (selectedWord) setSelectedWord(null);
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
      {/* Cross-paper Topic Drill Progress Banner */}
      <DrillBanner paperId={paper.id} activeUnitId={activeUnitId} />
      {/* Workspace Header Toolbar */}
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <Link
            href="/"
            className="mb-1.5 -ml-1.5 inline-flex min-h-[44px] items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:text-[var(--accent)] sm:ml-0 sm:min-h-0 sm:px-0"
          >
            <ArrowLeft className="h-3 w-3" />
            <span>返回卷库</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold text-[var(--ink)] sm:text-lg">
              {paper.title}
            </h1>
            {reviewMode && (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3 w-3" />
                已交卷 · 复盘
              </span>
            )}
          </div>

          {/* P0-B: exam countdown vs practice count-up (optional countdown) */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {studyMode === "exam" && !reviewMode ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums ${examCountdownTone}`}
                title="全真模考倒计时，归零时会弹出发卷确认"
              >
                <Clock className="h-3.5 w-3.5" />
                剩余 {formatTimer(examRemainingSec)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--ink)] tabular-nums">
                <Clock className="h-3.5 w-3.5" />
                {!reviewMode && timerSettings.practiceCountdown
                  ? `剩余 ${formatTimer(Math.max(0, suggestedTotalSec - elapsedSec))}`
                  : `已用 ${formatTimer(elapsedSec)}`}
              </span>
            )}
            <span className="hidden text-[11px] text-[var(--ink-muted)] tabular-nums sm:inline">
              建议 {suggestedTotalMinutes} 分钟 · 本模块{PART_LABELS[activePart]}{" "}
              {PART_SUGGESTED_MINUTES[activePart]} 分钟
            </span>
            <div className="inline-flex items-center rounded-lg bg-[var(--paper-subtle)]/80 p-0.5">
              {studyMode !== "exam" && !reviewMode && (
                <>
                  <button
                    type="button"
                    onClick={() => setTimerPaused((v) => !v)}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-md px-3 py-1 text-[11px] font-medium transition sm:min-h-0 sm:px-2 ${
                      timerPaused
                        ? "bg-amber-50 font-semibold text-amber-800"
                        : "text-[var(--ink-muted)] hover:bg-[var(--paper-surface)] hover:text-[var(--ink)]"
                    }`}
                    title="暂停后答题时间不再累计；阅读 / 分析模式本身不计时"
                  >
                    {timerPaused ? (
                      <>
                        <Play className="h-3 w-3" />
                        继续计时
                      </>
                    ) : (
                      <>
                        <Pause className="h-3 w-3" />
                        暂停计时
                      </>
                    )}
                  </button>
                  <span
                    aria-hidden="true"
                    className="mx-0.5 h-3.5 w-px bg-[var(--paper-border)]"
                  />
                </>
              )}
              <div ref={timerSettingsRef} className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTimerSettingsOpen((v) => !v);
                  }}
                  aria-haspopup="dialog"
                  aria-expanded={timerSettingsOpen}
                  className={`inline-flex min-h-[44px] items-center gap-1 rounded-md px-3 py-1 text-[11px] font-medium transition sm:min-h-0 sm:px-2 ${
                    timerSettingsOpen
                      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                      : "text-[var(--ink-muted)] hover:bg-[var(--paper-surface)] hover:text-[var(--ink)]"
                  }`}
                  title="计时与交卷设置"
                >
                  <Settings2 className="h-3 w-3" />
                  计时设置
                </button>
                {timerSettingsOpen && (
                  <div
                    role="dialog"
                    aria-label="计时与交卷设置"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3 shadow-xl ring-1 ring-black/5"
                  >
                    <p className="text-[11px] font-semibold text-[var(--ink)]">
                      计时与交卷
                    </p>
                    <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-2">
                      <input
                        type="checkbox"
                        checked={timerSettings.examAutoSubmit}
                        onChange={(e) =>
                          setTimerSettings((prev) => ({
                            ...prev,
                            examAutoSubmit: e.target.checked,
                          }))
                        }
                        className="mt-0.5 h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <span>
                        <span className="block text-xs font-semibold text-[var(--ink)]">
                          倒计时结束自动交卷
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--ink-muted)]">
                          仅在全真模考生效；关闭后时间到会弹出发卷确认，由你决定何时交卷。
                        </span>
                      </span>
                    </label>
                    <label className="mt-1.5 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-2">
                      <input
                        type="checkbox"
                        checked={timerSettings.practiceCountdown}
                        onChange={(e) =>
                          setTimerSettings((prev) => ({
                            ...prev,
                            practiceCountdown: e.target.checked,
                          }))
                        }
                        className="mt-0.5 h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <span>
                        <span className="block text-xs font-semibold text-[var(--ink)]">
                          练习模式显示倒计时
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--ink-muted)]">
                          打开后练习模式按建议用时倒计时显示；默认正向累计已用时间。
                        </span>
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </div>
            {studyMode === "exam" && !reviewMode && (
              <button
                type="button"
                onClick={() => handleModeChange("study")}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--ink-muted)] transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 sm:min-h-0 sm:px-2"
                title="退出全真模考，作答与计时会保留"
              >
                退出考试
              </button>
            )}
          </div>

          {reviewMode && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              已交卷：计时已停止，答案与解析保持解锁；需要重做可点右下角「重新开考」。
            </p>
          )}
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
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition sm:min-h-0 ${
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
                  className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 tabular-nums"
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
                className="absolute left-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1.5 shadow-xl ring-1 ring-black/5 lg:left-auto lg:right-0"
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
                        className={`flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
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
            onClick={() => window.print()}
            className="no-print inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs font-medium text-[var(--ink-muted)] hover:border-[var(--accent)]/50 hover:text-[var(--ink)] sm:min-h-0 sm:min-w-0"
            title="以 A4 清爽排版打印本篇或另存为 PDF"
            aria-label="打印或存为 PDF"
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">打印/PDF</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="no-print inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] sm:min-h-0"
            title="清空本次草稿重做"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重做</span>
          </button>
        </div>
      </div>

        {/* P0-B module switch strip: sticky under TopNav (top-14) so 写作 / 听力 / 阅读 / 翻译 stay reachable */}
        <div className="sticky top-14 z-20 -mx-4 mb-4 flex items-center gap-2 overflow-x-auto border-b border-[var(--paper-border)] bg-[var(--paper-bg)]/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
          {paper.parts.reading && (
            <button
              type="button"
              onClick={() => switchPart("reading")}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition sm:min-h-0 ${
                activePart === "reading"
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "bg-transparent text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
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
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition sm:min-h-0 ${
                activePart === "listening"
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "bg-transparent text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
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
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                activePart === "writing"
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "bg-transparent text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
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
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                activePart === "translation"
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "bg-transparent text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
              }`}
            >
              <Languages className="h-3.5 w-3.5" />
              <span>翻译</span>
            </button>
          )}
        </div>

      {/* Audio Availability Header Banner (only when paper has listening units and audio is unavailable) */}
      {audioBanner === "disabled" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
          <span>音频服务暂停，可看原文练习</span>
          <button
            type="button"
            onClick={handleReadListeningTranscript}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 sm:min-h-0"
          >
            查看听力原文
          </button>
        </div>
      ) : audioBanner === "missing" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
          <span>可直接看听力原文练习</span>
          <button
            type="button"
            onClick={handleReadListeningTranscript}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 sm:min-h-0"
          >
            查看听力原文
          </button>
        </div>
      ) : null}

      {/* P0-B: exam pre-start confirmation card (3 guarantees) */}
      {studyMode === "exam" && !examIntroDismissed && !reviewMode && (
        <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50/80 p-4">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-amber-950">
                全真模考 · 开考确认
              </p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900">
                本卷建议用时 {suggestedTotalMinutes} 分钟（按本卷收录模块折算：写作
                30 / 听力 25 / 阅读 40 / 翻译 30 分钟）。点「开始答题」后计时立即开始。
              </p>
            </div>
          </div>
          <ul className="mt-3 space-y-1.5 text-xs text-amber-950">
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span>
                全真计时 {suggestedTotalMinutes} 分钟（按本卷模块折算）；倒计时归零会弹出发卷确认，可在「计时设置」中开启自动交卷。
              </span>
            </li>
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span>客观题交卷后自动判分，并解锁原文与解析。</span>
            </li>
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span>中途退出会自动保存作答与计时，可随时续考。</span>
            </li>
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExamIntroDismissed(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white transition hover:brightness-95"
            >
              <Play className="h-3.5 w-3.5" />
              自由顺序开考
            </button>
            {officialMockStages.length >= 2 && (
              <button
                type="button"
                onClick={handleStartOfficialStagedMock}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--ink)] px-4 text-xs font-semibold text-white transition hover:bg-[var(--accent)]"
                title="严格按四级考场顺序分阶段倒计时：写作 30m → 听力 25m → 阅读+翻译 70m"
              >
                <Clock className="h-3.5 w-3.5" />
                1:1 分阶段官方模考
              </button>
            )}
            <button
              type="button"
              onClick={() => handleModeChange("study")}
              className="inline-flex min-h-11 items-center rounded-xl border border-amber-300 bg-white px-3.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              退出考试
            </button>
          </div>
        </div>
      )}

      {/* P1-4: Active 1:1 Official CET-4 Staged Mock Progress Bar */}
      {stagedMockActive &&
        studyMode === "exam" &&
        !reviewMode &&
        officialMockStages.length > 0 && (
          <TimedMockExamBar
            stages={officialMockStages}
            stageIndex={stagedMockIndex}
            paused={timerPaused}
            onAdvanceStage={handleAdvanceMockStage}
            onFinishAllStages={handleFinishStagedMock}
            onExit={() => {
              setStagedMockActive(false);
              showToast("已退出分阶段限制，可自由切换模块继续作答。");
            }}
          />
        )}

      {/* Score Banner after submission (#35 honest score reporting) */}
      {scoreReport && (
        <div className="mb-4 rounded-2xl border border-emerald-200 bg-[var(--correct-soft)] px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <Award className="mt-0.5 h-6 w-6 shrink-0 text-[var(--correct)]" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--correct)]">
                  {lastSubmitMeta?.scope === "wrong"
                    ? `错题重考完成（${lastSubmitMeta.unitLabel ?? "本篇错题"}）· 本次攻克 ${lastSubmitMeta.wrongCorrect ?? 0} / ${lastSubmitMeta.wrongTotal ?? 0} 题`
                    : lastSubmitMeta?.scope === "unit"
                      ? `本篇判分完成（${lastSubmitMeta.unitLabel ?? "单篇练习"}）· 已答 ${scoreReport.answeredCount} / ${scoreReport.objectiveTotal} 题 · 答对 ${scoreReport.objectiveCorrect} / ${scoreReport.answeredCount} 题（已答正确率 ${scoreReport.answeredAccuracyPercent}%）`
                      : `整卷判分完成 · 已答 ${scoreReport.answeredCount} / ${scoreReport.objectiveTotal} 题 · 答对 ${scoreReport.objectiveCorrect} / ${scoreReport.answeredCount} 题（已答正确率 ${scoreReport.answeredAccuracyPercent}%）`}
                </div>
                <div className="mt-1 text-xs leading-relaxed text-emerald-900/80">
                  {lastSubmitMeta?.scope === "wrong" ? (
                    <>
                      做对的错题已在错题本自动标为「已攻克」，且「本篇记录」已同步更新；仍保留你的主草稿不变。
                    </>
                  ) : lastSubmitMeta?.scope === "unit" ? (
                    <>
                      本次为单篇精练判分，仅将已作答的错题同步至错题本（未作答题目不污染错题本），本篇已显示标准答案与解析。整卷估分按未作答题目计 0 分折算。
                    </>
                  ) : scoreReport.hasOnlySubjective ? (
                    <>
                      本次仅提交了主观题
                      {scoreReport.writingScore106 != null
                        ? ` · 写作预估 ${scoreReport.writingScore106}/106.5`
                        : ""}
                      {scoreReport.translationScore106 != null
                        ? ` · 翻译预估 ${scoreReport.translationScore106}/106.5`
                        : ""}
                      ，可在对应模块点击「AI 逐句精批」获取详细纠错与润色。
                    </>
                  ) : scoreReport.isFullPaperAttempt &&
                    scoreReport.estimatedObjective497 !== null ? (
                    <>
                      按未作答计 0 分折算：客观题{" "}
                      <strong>{scoreReport.estimatedObjective497}</strong>/
                      {scoreReport.objectiveMaxScore} 分
                      {scoreReport.listeningScore248 !== null
                        ? `（听力 ${scoreReport.listeningScore248}/248.5`
                        : ""}
                      {scoreReport.readingScore248 !== null
                        ? `${scoreReport.listeningScore248 !== null ? " · " : "（"}阅读 ${scoreReport.readingScore248}/248.5）`
                        : scoreReport.listeningScore248 !== null
                          ? "）"
                          : ""}
                      {scoreReport.combinedTotal710 != null ? (
                        <>
                          ；主观题
                          {scoreReport.writingScore106 != null
                            ? `写作 ${scoreReport.writingScore106}/106.5${scoreReport.writingScoreSource === "ai" ? "(AI)" : ""}`
                            : ""}
                          {scoreReport.writingScore106 != null &&
                          scoreReport.translationScore106 != null
                            ? " · "
                            : ""}
                          {scoreReport.translationScore106 != null
                            ? `翻译 ${scoreReport.translationScore106}/106.5${scoreReport.translationScoreSource === "ai" ? "(AI)" : ""}`
                            : ""}
                          ，<strong>四项合算 710 总分约 {scoreReport.combinedTotal710} 分</strong>
                        </>
                      ) : scoreReport.realMaxScore === 710 ? (
                        `，折合四级 710 分制估分约 ${scoreReport.projectedTotal710} 分`
                      ) : (
                        `，折合本卷真实满分 ${scoreReport.realMaxScore} 分制估分约 ${scoreReport.projectedRealMaxScore} 分`
                      )}
                      · 已作答的错题已自动同步至错题本。
                    </>
                  ) : (
                    <>已作答的错题已自动同步至错题本。</>
                  )}
                </div>
                {lastSubmitMeta?.scope === "full" &&
                  scoreReport.answeredCount > 0 &&
                  scoreReport.objectiveCorrect === scoreReport.answeredCount && (
                    <p className="mt-1 text-xs font-semibold text-emerald-900">
                      本次无错题，继续保持！
                    </p>
                  )}
                {lastSubmitMeta?.scope === "full" &&
                  scoreReport.isReadingOnlyEstimate &&
                  scoreReport.readingScore248 !== null && (
                    <div className="mt-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)]/70 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[var(--ink)]">
                          {readingOnlyView ? "仅阅读口径" : "整卷口径"}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReadingOnlyView((v) => !v)}
                          className="inline-flex h-8 items-center rounded-lg border border-[var(--accent)]/40 bg-[var(--paper-surface)] px-2.5 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
                        >
                          {readingOnlyView
                            ? "按整卷口径查看"
                            : "按仅阅读口径查看估分"}
                        </button>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        {readingOnlyView
                          ? `仅阅读口径：阅读 ${scoreReport.readingScore248}/248.5，折合 497 分制约 ${readingOnlyEstimate497} 分、710 分制约 ${readingOnlyProjected710} 分。`
                          : scoreReport.skippedParts.includes("listening")
                            ? "本次已跳过听力，以上估分仅覆盖阅读部分（未作答听力按 0 分计入）。"
                            : "本卷无听力部分，以上估分仅覆盖阅读部分。"}
                      </p>
                    </div>
                  )}
                {scoreReport.missingParts.some(
                  (p) => p === "writing" || p === "translation"
                ) && (
                  <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] font-medium leading-relaxed text-amber-900">
                    本卷缺
                    {scoreReport.missingParts.includes("writing") ? "写作" : ""}
                    {scoreReport.missingParts.includes("writing") &&
                    scoreReport.missingParts.includes("translation")
                      ? " / "
                      : ""}
                    {scoreReport.missingParts.includes("translation")
                      ? "翻译"
                      : ""}
                    ，真实满分 {scoreReport.realMaxScore} 分，710 折算仅覆盖客观题。
                  </p>
                )}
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
        </div>
      )}

      {/* Sub-unit selector pills for Reading / Listening */}
      {activePart === "reading" && paper.parts.reading && (
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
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
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs tabular-nums transition sm:min-h-0 ${
                  active
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "bg-[var(--paper-subtle)]/70 font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <span>
                  {u.sectionLabel} ({uAnswered}/{u.questions.length})
                </span>
                {uWrongCount > 0 && (
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 tabular-nums">
                    错{uWrongCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {activePart === "listening" && paper.parts.listening && (
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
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
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs tabular-nums transition sm:min-h-0 ${
                  isCurrentlyPlayingUnit
                    ? active
                      ? "bg-amber-100 font-semibold text-amber-950 ring-1 ring-amber-400/60"
                      : "bg-amber-50 font-semibold text-amber-900"
                    : active
                      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                      : "bg-[var(--paper-subtle)]/70 font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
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
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 tabular-nums">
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
          vocabStatusMap={vocabStatusMap}
          rewrongQuestionIds={rewrongQuestionIds}
          wrongSubmitNonce={wrongSubmitNonce}
          scrollToReviewRequest={scrollToReviewRequest}
          onMarkRewrongViewed={handleMarkWrongReviewViewed}
          onBeforeReviewNavigate={handleBeforeWrongReviewNavigate}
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
          stickyTopClassName="top-[6.5rem]"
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
          rewrongQuestionIds={rewrongQuestionIds}
          wrongSubmitNonce={wrongSubmitNonce}
          scrollToReviewRequest={scrollToReviewRequest}
          onMarkRewrongViewed={handleMarkWrongReviewViewed}
          onBeforeReviewNavigate={handleBeforeWrongReviewNavigate}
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
          paperId={paper.id}
          section={paper.parts.writing}
          studyMode={studyMode}
          unitSubmitted={activeUnitSubmitted}
          value={writingText}
          onChange={handleWritingTextChange}
          onWordClick={handleWordClick}
          onGraded={handleSubjectiveGraded}
          restoredFromDraft={restoredDraft.writing}
        />
      )}

      {activePart === "translation" && paper.parts.translation && (
        <TranslationView
          paperId={paper.id}
          section={paper.parts.translation}
          studyMode={studyMode}
          unitSubmitted={activeUnitSubmitted}
          value={translationText}
          onChange={handleTranslationTextChange}
          onWordClick={handleWordClick}
          onGraded={handleSubjectiveGraded}
          restoredFromDraft={restoredDraft.translation}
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

      {/* P1-D: unified paper directory / answer sheet drawer */}
      <PaperDirectoryDrawer
        open={sheetOpen && !hideBottomBar && studyMode !== "wrong"}
        onClose={() => setSheetOpen(false)}
        groups={directoryGroups}
        currentUnitId={activeUnitId}
        judged={judged}
        initialFilter={directoryFilter}
        onJumpToQuestion={(unitId, part, questionId) => {
          const target = allObjectiveQuestions.find(
            (item) => item.id === questionId && item.unitId === unitId
          );
          if (target) {
            jumpToQuestion(target);
            return;
          }
          switchUnitOrPart(part, unitId);
        }}
        onJumpToUnit={(unitId) => {
          const part = paper.parts.listening?.units.some(
            (unit) => unit.id === unitId
          )
            ? "listening"
            : "reading";
          switchUnitOrPart(part, unitId);
        }}
        onJumpToPart={(part) => switchPart(part)}
      />

      {/* P0-A: submit pre-check sheet (also used by exam auto-ask flows) */}
      <SubmitConfirmSheet
        open={Boolean(submitSheet)}
        scope={submitSheet?.scope ?? "full"}
        scopeLabel={submitSheet?.scopeLabel ?? "整卷"}
        rows={submitSheet?.rows ?? []}
        estimate={
          submitSheet?.estimate ?? {
            answeredCount,
            objectiveTotal: allObjectiveQuestions.length,
            objectiveMaxScore: paperRealMax.objectiveMax,
            answeredMaxScore: 0,
            realMaxScore: paperRealMax.totalMax,
            missingParts: paperRealMax.missingParts,
            missingWritingTranslation:
              paperRealMax.missingSubjectiveParts.length > 0,
          }
        }
        answeredCount={submitSheet?.answeredCount ?? answeredCount}
        objectiveTotal={
          submitSheet?.objectiveTotal ?? allObjectiveQuestions.length
        }
        flaggedCount={submitSheet?.flaggedCount ?? flaggedCount}
        blockedEmpty={submitSheet?.blockedEmpty ?? false}
        submitting={submitting}
        errorMessage={submitSheet?.errorMessage ?? null}
        notice={submitSheet?.notice ?? null}
        skippedParts={submitSheet?.pendingSkippedParts ?? skippedParts}
        onJumpToQuestion={(question) => {
          const target = allObjectiveQuestions.find(
            (item) => item.id === question.questionId
          );
          setSubmitSheet(null);
          if (target) {
            jumpToQuestion(target);
          } else {
            switchUnitOrPart(question.part, question.unitId);
          }
        }}
        onJumpToPart={(part) => {
          setSubmitSheet(null);
          switchPart(part);
        }}
        onConfirm={() => {
          if (submitSheet) void executeSubmit(submitSheet);
        }}
        onClose={() => {
          if (!submitting) setSubmitSheet(null);
        }}
      />

      {/* Self-owned confirm dialog (no window.confirm anywhere) */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ""}
        description={confirmState?.description}
        confirmLabel={confirmState?.confirmLabel}
        tone={confirmState?.tone}
        onConfirm={() => {
          const action = confirmState?.onConfirm;
          setConfirmState(null);
          action?.();
        }}
        onCancel={() => setConfirmState(null)}
      />

      {/* Compact sticky bottom bar (#32: 390px-safe, never clipped) */}
      {!hideBottomBar && (
        <div
          onClick={(e) => e.stopPropagation()}
          data-testid="practice-bottom-bar"
          className="fixed inset-x-0 bottom-0 z-30 w-full max-w-full overflow-x-hidden border-t border-[var(--paper-border)] bg-[var(--paper-surface)]/95 shadow-lg backdrop-blur"
        >
          {wrongReviewGateHintOpen &&
            inWrongRetest &&
            !wrongReviewGateResult.allow && (
              <div
                role="status"
                aria-live="polite"
                className="border-b border-amber-300 bg-amber-50/95 text-amber-950"
              >
                <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6">
                  <div className="flex min-w-0 items-center gap-2 text-xs font-semibold">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      还有 {wrongReviewGateResult.unviewedIds.length}{" "}
                      题这次又错了，先看一眼解析再走也不迟
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={handleGoToUnviewedWrongReview}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700 sm:min-h-0"
                    >
                      去看解析
                    </button>
                    <button
                      type="button"
                      onClick={handleDismissWrongReviewGate}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-amber-300 bg-[var(--paper-surface)] px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 sm:min-h-0"
                    >
                      知道了，继续
                    </button>
                  </div>
                </div>
              </div>
            )}
          {studyMode === "wrong" ? (
            <div
              data-testid="wrong-bottom-bar"
              className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6"
            >
              {/* Mobile: status sits on its own compact row above the buttons; never truncated or overlapped */}
              <div
                data-testid="wrong-bottom-status"
                className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:w-auto"
              >
                <span className="inline-flex min-h-7 items-center gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-nowrap">
                    本篇错题重考进度{" "}
                    <strong className="font-mono">
                      {wrongAnsweredCount}/{wrongQuestionsForUnit.length}
                    </strong>
                  </span>
                </span>
                {wrongSubmittedUnits[activeUnitId] && (
                  <span className="whitespace-nowrap text-xs text-[var(--ink-muted)]">
                    {currentUnitWrongIds.length === 0
                      ? "本篇错题已全部攻克！"
                      : `还剩 ${currentUnitWrongIds.length} 题未攻克`}
                  </span>
                )}
              </div>

              <div
                data-testid="wrong-bottom-actions"
                className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:shrink-0"
              >
                {wrongSubmittedUnits[activeUnitId] ? (
                  <>
                    {currentUnitWrongIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleRetryRemainingWrongs}
                        className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 sm:flex-none sm:px-3.5"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span className="whitespace-nowrap">
                          继续重考剩余{" "}
                          <span className="hidden sm:inline">错题</span>
                          {currentUnitWrongIds.length} 题
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleModeChange("study")}
                      className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 sm:flex-none sm:px-3.5"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="whitespace-nowrap">返回精学模式</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={submitting || wrongQuestionsForUnit.length === 0}
                    onClick={handleWrongSubmit}
                    title={
                      wrongQuestionsForUnit.length === 0
                        ? "本篇暂无错题可重考"
                        : "提交本篇错题重考"
                    }
                    className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-50 sm:w-auto"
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
            <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 overflow-x-hidden px-3 py-2 sm:gap-3 sm:px-6">
              {/* Left: directory, flags, current-unit pills */}
              <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryFilter("all");
                    setSheetOpen((v) => !v);
                  }}
                  title="打开试卷目录，按模块查看已答 / 未答 / 标旗"
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-left transition sm:px-3 ${
                    sheetOpen
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                  }`}
                >
                  <LayoutGrid className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate text-xs font-semibold">
                      <span className="sm:hidden">
                        目录
                        {globalUnanswered > 0 ? `·未答${globalUnanswered}` : ""}
                      </span>
                      <span className="hidden sm:inline">
                        试卷目录 · 已答 {answeredCount}/
                        {allObjectiveQuestions.length}
                      </span>
                    </span>
                    <span className="hidden truncate text-[10px] font-normal text-[var(--ink-muted)] sm:block">
                      本篇 {currentUnitProgressLabel} · 全卷未答 {globalUnanswered}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition ${
                      sheetOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                <button
                  type="button"
                  disabled={flaggedCount === 0}
                  onClick={() => {
                    setDirectoryFilter("flagged");
                    setSheetOpen(true);
                  }}
                  aria-label={`标旗 ${flaggedCount}`}
                  title={
                    flaggedCount === 0
                      ? "还没有标旗题目：点题目旁的旗标即可标记，稍后回来集中查看"
                      : `已标旗 ${flaggedCount} 题，打开目录只看标旗`
                  }
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-amber-50 sm:px-2.5"
                >
                  <Flag className="h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-nowrap">
                    <span className="hidden sm:inline">标旗 </span>
                    <strong className="font-mono">{flaggedCount}</strong>
                  </span>
                </button>

                {currentUnitQuestions.length > 0 && (
                  <div className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5 lg:flex">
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
                          className={`h-8 min-w-8 shrink-0 rounded-md border px-1.5 text-xs transition ${pillCls} ${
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

              {/* Right: review badge or dual-scope submit */}
              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                {reviewMode ? (
                  <>
                    <span className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>
                        已交卷<span className="hidden sm:inline"> · 复盘</span>
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleReset}
                      title="清空本卷作答与计时，重新开始一次模考"
                      className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 text-xs font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>重新开考</span>
                    </button>
                  </>
                ) : (
                  <>
                    {activeObjectiveUnit &&
                      hasMultipleObjectiveUnits &&
                      !examSessionActive && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => openSubmitSheet("unit")}
                          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 py-2 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95 disabled:opacity-50 sm:px-3"
                          title={
                            submitting
                              ? "正在提交，请稍候…"
                              : `仅判分当前篇目（${activeObjectiveUnit.sectionLabel}，已答 ${currentUnitAnsweredCount}/${currentUnitQuestions.length}）`
                          }
                        >
                          {submittingScope === "unit" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>
                            <span className="sm:hidden">交本篇</span>
                            <span className="hidden sm:inline">
                              {submittedUnits[activeObjectiveUnit.id]
                                ? "重新提交本篇"
                                : "提交本篇"}
                            </span>
                          </span>
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => openSubmitSheet("full")}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50 sm:px-4"
                      title={
                        submitting
                          ? "正在提交，请稍候…"
                          : "整卷交卷：先核对各模块作答情况，再判分"
                      }
                    >
                      {submittingScope === "full" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>
                        <span className="sm:hidden">交卷</span>
                        <span className="hidden sm:inline">
                          {scoreReport ? "再次整卷交卷" : "整卷交卷"}
                        </span>
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
