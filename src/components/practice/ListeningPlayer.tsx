"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  Crosshair,
  Eye,
  EyeOff,
  Flag,
  Headphones,
  Keyboard,
  Languages,
  Lock,
  LogOut,
  Navigation,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Strikethrough,
  Volume2,
  XCircle,
} from "lucide-react";
import type { PaperAudioRuntimeStatus } from "@/lib/papers/audio";
import type { AnswerCheckAudioRange } from "@/lib/papers/types";
import {
  AUDIO_STALL_TIMEOUT_MESSAGE,
  buildRetryAudioSrc,
  describeAudioFailure,
} from "@/lib/practice/audio-feedback";
import type { StudyMode } from "@/lib/practice/modes";
import type { UnitAttemptRecord } from "@/lib/practice/types";
import type {
  ListeningUnit,
  ObjectiveQuestion,
  Sentence,
} from "@/lib/schema/paper";
import {
  isWrongRetestState,
  mergeAutoOpenRewrongIds,
} from "@/lib/practice/wrong-review-gate";
import { AnswerReviewPanel } from "./AnswerReviewPanel";
import { ListeningDictationSentence } from "./ListeningDictationSentence";
import { TokenizedText } from "./TokenizedText";

interface ListeningPlayerProps {
  /** Sticky offset for the audio bar; defaults to just under the TopNav. */
  stickyTopClassName?: string;
  paperId: string;
  contentHash?: string;
  userId?: string;
  defaultAudioFile?: string;
  audioStatus?: PaperAudioRuntimeStatus;
  audioUrl?: string | null;
  manifestDurationSec?: number | null;
  allListeningUnits?: ListeningUnit[];
  unit: ListeningUnit;
  studyMode: StudyMode;
  unitSubmitted: boolean;
  visibleQuestions?: ObjectiveQuestion[];
  paperAttempts: UnitAttemptRecord[];
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds?: string[];
  focusedQuestionId: string | null;
  savedTimeSec?: number;
  examSessionActive?: boolean;
  examAudioFinished?: boolean;
  examManualBrowsing?: boolean;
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
  onExamSessionStart?: () => void;
  onExamTrackTimeUpdate?: (
    timeSec: number,
    matchedUnitId: string | null
  ) => void;
  onExamUnitEnded?: (currentUnitId: string) => boolean;
  onExamAllAudioFinished?: () => void;
  onExamResumeFollow?: () => void;
  onExamForceSubmit?: () => void;
  onReadTranscript?: () => void;
  onSkipListeningExam?: () => void;
  onTimePersist?: (unitId: string, sec: number) => void;
  onSelectAnswer: (questionId: string, key: string) => void;
  onToggleEliminate: (questionId: string, key: string) => void;
  onToggleFlag?: (questionId: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onFocusQuestion: (questionId: string) => void;
  onToggleWrongErrorTag?: (questionId: string, tag: string) => void;
}

export type AudioPlaybackState =
  | "idle"
  | "loading"
  | "ready"
  | "buffering"
  | "playing"
  | "ended"
  | "error";

export type AudioPlaybackEvent =
  | "loadstart"
  | "loadedmetadata"
  | "waiting"
  | "stalled"
  | "playing"
  | "pause"
  | "seeked"
  | "ended"
  | "error"
  | "reset";

const STALL_TIMEOUT_MS = 15_000;

function reduceAudioPlaybackState(
  state: AudioPlaybackState,
  event: AudioPlaybackEvent,
  context?: { isPaused?: boolean }
): AudioPlaybackState {
  switch (event) {
    case "reset":
      return "idle";
    case "loadstart":
      return "loading";
    case "loadedmetadata":
      return state === "playing" ? "playing" : "ready";
    case "waiting":
    case "stalled":
      return "buffering";
    case "playing":
      return "playing";
    case "pause":
      return state === "error" || state === "ended" ? state : "ready";
    case "seeked":
      return context?.isPaused === false ? "playing" : "ready";
    case "ended":
      return "ended";
    case "error":
      return "error";
  }
}

interface ActiveReplayRange {
  startSec: number;
  endSec: number;
  loop: boolean;
  label: string;
  sentenceIds: string[];
}

const SPEEDS = [0.75, 0.85, 1.0, 1.15, 1.25, 1.5];

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function ListeningPlayer({
  stickyTopClassName = "top-14",
  paperId,
  contentHash,
  userId,
  defaultAudioFile,
  audioStatus,
  audioUrl,
  manifestDurationSec,
  allListeningUnits,
  unit,
  studyMode,
  unitSubmitted,
  visibleQuestions,
  answers,
  eliminated,
  flaggedQuestionIds = [],
  focusedQuestionId,
  savedTimeSec,
  examSessionActive = false,
  examAudioFinished = false,
  examManualBrowsing = false,
  rewrongQuestionIds = [],
  wrongSubmitNonce = 0,
  scrollToReviewRequest = null,
  onMarkRewrongViewed,
  onBeforeReviewNavigate,
  onExamSessionStart,
  onExamTrackTimeUpdate,
  onExamUnitEnded,
  onExamAllAudioFinished,
  onExamResumeFollow,
  onExamForceSubmit,
  onReadTranscript,
  onSkipListeningExam,
  onTimePersist,
  onSelectAnswer,
  onToggleEliminate,
  onToggleFlag,
  onWordClick,
  onFocusQuestion,
  onToggleWrongErrorTag,
}: ListeningPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const transcriptSectionRef = useRef<HTMLElement | null>(null);
  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const reviewPanelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastHandledScrollNonceRef = useRef<number | null>(null);
  const sentenceRefs = useRef<Record<string, HTMLDivElement | null>>({});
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

  const allSentences = useMemo<Sentence[]>(
    () => unit.transcript.flatMap((p) => p.sentences),
    [unit.transcript]
  );

  // Detect whether this unit has sentence-level timestamps
  const hasSentenceTimestamps = useMemo(
    () =>
      allSentences.some(
        (s) => s.startMs !== undefined && s.endMs !== undefined
      ),
    [allSentences]
  );

  // Per-question on-demand AnswerReviewPanel visibility (no /api/answer-check until clicked or submitted)
  const [checkedQuestionIds, setCheckedQuestionIds] = useState<Set<string>>(
    () => new Set()
  );
  const [openReviewQuestionIds, setOpenReviewQuestionIds] = useState<
    Set<string>
  >(() => new Set());

  const hasAnyZh = useMemo(
    () => allSentences.some((s) => Boolean(s.zh)),
    [allSentences]
  );

  // Mode-derived permissions
  const isStrictBlindExam =
    (studyMode === "exam" || studyMode === "wrong") && !unitSubmitted;
  const isReadingOnly = studyMode === "reading";
  const isAnalysisMode = studyMode === "analysis";
  const canShowAnswersMarks =
    (studyMode === "study" || studyMode === "exam" || studyMode === "wrong") &&
    unitSubmitted;
  const canShowAnalysisPanel =
    studyMode === "analysis" ||
    studyMode === "study" ||
    ((studyMode === "exam" || studyMode === "wrong") && unitSubmitted);
  const canInteractAnswer =
    (studyMode === "study" || studyMode === "exam" || studyMode === "wrong") &&
    !unitSubmitted;
  const allowWordLookup = !isStrictBlindExam;
  const allowShowZh = !isStrictBlindExam;
  const hideScriptCompletely = isStrictBlindExam;

  // Real exam continuous playback mode: active only in unsubmitted "exam" mode
  const isExamMode = studyMode === "exam" && !unitSubmitted;
  const isExamLocked = isExamMode && examSessionActive;
  const flaggedSet = useMemo(
    () => new Set(flaggedQuestionIds),
    [flaggedQuestionIds]
  );

  // Right pane tab switcher when both questions and analysis are available
  const [rightPaneView, setRightPaneView] = useState<"questions" | "analysis">(
    studyMode === "analysis" ? "analysis" : "questions"
  );

  useEffect(() => {
    if (studyMode === "analysis") {
      setRightPaneView("analysis");
    } else if (studyMode === "exam" || studyMode === "wrong") {
      setRightPaneView("questions");
    }
  }, [studyMode, unit.id]);

  // Unit-level standalone audio plays from 0ms to natural end unless explicit offsets are given
  const isStandaloneUnitAudio =
    Boolean(unit.audioFile?.trim()) &&
    unit.audioStartMs === undefined &&
    unit.audioEndMs === undefined;

  // Shared full-paper continuous audio without offsets
  const isSharedContinuousTrack =
    !unit.audioFile?.trim() &&
    Boolean(defaultAudioFile?.trim()) &&
    unit.audioStartMs === undefined &&
    unit.audioEndMs === undefined;

  // Whether the whole paper shares a single continuous audio file across units
  const isSinglePaperTrack =
    !unit.audioFile?.trim() && Boolean(defaultAudioFile?.trim());

  const sliceStartSec =
    isStandaloneUnitAudio || isSharedContinuousTrack
      ? 0
      : (unit.audioStartMs ?? 0) / 1000;
  const sliceEndSec =
    isStandaloneUnitAudio || isSharedContinuousTrack
      ? null
      : unit.audioEndMs !== undefined
        ? unit.audioEndMs / 1000
        : null;

  const audioFile = unit.audioFile?.trim() || defaultAudioFile?.trim() || "";
  const hasAudio =
    audioStatus !== undefined
      ? audioStatus === "ok" && Boolean(audioUrl)
      : audioFile.length > 0;
  const audioSrc = hasAudio
    ? (audioUrl ??
      `/api/papers/${encodeURIComponent(paperId)}/audio?file=${encodeURIComponent(audioFile)}`)
    : "";

  // Compute safe initial time (restore savedTimeSec across main-tab switches!)
  const resolveRestoredTime = useCallback(
    (candidate?: number) => {
      if (
        typeof candidate === "number" &&
        Number.isFinite(candidate) &&
        candidate >= sliceStartSec &&
        (sliceEndSec === null || candidate < sliceEndSec - 0.5)
      ) {
        return candidate;
      }
      return sliceStartSec;
    },
    [sliceStartSec, sliceEndSec]
  );

  const prevAudioSrcRef = useRef<string>(audioSrc);
  const currentSecRef = useRef<number>(resolveRestoredTime(savedTimeSec));
  const pendingSeekSecRef = useRef<number | null>(null);
  const autoPlayAfterRetryRef = useRef(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const playbackSrc = useMemo(
    () => buildRetryAudioSrc(audioSrc, retryNonce),
    [audioSrc, retryNonce]
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackState, setPlaybackState] = useState<AudioPlaybackState>("idle");
  const [stallTimedOut, setStallTimedOut] = useState(false);
  const stallTimerRef = useRef<number | null>(null);
  const [currentSec, setCurrentSec] = useState(() =>
    resolveRestoredTime(savedTimeSec)
  );
  const [dragPreviewRelSec, setDragPreviewRelSec] = useState<number | null>(null);
  const dragPreviewRelSecRef = useRef<number | null>(null);
  const isScrubbingRef = useRef(false);
  const [totalDurationSec, setTotalDurationSec] = useState(() =>
    typeof manifestDurationSec === "number" && manifestDurationSec > 0
      ? manifestDurationSec
      : 0
  );
  const [audioError, setAudioError] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1.0);

  const reportPlayFailure = useCallback((errorCode?: number | null) => {
    setIsPlaying(false);
    setAudioError(describeAudioFailure(errorCode ?? null));
  }, []);

  const dispatchAudioEvent = useCallback(
    (event: AudioPlaybackEvent, context?: { isPaused?: boolean }) => {
      setPlaybackState((prev) => reduceAudioPlaybackState(prev, event, context));
    },
    []
  );

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (playbackState === "buffering" || playbackState === "loading") {
      if (stallTimerRef.current === null) {
        stallTimerRef.current = window.setTimeout(() => {
          stallTimerRef.current = null;
          setStallTimedOut(true);
        }, STALL_TIMEOUT_MS);
      }
    } else {
      clearStallTimer();
      if (
        playbackState === "playing" ||
        playbackState === "ready" ||
        playbackState === "idle" ||
        playbackState === "ended" ||
        playbackState === "error"
      ) {
        setStallTimedOut(false);
      }
    }
  }, [playbackState, clearStallTimer]);

  useEffect(() => {
    return () => clearStallTimer();
  }, [clearStallTimer]);

  const safeSeekAudio = useCallback(
    (audio: HTMLAudioElement | null, targetSec: number): boolean => {
      if (!audio || audio.seekable.length === 0) return false;
      const minSeek = audio.seekable.start(0);
      const maxSeek = audio.seekable.end(audio.seekable.length - 1);
      if (
        !Number.isFinite(minSeek) ||
        !Number.isFinite(maxSeek) ||
        maxSeek <= minSeek
      ) {
        return false;
      }
      const clamped = Math.max(minSeek, Math.min(maxSeek, targetSec));
      audio.currentTime = clamped;
      return true;
    },
    []
  );

  // Blind listening mask: off in analysis/reading, optional in study
  const [blindMask, setBlindMask] = useState(
    hasAudio && studyMode === "study" && !unitSubmitted
  );
  const [peekedIds, setPeekedIds] = useState<Record<string, boolean>>({});
  const [showZh, setShowZh] = useState(false);

  // P1-1: Intensive Listening Dictation mode + keyboard shortcuts hint
  const [dictationMode, setDictationMode] = useState(false);
  const [dictationHint, setDictationHint] = useState(true);
  const [dictationAutoLoop, setDictationAutoLoop] = useState(true);
  const [dictationResetSeed, setDictationResetSeed] = useState(0);
  const [dictationSolvedMap, setDictationSolvedMap] = useState<
    Record<string, boolean>
  >({});
  const [showShortcutsHint, setShowShortcutsHint] = useState(false);

  // Sentence-loop & 3-level replay range state
  const [loopSentenceId, setLoopSentenceId] = useState<string | null>(null);
  const activeSentenceReplayEndSecRef = useRef<number | null>(null);
  const [replayRange, setReplayRange] = useState<ActiveReplayRange | null>(null);
  const [stemSpeakingNotice, setStemSpeakingNotice] = useState<string | null>(
    null
  );

  // Manual A-B loop state (fallback when timestamps are missing)
  const [pointA, setPointA] = useState<number | null>(null);
  const [pointB, setPointB] = useState<number | null>(null);
  const [abLoopActive, setAbLoopActive] = useState(false);

  const [highlightedSentenceIds, setHighlightedSentenceIds] = useState<string[]>(
    []
  );

  // Persist current listening timestamp on unmount or unit change so switching main tabs preserves progress!
  const onTimePersistRef = useRef(onTimePersist);
  onTimePersistRef.current = onTimePersist;
  const unitIdRef = useRef(unit.id);
  unitIdRef.current = unit.id;

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      onTimePersistRef.current?.(unitIdRef.current, currentSecRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Reset duration & audio playback ONLY when switching to a genuinely different audio file
  useEffect(() => {
    if (prevAudioSrcRef.current !== audioSrc) {
      prevAudioSrcRef.current = audioSrc;
      setRetryNonce(0);
      autoPlayAfterRetryRef.current = false;
      setTotalDurationSec(
        typeof manifestDurationSec === "number" && manifestDurationSec > 0
          ? manifestDurationSec
          : 0
      );
      setAudioError(null);
      setStallTimedOut(false);
      dispatchAudioEvent("reset");
      setIsPlaying(false);
      pendingSeekSecRef.current = null;
      activeSentenceReplayEndSecRef.current = null;
      const start = resolveRestoredTime(savedTimeSec);
      setCurrentSec(start);
      currentSecRef.current = start;
      setDragPreviewRelSec(null);
      dragPreviewRelSecRef.current = null;
      isScrubbingRef.current = false;
      setPointA(null);
      setPointB(null);
      setAbLoopActive(false);
    }
  }, [audioSrc, manifestDurationSec, resolveRestoredTime, savedTimeSec, dispatchAudioEvent]);

  // When unit changes, restore saved progress for the target unit (or sliceStartSec)
  useEffect(() => {
    const audio = audioRef.current;
    // In active exam continuous mode with a single paper-level track, never pause or seek on unit switches
    if (isExamLocked && isSinglePaperTrack) {
      setLoopSentenceId(null);
      activeSentenceReplayEndSecRef.current = null;
      setReplayRange(null);
      setPeekedIds({});
      setHighlightedSentenceIds([]);
      setCheckedQuestionIds(new Set());
      setOpenReviewQuestionIds(new Set());
      return;
    }

    if (!isSharedContinuousTrack) {
      const targetTime = resolveRestoredTime(savedTimeSec);
      if (audio) {
        if (isExamLocked && !isSinglePaperTrack) {
          // Multi-MP3 exam continuous mode: load next unit's audio and auto-play from start
          safeSeekAudio(audio, 0);
          audio.playbackRate = 1.0;
          audio
            .play()
            .then(() => {
              setIsPlaying(true);
              setAudioError(null);
            })
            .catch(() => {
              reportPlayFailure(audio.error?.code ?? null);
            });
        } else {
          audio.pause();
          if (audio.readyState >= 1) {
            safeSeekAudio(audio, targetTime);
          }
          setIsPlaying(false);
        }
      } else {
        setIsPlaying(false);
      }
      setCurrentSec(isExamLocked ? 0 : targetTime);
      currentSecRef.current = isExamLocked ? 0 : targetTime;
      setDragPreviewRelSec(null);
      dragPreviewRelSecRef.current = null;
      isScrubbingRef.current = false;
      setPointA(null);
      setPointB(null);
      setAbLoopActive(false);
    }
    setLoopSentenceId(null);
    activeSentenceReplayEndSecRef.current = null;
    setReplayRange(null);
    setPeekedIds({});
    setHighlightedSentenceIds([]);
    setCheckedQuestionIds(new Set());
    setOpenReviewQuestionIds(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit.id, isSharedContinuousTrack, sliceStartSec]);

  // Clear stale open/checked review panels when entering or retrying blind wrong mode
  useEffect(() => {
    if (studyMode === "wrong" && !unitSubmitted) {
      setCheckedQuestionIds(new Set());
      setOpenReviewQuestionIds(new Set());
    }
  }, [studyMode, unitSubmitted]);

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
        if (openReviewQuestionIds.has(id) || rightPaneView === "analysis") {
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
      if (rightPaneView === "questions" && !openReviewQuestionIds.has(id)) {
        continue;
      }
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
    rightPaneView,
    focusedQuestionId,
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
    setRightPaneView("questions");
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

  // Enforce 1.0x speed and clear any active loop when exam continuous session starts
  useEffect(() => {
    if (isExamLocked) {
      setSpeed(1.0);
      setLoopSentenceId(null);
      setReplayRange(null);
      setPointA(null);
      setPointB(null);
      setAbLoopActive(false);
      if (audioRef.current) {
        audioRef.current.playbackRate = 1.0;
      }
    }
  }, [isExamLocked]);

  // Switching from study mode into exam mode must pause any lingering study playback
  // so audio never continues running in the background at study speed before exam starts.
  useEffect(() => {
    if (isExamMode && !examSessionActive) {
      setSpeed(1.0);
      setLoopSentenceId(null);
      setReplayRange(null);
      setAbLoopActive(false);
      const audio = audioRef.current;
      if (audio) {
        if (!audio.paused) {
          audio.pause();
          setIsPlaying(false);
        }
        audio.playbackRate = 1.0;
      }
    }
  }, [isExamMode, examSessionActive]);

  // Sync default blind mask when studyMode / submission changes
  useEffect(() => {
    if (isReadingOnly || isAnalysisMode || unitSubmitted) {
      setBlindMask(false);
    } else if (studyMode === "study") {
      setBlindMask(false);
    } else {
      setBlindMask(hasAudio);
    }
  }, [studyMode, unitSubmitted, hasAudio, isReadingOnly, isAnalysisMode]);

  // Keep playbackRate synced
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = isExamLocked ? 1.0 : speed;
    }
  }, [speed, isExamLocked]);

  // Focus question on deep link / answer sheet click
  useEffect(() => {
    if (!focusedQuestionId) return;
    const el = questionRefs.current[focusedQuestionId];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (isAnalysisMode || canShowAnswersMarks) {
      const q = unit.questions.find((item) => item.id === focusedQuestionId);
      const evIds = q?.evidenceSentenceIds ?? [];
      if (evIds.length > 0) {
        setHighlightedSentenceIds(evIds);
      }
    }
  }, [
    focusedQuestionId,
    isAnalysisMode,
    canShowAnswersMarks,
    unit.questions,
  ]);

  const durationReady =
    (isExamLocked && isSinglePaperTrack ? totalDurationSec > 0 : sliceEndSec !== null || totalDurationSec > 0);
  const effectiveEndSec =
    isExamLocked && isSinglePaperTrack
      ? totalDurationSec > 0
        ? totalDurationSec
        : 1
      : sliceEndSec ?? (totalDurationSec > 0 ? totalDurationSec : sliceStartSec + 1);
  const displayStartSec = isExamLocked && isSinglePaperTrack ? 0 : sliceStartSec;
  const unitDurationSec = Math.max(1, effectiveEndSec - displayStartSec);
  const relativeSec = Math.max(
    0,
    Math.min(unitDurationSec, currentSec - displayStartSec)
  );
  // P0-B: the remaining time belongs to the audio track only and must never
  // render negative (the exam countdown lives in the workspace header).
  const remainingSec =
    Number.isFinite(unitDurationSec) && unitDurationSec > 0
      ? Math.max(0, unitDurationSec - relativeSec)
      : 0;

  // Resolve which unit corresponds to a given timestamp (ms) on a shared paper-level track
  const findUnitIdByTimeMs = useCallback(
    (timeMs: number): string | null => {
      const units = allListeningUnits ?? [];
      if (units.length === 0) return null;

      // 1. Direct match inside [audioStartMs, audioEndMs)
      for (const u of units) {
        if (u.audioStartMs !== undefined) {
          const start = u.audioStartMs;
          const end = u.audioEndMs ?? Number.POSITIVE_INFINITY;
          if (timeMs >= start && timeMs < end) {
            return u.id;
          }
        }
      }

      // 2. Fallback: match by sentence timestamps inside unit transcript
      for (const u of units) {
        const sents = u.transcript.flatMap((p) => p.sentences);
        const timed = sents.filter(
          (s) => s.startMs !== undefined && s.endMs !== undefined
        );
        if (timed.length > 0) {
          const minStart = Math.min(...timed.map((s) => s.startMs!));
          const maxEnd = Math.max(...timed.map((s) => s.endMs!));
          if (timeMs >= minStart - 500 && timeMs <= maxEnd + 1500) {
            return u.id;
          }
        }
      }

      return null;
    },
    [allListeningUnits]
  );

  const activeSentenceId = useMemo(() => {
    if (!hasSentenceTimestamps) return null;
    const ms = currentSec * 1000;
    const hit = allSentences.find(
      (s) =>
        s.startMs !== undefined &&
        s.endMs !== undefined &&
        ms >= s.startMs - 80 &&
        ms <= s.endMs + 120
    );
    return hit?.id ?? null;
  }, [hasSentenceTimestamps, currentSec, allSentences]);

  const handleTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const t = audio.currentTime;
    setCurrentSec(t);
    currentSecRef.current = t;
    onTimePersistRef.current?.(unit.id, t);

    // Exam continuous playback mode: never pause/rewind at sliceEndSec; report track position to parent
    if (isExamLocked) {
      const matchedUnitId = isSinglePaperTrack
        ? findUnitIdByTimeMs(t * 1000)
        : unit.id;
      onExamTrackTimeUpdate?.(t, matchedUnitId);
      return;
    }

    // 0. 3-level precision replay range (answer sentence / context window)
    if (replayRange) {
      if (t >= replayRange.endSec) {
        if (replayRange.loop) {
          safeSeekAudio(audio, replayRange.startSec);
          return;
        } else {
          audio.pause();
          setIsPlaying(false);
          setReplayRange(null);
          return;
        }
      }
    }

    // 1. Single-sentence loop (timestamped mode)
    if (hasSentenceTimestamps && loopSentenceId) {
      const target = allSentences.find((s) => s.id === loopSentenceId);
      if (target?.startMs !== undefined && target?.endMs !== undefined) {
        if (t >= target.endMs / 1000) {
          safeSeekAudio(audio, target.startMs / 1000);
          return;
        }
      }
    } else if (
      hasSentenceTimestamps &&
      activeSentenceReplayEndSecRef.current !== null &&
      t >= activeSentenceReplayEndSecRef.current
    ) {
      // Single-sentence non-loop replay stops cleanly at sentence endMs
      audio.pause();
      setIsPlaying(false);
      activeSentenceReplayEndSecRef.current = null;
      return;
    }

    // 2. Manual A-B loop (fallback mode)
    if (
      !hasSentenceTimestamps &&
      abLoopActive &&
      pointA !== null &&
      pointB !== null &&
      pointB > pointA
    ) {
      if (t >= pointB || t < pointA - 0.25) {
        safeSeekAudio(audio, pointA);
        return;
      }
    }

    // 3. Respect unit audio slice end (non-exam modes only)
    if (sliceEndSec !== null && t >= sliceEndSec) {
      audio.pause();
      safeSeekAudio(audio, sliceStartSec);
      currentSecRef.current = sliceStartSec;
      setCurrentSec(sliceStartSec);
      setIsPlaying(false);
    }
  };

  const handleAudioEnded = () => {
    setIsPlaying(false);
    activeSentenceReplayEndSecRef.current = null;
    setReplayRange(null);
    if (isExamLocked) {
      // Multi-unit standalone MP3s: auto-advance to next unit and keep playing
      if (!isSinglePaperTrack && onExamUnitEnded) {
        const advanced = onExamUnitEnded(unit.id);
        if (advanced) {
          return;
        }
      }
      // Entire paper audio finished
      onExamAllAudioFinished?.();
      return;
    }
    setLoopSentenceId(null);
    setCurrentSec(sliceStartSec);
    currentSecRef.current = sliceStartSec;
  };

  const startExamContinuousPlay = () => {
    const audio = audioRef.current;
    if (!audio || isExamLocked) return;
    if (audio.readyState === 0) {
      audio.load();
    }
    const startSec = isSinglePaperTrack ? 0 : sliceStartSec;
    if (!safeSeekAudio(audio, startSec) && startSec > 0) {
      pendingSeekSecRef.current = startSec;
    }
    audio.playbackRate = 1.0;
    setSpeed(1.0);
    setCurrentSec(startSec);
    currentSecRef.current = startSec;
    audio
      .play()
      .then(() => {
        onExamSessionStart?.();
        setIsPlaying(true);
        setAudioError(null);
      })
      .catch(() => {
        setIsPlaying(false);
        setAudioError(
          "浏览器未能开始考试播放，请再点一次「开始考试播放」，或检查网络后重试。你的作答不会丢。"
        );
      });
  };

  const togglePlay = () => {
    // In exam mode, pausing or re-playing after session starts is forbidden
    if (isExamMode) {
      if (!examSessionActive && !examAudioFinished) {
        startExamContinuousPlay();
      }
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      activeSentenceReplayEndSecRef.current = null;
      setIsPlaying(false);
    } else {
      if (audio.readyState === 0) {
        audio.load();
      }
      if (
        !isSharedContinuousTrack &&
        (audio.currentTime < sliceStartSec ||
          (sliceEndSec !== null && audio.currentTime >= sliceEndSec))
      ) {
        if (!safeSeekAudio(audio, sliceStartSec) && sliceStartSec > 0) {
          pendingSeekSecRef.current = sliceStartSec;
        }
      }
      audio.playbackRate = speed;
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setAudioError(null);
        })
        .catch(() => {
          setIsPlaying(false);
          setAudioError(
            "浏览器未能播放音频，请再点一次播放，或检查网络后重试。你的作答不会丢。"
          );
        });
    }
  };

  const seekRelativeToUnit = useCallback(
    (nextRelativeSec: number) => {
      if (isExamLocked) return;
      const audio = audioRef.current;
      const clamped = Math.max(0, Math.min(unitDurationSec, nextRelativeSec));
      const absolute = sliceStartSec + clamped;
      setReplayRange(null);
      activeSentenceReplayEndSecRef.current = null;
      if (audio) {
        if (!safeSeekAudio(audio, absolute)) {
          return;
        }
      }
      setCurrentSec(absolute);
      currentSecRef.current = absolute;
      onTimePersistRef.current?.(unit.id, absolute);
    },
    [isExamLocked, unitDurationSec, sliceStartSec, safeSeekAudio, unit.id]
  );

  const commitScrubPreview = useCallback(() => {
    const preview = dragPreviewRelSecRef.current;
    if (!isScrubbingRef.current && preview === null) return;
    isScrubbingRef.current = false;
    dragPreviewRelSecRef.current = null;
    setDragPreviewRelSec(null);
    if (preview !== null) {
      seekRelativeToUnit(preview);
    }
  }, [seekRelativeToUnit]);

  useEffect(() => {
    if (dragPreviewRelSec === null) return;
    const handlePointerFinish = () => commitScrubPreview();
    window.addEventListener("pointerup", handlePointerFinish);
    window.addEventListener("pointercancel", handlePointerFinish);
    return () => {
      window.removeEventListener("pointerup", handlePointerFinish);
      window.removeEventListener("pointercancel", handlePointerFinish);
    };
  }, [dragPreviewRelSec, commitScrubPreview]);

  const nudgeSec = (delta: number) => {
    if (isExamLocked) return;
    seekRelativeToUnit(relativeSec + delta);
  };

  const playSentence = (sentence: Sentence, enableLoop = false) => {
    if (isExamLocked) return;
    const audio = audioRef.current;
    if (!audio || sentence.startMs === undefined) return;
    setReplayRange(null);
    const targetSec = sentence.startMs / 1000;
    if (audio.readyState === 0) {
      audio.load();
    }
    if (!safeSeekAudio(audio, targetSec)) {
      pendingSeekSecRef.current = targetSec;
    }
    audio.playbackRate = speed;
    setCurrentSec(targetSec);
    currentSecRef.current = targetSec;
    if (enableLoop) {
      setLoopSentenceId(sentence.id);
      activeSentenceReplayEndSecRef.current = null;
    } else {
      setLoopSentenceId(null);
      activeSentenceReplayEndSecRef.current =
        sentence.endMs !== undefined ? sentence.endMs / 1000 : null;
    }
    audio
      .play()
      .then(() => {
        setIsPlaying(true);
        setAudioError(null);
      })
      .catch(() => {
        reportPlayFailure(audio.error?.code ?? null);
      });
  };

  const handleRetryAudio = () => {
    if (!hasAudio) return;
    pendingSeekSecRef.current =
      currentSecRef.current > sliceStartSec
        ? currentSecRef.current
        : sliceStartSec;
    autoPlayAfterRetryRef.current = true;
    setStallTimedOut(false);
    setAudioError(null);
    setIsPlaying(false);
    dispatchAudioEvent("loadstart");
    setRetryNonce((n) => n + 1);
  };

  const handleReadTranscriptAction = () => {
    setBlindMask(false);
    onReadTranscript?.();
    window.requestAnimationFrame(() => {
      transcriptSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  const scrollToSentence = (sentenceId: string) => {
    const el = sentenceRefs.current[sentenceId];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  /**
   * 3-level Precision Replay:
   * - "answer": jump to exact answerSentenceIds range (optional loop)
   * - "context": jump to contextSentenceIds range (answer + surrounding sentences)
   */
  const handleReplaySentences = useCallback(
    (sentenceIds: string[], tier: "answer" | "context", loop: boolean) => {
      if (isExamLocked || sentenceIds.length === 0) return;
      setBlindMask(false);
      setHighlightedSentenceIds(sentenceIds);
      scrollToSentence(sentenceIds[0]);

      const timed = sentenceIds
        .map((id) => allSentences.find((s) => s.id === id))
        .filter(
          (s): s is Sentence =>
            Boolean(s) && s!.startMs !== undefined && s!.endMs !== undefined
        );

      const audio = audioRef.current;
      if (!audio || timed.length === 0) return;

      const minStartSec = Math.min(...timed.map((s) => s.startMs! / 1000));
      const maxEndSec = Math.max(...timed.map((s) => s.endMs! / 1000));

      setLoopSentenceId(null);
      activeSentenceReplayEndSecRef.current = null;
      setReplayRange({
        startSec: minStartSec,
        endSec: Math.max(minStartSec + 0.5, maxEndSec + 0.15),
        loop,
        label: tier === "answer" ? "答案句" : "答案范围（含上下文）",
        sentenceIds,
      });

      if (!safeSeekAudio(audio, minStartSec)) {
        pendingSeekSecRef.current = minStartSec;
      }
      audio.playbackRate = speed;
      setCurrentSec(minStartSec);
      currentSecRef.current = minStartSec;
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setAudioError(null);
        })
        .catch(() => {
          reportPlayFailure(audio.error?.code ?? null);
        });
    },
    [allSentences, speed, isExamLocked, safeSeekAudio, reportPlayFailure]
  );

  /**
   * Replay answer sentence using audioRange from /api/answer-check (or fallback to sentenceIds).
   */
  const handleReplayAudioRange = useCallback(
    (
      audioRange: AnswerCheckAudioRange | null,
      evidenceSentenceIds: string[]
    ) => {
      if (isExamLocked) return;
      setBlindMask(false);
      if (evidenceSentenceIds.length > 0) {
        setHighlightedSentenceIds(evidenceSentenceIds);
        scrollToSentence(evidenceSentenceIds[0]);
      }
      const audio = audioRef.current;
      if (audioRange && audio) {
        const startSec = audioRange.startMs / 1000;
        const endSec = Math.max(startSec + 0.5, audioRange.endMs / 1000 + 0.15);
        setLoopSentenceId(null);
        activeSentenceReplayEndSecRef.current = null;
        setReplayRange({
          startSec,
          endSec,
          loop: false,
          label: "答案句",
          sentenceIds: evidenceSentenceIds,
        });
        if (!safeSeekAudio(audio, startSec)) {
          pendingSeekSecRef.current = startSec;
        }
        audio.playbackRate = speed;
        setCurrentSec(startSec);
        currentSecRef.current = startSec;
        audio
          .play()
          .then(() => {
            setIsPlaying(true);
            setAudioError(null);
          })
          .catch(() => {
            reportPlayFailure(audio.error?.code ?? null);
          });
        return;
      }
      if (evidenceSentenceIds.length > 0) {
        handleReplaySentences(evidenceSentenceIds, "answer", false);
      }
    },
    [
      handleReplaySentences,
      isExamLocked,
      safeSeekAudio,
      speed,
      reportPlayFailure,
    ]
  );

  /**
   * Tier 3 Replay: Stem replay via Web Speech API (en-US) fallback when no stem audio timestamp exists.
   */
  const handleReplayStem = useCallback(
    (question: ObjectiveQuestion) => {
      if (isExamLocked) return;
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setIsPlaying(false);
      }

      const speakText =
        question.prompt?.trim() ||
        `Question ${question.number}. Please choose the best answer from the four options.`;

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(speakText);
        utter.lang = "en-US";
        utter.rate = 0.96;
        utter.onstart = () =>
          setStemSpeakingNotice(`正在朗读第 ${question.number} 题题干（en-US）…`);
        utter.onend = () => setStemSpeakingNotice(null);
        utter.onerror = () => setStemSpeakingNotice(null);
        window.speechSynthesis.speak(utter);
      } else {
        setStemSpeakingNotice("当前浏览器不支持语音合成朗读题干。");
        setTimeout(() => setStemSpeakingNotice(null), 2500);
      }
    },
    [isExamLocked]
  );

  const handleSetPointA = () => {
    if (isExamLocked) return;
    setPointA(currentSec);
    if (pointB !== null && pointB <= currentSec) {
      setPointB(null);
      setAbLoopActive(false);
    }
  };

  const handleSetPointB = () => {
    if (isExamLocked) return;
    const a = pointA ?? sliceStartSec;
    if (currentSec <= a + 0.3) return;
    setPointA(a);
    setPointB(currentSec);
    setAbLoopActive(true);
    if (audioRef.current) {
      const audio = audioRef.current;
      safeSeekAudio(audio, a);
      if (!isPlaying) {
        audio
          .play()
          .then(() => {
            setIsPlaying(true);
            setAudioError(null);
          })
          .catch(() => {
            reportPlayFailure(audio.error?.code ?? null);
          });
      }
    }
  };

  const clearAbLoop = () => {
    setPointA(null);
    setPointB(null);
    setAbLoopActive(false);
  };

  const pointAPercent =
    pointA !== null
      ? Math.max(
          0,
          Math.min(100, ((pointA - sliceStartSec) / unitDurationSec) * 100)
        )
      : null;
  const pointBPercent =
    pointB !== null
      ? Math.max(
          0,
          Math.min(100, ((pointB - sliceStartSec) / unitDurationSec) * 100)
        )
      : null;

  const displayedRelativeSec = dragPreviewRelSec ?? relativeSec;
  const progressPercent = durationReady
    ? Math.max(0, Math.min(100, (displayedRelativeSec / unitDurationSec) * 100))
    : 0;

  // Reset dictation progress when switching listening units
  useEffect(() => {
    setDictationSolvedMap({});
    setDictationResetSeed((s) => s + 1);
  }, [unit.id]);

  const handleDictationSentenceStatus = useCallback(
    (sentenceId: string, solved: boolean) => {
      setDictationSolvedMap((prev) =>
        prev[sentenceId] === solved ? prev : { ...prev, [sentenceId]: solved }
      );
    },
    []
  );

  const dictationSolvedCount = useMemo(
    () => Object.values(dictationSolvedMap).filter(Boolean).length,
    [dictationSolvedMap]
  );

  // P1-1: Desktop intensive-listening keyboard shortcuts (disabled in strict exam or while typing)
  const shortcutHandlersRef = useRef({
    togglePlay,
    nudgeSec,
    playSentence,
    activeSentenceId,
    loopSentenceId,
    speed,
    allSentences,
    hasSentenceTimestamps,
  });
  shortcutHandlersRef.current = {
    togglePlay,
    nudgeSec,
    playSentence,
    activeSentenceId,
    loopSentenceId,
    speed,
    allSentences,
    hasSentenceTimestamps,
  };

  useEffect(() => {
    if (!hasAudio || isExamMode || isExamLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      const h = shortcutHandlersRef.current;

      // Allow Alt+R even while typing in a dictation blank to replay current sentence
      if (e.altKey && (e.key === "r" || e.key === "R")) {
        e.preventDefault();
        const cur =
          h.allSentences.find((s) => s.id === h.activeSentenceId) ??
          h.allSentences[0];
        if (cur && cur.startMs !== undefined) {
          h.playSentence(cur, h.loopSentenceId === cur.id);
        }
        return;
      }

      if (isTyping || e.altKey) return;

      if (e.code === "Space") {
        e.preventDefault();
        h.togglePlay();
        return;
      }

      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        if (h.hasSentenceTimestamps) {
          const timed = h.allSentences.filter((s) => s.startMs !== undefined);
          if (timed.length > 0) {
            const curIdx = timed.findIndex((s) => s.id === h.activeSentenceId);
            const nextIdx =
              curIdx < 0
                ? 0
                : Math.max(0, Math.min(timed.length - 1, curIdx + dir));
            h.playSentence(timed[nextIdx], false);
            return;
          }
        }
        h.nudgeSec(dir * 5);
        return;
      }

      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        const cur =
          h.allSentences.find((s) => s.id === h.activeSentenceId) ??
          h.allSentences[0];
        if (cur && cur.startMs !== undefined) {
          h.playSentence(cur, h.loopSentenceId === cur.id);
        } else {
          h.nudgeSec(-3);
        }
        return;
      }

      if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        if (!h.hasSentenceTimestamps) return;
        const cur =
          h.allSentences.find((s) => s.id === h.activeSentenceId) ??
          h.allSentences[0];
        if (!cur || cur.startMs === undefined) return;
        if (h.loopSentenceId === cur.id) {
          setLoopSentenceId(null);
        } else {
          h.playSentence(cur, true);
        }
        return;
      }

      if (e.key === "[" || e.key === "]") {
        e.preventDefault();
        const curIdx = SPEEDS.indexOf(h.speed);
        const safeIdx = curIdx >= 0 ? curIdx : SPEEDS.indexOf(1.0);
        const nextIdx = Math.max(
          0,
          Math.min(SPEEDS.length - 1, safeIdx + (e.key === "]" ? 1 : -1))
        );
        setSpeed(SPEEDS[nextIdx]);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasAudio, isExamMode, isExamLocked]);

  const activeListeningStep: "blind" | "dictation" | "en" | "bilingual" =
    blindMask
      ? "blind"
      : dictationMode
        ? "dictation"
        : showZh && hasAnyZh
          ? "bilingual"
          : "en";

  const applyListeningStep = (
    step: "blind" | "dictation" | "en" | "bilingual"
  ) => {
    if (step === "blind") {
      setBlindMask(true);
      setDictationMode(false);
      setShowZh(false);
      setPeekedIds({});
    } else if (step === "dictation") {
      setBlindMask(false);
      setDictationMode(true);
      setShowZh(false);
      setPeekedIds({});
    } else if (step === "en") {
      setBlindMask(false);
      setDictationMode(false);
      setShowZh(false);
    } else {
      setBlindMask(false);
      setDictationMode(false);
      setShowZh(true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Hidden native audio element — mounted only when audioUrl is playable */}
      {hasAudio && (
        <audio
          key={playbackSrc}
          ref={audioRef}
          src={playbackSrc}
          preload="metadata"
          onLoadStart={() => {
            setStallTimedOut(false);
            setAudioError(null);
            dispatchAudioEvent("loadstart");
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setTotalDurationSec(el.duration);
            }
            el.playbackRate = isExamLocked ? 1.0 : speed;
            const queuedSeek = pendingSeekSecRef.current;
            pendingSeekSecRef.current = null;
            const shouldAutoPlayRetry = autoPlayAfterRetryRef.current;
            autoPlayAfterRetryRef.current = false;
            if (queuedSeek !== null) {
              if (safeSeekAudio(el, queuedSeek)) {
                setCurrentSec(queuedSeek);
                currentSecRef.current = queuedSeek;
              }
            } else if (isExamLocked && !isSinglePaperTrack) {
              safeSeekAudio(el, 0);
              setCurrentSec(0);
              currentSecRef.current = 0;
              el.play()
                .then(() => setIsPlaying(true))
                .catch(() => reportPlayFailure(el.error?.code ?? null));
            } else if (!isExamMode) {
              const restoreTarget = resolveRestoredTime(currentSecRef.current);
              if (restoreTarget > 0 && safeSeekAudio(el, restoreTarget)) {
                setCurrentSec(restoreTarget);
              }
            }
            setAudioError(null);
            dispatchAudioEvent("loadedmetadata");
            if (shouldAutoPlayRetry) {
              el.playbackRate = isExamLocked ? 1.0 : speed;
              el.play()
                .then(() => {
                  setIsPlaying(true);
                  setAudioError(null);
                  dispatchAudioEvent("playing");
                })
                .catch(() => {
                  reportPlayFailure(el.error?.code ?? null);
                });
            }
          }}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setTotalDurationSec(d);
            }
          }}
          onWaiting={() => dispatchAudioEvent("waiting")}
          onStalled={() => dispatchAudioEvent("stalled")}
          onPlaying={() => {
            setIsPlaying(true);
            setAudioError(null);
            setStallTimedOut(false);
            dispatchAudioEvent("playing");
          }}
          onPause={() => {
            setIsPlaying(false);
            dispatchAudioEvent("pause");
          }}
          onSeeked={(e) => {
            const el = e.currentTarget;
            setCurrentSec(el.currentTime);
            currentSecRef.current = el.currentTime;
            dispatchAudioEvent("seeked", { isPaused: el.paused });
          }}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => {
            dispatchAudioEvent("ended");
            handleAudioEnded();
          }}
          onError={(e) => {
            setIsPlaying(false);
            autoPlayAfterRetryRef.current = false;
            setAudioError(
              describeAudioFailure(e.currentTarget.error?.code ?? null)
            );
            dispatchAudioEvent("error");
          }}
        />
      )}

      {/* Audio Control Bar (sticky so controls stay reachable while scrolling) */}
      <section
        className={`sticky z-20 max-w-full overflow-x-hidden rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)]/95 p-4 shadow-sm backdrop-blur ${stickyTopClassName}`}
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                isExamMode
                  ? "bg-amber-100 text-amber-800"
                  : "bg-[var(--accent-soft)] text-[var(--accent)]"
              }`}
            >
              <Headphones className="h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--accent)]">
                  {unit.sectionLabel}
                </span>
                {isExamMode ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      !hasAudio
                        ? "bg-amber-50 text-amber-800"
                        : examAudioFinished
                          ? "bg-emerald-50 text-emerald-700"
                          : examSessionActive
                            ? "bg-rose-50 text-rose-700"
                            : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {!hasAudio
                      ? audioStatus === "disabled"
                        ? "音频服务暂停 · 可看原文练习"
                        : "暂无音频 · 仅显示原文与题目"
                      : examAudioFinished
                        ? "全真模考音频已播完 · 可随时交卷"
                        : examSessionActive
                          ? "全真考场连播中 · 播控已锁定"
                          : "全真考场连播就绪 · 整卷一镜到底"}
                  </span>
                ) : (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      !hasAudio
                        ? "bg-amber-50 text-amber-800"
                        : hasSentenceTimestamps
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-[var(--paper-subtle)] text-[var(--ink-muted)]"
                    }`}
                  >
                    {!hasAudio
                      ? audioStatus === "disabled"
                        ? "音频服务暂停 · 可看原文练习"
                        : "暂无音频 · 仅显示原文与题目"
                      : hasSentenceTimestamps
                        ? "句级同步 · 点句跳转与单句循环"
                        : "手动 A-B 复读模式"}
                  </span>
                )}
                {hasAudio && !isExamMode && isSharedContinuousTrack && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    整卷连续音轨 · 切篇不断播
                  </span>
                )}
              </div>
              <h2 className="text-base font-bold text-[var(--ink)]">
                {unit.title}
              </h2>
            </div>
          </div>

          {/* Right-side Controls: Exam actions OR Speed + Script Mask + Bilingual Toggles */}
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {isExamMode && hasAudio ? (
              <>
                {examSessionActive && examManualBrowsing && onExamResumeFollow && (
                  <button
                    type="button"
                    onClick={onExamResumeFollow}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95"
                    title="你正在手动预读其他篇目，点击切回当前音频播放位置"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>回到跟随当前</span>
                  </button>
                )}

                {examSessionActive && (
                  <span
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900"
                    title="真实考场环境：原速 1.0x 连续播放，禁止暂停、拖拽与倍速"
                  >
                    <Lock className="h-3 w-3" />
                    <span>1.0x 锁定</span>
                  </span>
                )}

                {(examSessionActive || examAudioFinished) && onExamForceSubmit && (
                  <button
                    type="button"
                    onClick={onExamForceSubmit}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                    title="放弃继续听音并立即交卷进入复盘"
                  >
                    <LogOut className="h-3 w-3" />
                    <span>放弃模考 / 强制交卷</span>
                  </button>
                )}
              </>
            ) : (
              <>
                {hasAudio && (
                  <div className="flex items-center rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] p-0.5 text-xs">
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`rounded-md px-2 py-1 font-medium transition ${
                          speed === s
                            ? "bg-[var(--accent)] text-white"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>
                )}

                {!hideScriptCompletely && (
                  <div
                    className="flex items-center rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] p-0.5 text-xs"
                    role="group"
                    aria-label="四步精听切换"
                  >
                    {hasAudio && !isReadingOnly && (
                      <button
                        type="button"
                        onClick={() => applyListeningStep("blind")}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                          activeListeningStep === "blind"
                            ? "bg-[var(--accent)] text-white"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        }`}
                      >
                        <EyeOff className="h-3 w-3" />
                        <span>盲听</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => applyListeningStep("dictation")}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                        activeListeningStep === "dictation"
                          ? "bg-[var(--accent)] text-white"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <Keyboard className="h-3 w-3" />
                      <span>挖空听写</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => applyListeningStep("en")}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                        activeListeningStep === "en"
                          ? "bg-[var(--accent)] text-white"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      <span>英文</span>
                    </button>
                    {allowShowZh && hasAnyZh && (
                      <button
                        type="button"
                        onClick={() => applyListeningStep("bilingual")}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                          activeListeningStep === "bilingual"
                            ? "bg-[var(--accent)] text-white"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        }`}
                      >
                        <Languages className="h-3 w-3" />
                        <span>双语</span>
                      </button>
                    )}
                  </div>
                )}

                {hasAudio && (
                  <button
                    type="button"
                    onClick={() => setShowShortcutsHint((v) => !v)}
                    className={`hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition sm:inline-flex ${
                      showShortcutsHint
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                    title="查看桌面端精听快捷键"
                  >
                    <Keyboard className="h-3.5 w-3.5" />
                    <span>快捷键</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {!hasAudio && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            <span>
              {audioStatus === "disabled"
                ? "音频服务暂停，可看原文练习。"
                : "本卷暂无音频，可做阅读/写作/翻译，或直接看原文练习。"}
            </span>
            <button
              type="button"
              onClick={handleReadTranscriptAction}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
            >
              查看听力原文
            </button>
          </div>
        )}

        {hasAudio &&
          (playbackState === "buffering" || playbackState === "loading") &&
          !stallTimedOut &&
          !audioError && (
            <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {playbackState === "loading" ? "音频加载中…" : "音频缓冲中…"}
            </div>
          )}

        {hasAudio && (stallTimedOut || playbackState === "error" || Boolean(audioError)) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-[var(--wrong-soft)] px-3.5 py-2.5 text-xs text-[var(--wrong)]">
            <span>{audioError ? audioError : AUDIO_STALL_TIMEOUT_MESSAGE}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRetryAudio}
                className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-50"
              >
                重试加载
              </button>
              <button
                type="button"
                onClick={handleReadTranscriptAction}
                className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                查看听力原文
              </button>
            </div>
          </div>
        )}

        {stemSpeakingNotice && (
          <div className="mt-2.5 flex items-center justify-between rounded-lg bg-sky-50 px-3 py-1.5 text-xs text-sky-900">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Volume2 className="h-3.5 w-3.5" />
              {stemSpeakingNotice}
            </span>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && "speechSynthesis" in window) {
                  window.speechSynthesis.cancel();
                }
                setStemSpeakingNotice(null);
              }}
              className="font-semibold underline"
            >
              停止朗读
            </button>
          </div>
        )}

        {/* Transport & Progress Bar */}
        {hasAudio && (
          <>
            {isExamMode ? (
              /* Real Exam Continuous Playback Bar: locked transport + read-only progress */
              <div className="mt-3 flex flex-col gap-2.5 sm:mt-4 sm:flex-row sm:items-center sm:gap-3">
                {!examSessionActive && !examAudioFinished ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={startExamContinuousPlay}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700"
                    >
                      <Play className="h-4 w-4" />
                      <span>开始考试播放（整卷连播）</span>
                    </button>
                    {onSkipListeningExam && (
                      <button
                        type="button"
                        onClick={onSkipListeningExam}
                        className="inline-flex shrink-0 items-center justify-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs font-medium text-[var(--ink-muted)] transition hover:border-amber-300 hover:text-amber-900"
                      >
                        跳过听力（仅测阅读）
                      </button>
                    )}
                  </div>
                ) : examSessionActive ? (
                  <div className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
                    <Radio className="h-4 w-4 animate-pulse" />
                    <span>考场连播中 · 不可暂停/回退</span>
                  </div>
                ) : (
                  <div className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>整卷听力已播放完毕</span>
                  </div>
                )}

                {/* Read-only Progress Display (no scrubbing allowed) */}
                <div className="flex w-full items-center gap-2.5 sm:flex-1 sm:gap-3">
                  <span className="w-11 text-right font-mono text-xs text-[var(--ink-muted)]">
                    {formatSec(relativeSec)}
                  </span>
                  <div
                    role="progressbar"
                    aria-label="考试听力总进度（只读）"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(unitDurationSec)}
                    aria-valuenow={Math.round(relativeSec)}
                    className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--paper-subtle)]"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-200 ${
                        examAudioFinished ? "bg-emerald-600" : "bg-amber-600"
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <span className="shrink-0 font-mono text-xs text-[var(--ink-muted)]">
                    {durationReady
                      ? `剩余 ${formatSec(remainingSec)}`
                      : "--:--"}
                  </span>
                </div>
              </div>
            ) : (
              /* Free Practice Transport & Scrubber (study / analysis / reading / wrong) */
              <div className="mt-3 flex flex-col gap-2.5 sm:mt-4 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => nudgeSec(-5)}
                    className="rounded-lg border border-[var(--paper-border)] p-2 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                    title="后退 5 秒"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-xs transition hover:brightness-95"
                    aria-label={isPlaying ? "暂停" : "播放"}
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-[1px]" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeSec(5)}
                    className="rounded-lg border border-[var(--paper-border)] p-2 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                    title="快进 5 秒"
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>
                </div>

                {/* Scrubber with optional A-B visual range */}
                <div className="relative flex w-full items-center gap-2.5 sm:flex-1 sm:gap-3">
                  <span className="w-10 text-right font-mono text-xs text-[var(--ink-muted)]">
                    {formatSec(displayedRelativeSec)}
                  </span>
                  <div className="relative flex-1">
                    {!hasSentenceTimestamps &&
                      pointAPercent !== null &&
                      pointBPercent !== null && (
                        <div
                          className="pointer-events-none absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-[var(--accent)]/35"
                          style={{
                            left: `${pointAPercent}%`,
                            width: `${Math.max(1, pointBPercent - pointAPercent)}%`,
                          }}
                        />
                      )}
                    <input
                      type="range"
                      min={0}
                      max={unitDurationSec}
                      step={0.1}
                      value={displayedRelativeSec}
                      onPointerDown={() => {
                        isScrubbingRef.current = true;
                        dragPreviewRelSecRef.current = relativeSec;
                        setDragPreviewRelSec(relativeSec);
                      }}
                      onChange={(e) => {
                        const nextRel = Number(e.target.value);
                        if (isScrubbingRef.current) {
                          dragPreviewRelSecRef.current = nextRel;
                          setDragPreviewRelSec(nextRel);
                        } else {
                          seekRelativeToUnit(nextRel);
                        }
                      }}
                      onPointerUp={commitScrubPreview}
                      onPointerCancel={commitScrubPreview}
                      className="relative z-10 w-full cursor-pointer accent-[var(--accent)]"
                      aria-label="音频进度条"
                    />
                  </div>
                  <span className="w-11 font-mono text-xs text-[var(--ink-muted)]">
                    {durationReady ? formatSec(unitDurationSec) : "--:--"}
                  </span>
                </div>
              </div>
            )}

            {/* Exam Mode Guidance Banner */}
            {showShortcutsHint && !isExamMode && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-[11px] text-[var(--ink-muted)]">
                <span>
                  <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    Space
                  </kbd>{" "}
                  播放/暂停
                </span>
                <span>
                  <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    ←
                  </kbd>{" "}
                  /{" "}
                  <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    →
                  </kbd>{" "}
                  {hasSentenceTimestamps ? "上一句/下一句" : "快退/快进 5 秒"}
                </span>
                <span>
                  <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    R
                  </kbd>{" "}
                  重听当前句（输入中按 Alt+R）
                </span>
                <span>
                  <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    L
                  </kbd>{" "}
                  单句循环开关
                </span>
                <span>
                  <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    [
                  </kbd>{" "}
                  /{" "}
                  <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    ]
                  </kbd>{" "}
                  调节倍速
                </span>
              </div>
            )}

            {isExamMode && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-1.5 text-[11px] text-amber-950">
                <span>
                  {examAudioFinished
                    ? "全套听力音频已播放完毕，请核对答题卡后点击底部「整卷交卷」（交卷后立即解锁完整原文、深度精析与三级精准回听）。"
                    : examSessionActive
                      ? examManualBrowsing
                        ? "当前处于「考场预读」浏览状态，音轨仍在后台连播；点击右上角「回到跟随当前」可恢复自动切篇。"
                        : "系统正随音轨自动切换当前 Section 与题组；你也可以随时点击上方篇目标签提前预读后续题目选项。"
                      : "点击「开始考试播放」后，音频将从 Section A 第一篇一镜到底播至 Section C 结束，中途不可暂停、拖拽或倍速。"}
                </span>
              </div>
            )}

            {/* Active 3-Level Replay Banner (disabled in exam mode) */}
            {!isExamMode && replayRange && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-950 ring-1 ring-amber-200">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Crosshair className="h-3.5 w-3.5 text-amber-700" />
                  <span>
                    正在精准回听「{replayRange.label}」
                    {replayRange.loop ? "（循环中）" : ""}
                  </span>
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setReplayRange((prev) =>
                        prev ? { ...prev, loop: !prev.loop } : null
                      )
                    }
                    className="inline-flex items-center gap-1 font-semibold text-amber-800 underline"
                  >
                    <Repeat className="h-3 w-3" />
                    <span>{replayRange.loop ? "关闭循环" : "开启循环"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplayRange(null)}
                    className="font-semibold underline"
                  >
                    退出回听
                  </button>
                </div>
              </div>
            )}

            {/* Mode-specific secondary bar: Sentence loop OR Manual A-B Loop (hidden in exam mode) */}
            {!isExamMode &&
              (hasSentenceTimestamps ? (
                loopSentenceId && (
                  <div className="mt-2.5 flex items-center justify-between rounded-lg bg-[var(--accent-soft)] px-3 py-1.5 text-xs text-[var(--accent)]">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Repeat1 className="h-3.5 w-3.5" />
                      正在单句循环精听（点击右侧取消）
                    </span>
                    <button
                      type="button"
                      onClick={() => setLoopSentenceId(null)}
                      className="font-semibold underline"
                    >
                      取消单句循环
                    </button>
                  </div>
                )
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-amber-900">
                      手动 A-B 复读：
                    </span>
                    <button
                      type="button"
                      onClick={handleSetPointA}
                      className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-950 hover:bg-amber-100"
                    >
                      设 A 点
                      {pointA !== null
                        ? ` (${formatSec(pointA - sliceStartSec)})`
                        : ""}
                    </button>
                    <button
                      type="button"
                      onClick={handleSetPointB}
                      className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-950 hover:bg-amber-100"
                    >
                      设 B 点
                      {pointB !== null
                        ? ` (${formatSec(pointB - sliceStartSec)})`
                        : ""}
                    </button>
                    {pointA !== null && pointB !== null && (
                      <>
                        <button
                          type="button"
                          onClick={() => setAbLoopActive((v) => !v)}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                            abLoopActive
                              ? "bg-[var(--accent)] text-white"
                              : "border border-amber-300 bg-white text-amber-950"
                          }`}
                        >
                          <Repeat className="h-3.5 w-3.5" />
                          <span>{abLoopActive ? "A-B 循环中" : "开启 A-B 循环"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={clearAbLoop}
                          className="text-amber-800 underline hover:text-amber-950"
                        >
                          清除
                        </button>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] text-amber-800">
                    播放到起点按「设 A 点」，终点按「设 B 点」即自动循环
                  </span>
                </div>
              ))}
          </>
        )}
      </section>

      {/* Split Workspace: Transcript (left) + Questions / Analysis Panel (right) */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Transcript */}
        <section
          ref={transcriptSectionRef}
          className={`rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs ${
            isReadingOnly
              ? "lg:col-span-12"
              : "lg:col-span-6 lg:max-h-[calc(100vh-19rem)] lg:overflow-y-auto"
          }`}
        >
          {unit.directions && (
            <p className="mb-4 rounded-xl bg-[var(--paper-subtle)]/70 px-3.5 py-2 text-xs italic text-[var(--ink-muted)]">
              {unit.directions}
            </p>
          )}

          {hideScriptCompletely ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] px-6 py-16 text-center">
              <EyeOff className="h-8 w-8 text-[var(--ink-muted)]" />
              <p className="mt-3 text-sm font-semibold text-[var(--ink)]">
                {studyMode === "wrong"
                  ? "错题重考模式已强制盲听"
                  : "考试模式已隐藏听力原文"}
              </p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                {hasAnyZh
                  ? "提交后将自动恢复完整听力原文、中文译文、精析与精准回听。"
                  : "提交后将自动恢复完整听力原文、精析与精准回听。"}
              </p>
              {!hasAudio && (
                <button
                  type="button"
                  onClick={handleReadTranscriptAction}
                  className="mt-4 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-2 text-xs font-semibold text-[var(--accent)] hover:brightness-95"
                >
                  查看听力原文练习
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span>
                  {dictationMode
                    ? `逐句关键词听写模式：已攻克 ${dictationSolvedCount} / ${allSentences.length} 句（点输入框自动播放该句，Alt+R 重听）`
                    : blindMask
                      ? "盲听模式：点击任意被遮盖的句子可单独偷看"
                      : hasSentenceTimestamps
                        ? "点击句子左侧播放键跳转，点击循环图标单句精听，点单词查释义"
                        : "点单词可查释义并加入生词本"}
                </span>
                {dictationMode && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <label className="inline-flex cursor-pointer items-center gap-1 text-[var(--ink)]">
                      <input
                        type="checkbox"
                        checked={dictationHint}
                        onChange={(e) => setDictationHint(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <span>首字母提示</span>
                    </label>
                    {hasSentenceTimestamps && (
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[var(--ink)]">
                        <input
                          type="checkbox"
                          checked={dictationAutoLoop}
                          onChange={(e) =>
                            setDictationAutoLoop(e.target.checked)
                          }
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                        <span>点空自动循环本句</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDictationSolvedMap({});
                        setDictationResetSeed((s) => s + 1);
                      }}
                      className="rounded-md border border-[var(--paper-border)] bg-white px-2 py-0.5 font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      重置听写
                    </button>
                  </div>
                )}
              </div>

              {allSentences.map((sentence, idx) => {
                const isActive = activeSentenceId === sentence.id;
                const isLooping = loopSentenceId === sentence.id;
                const isHighlighted = highlightedSentenceIds.includes(
                  sentence.id
                );
                const isMasked = blindMask && !peekedIds[sentence.id];
                const zhText = sentence.zh || "";

                return (
                  <div
                    key={sentence.id}
                    ref={(el) => {
                      sentenceRefs.current[sentence.id] = el;
                    }}
                    className={`rounded-xl border p-3 transition ${
                      isHighlighted
                        ? "border-amber-400 bg-amber-50/80 ring-1 ring-amber-300"
                        : isActive
                          ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]/60"
                          : "border-[var(--paper-border)] bg-[var(--paper-bg)]/50"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {hasSentenceTimestamps &&
                        sentence.startMs !== undefined && (
                          <div className="mt-0.5 flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => playSentence(sentence, false)}
                              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition ${
                                isActive
                                  ? "bg-[var(--accent)] text-white"
                                  : "bg-white text-[var(--ink-muted)] ring-1 ring-[var(--paper-border)] hover:text-[var(--accent)]"
                              }`}
                              title={`跳转到 ${formatSec(sentence.startMs / 1000 - sliceStartSec)}`}
                            >
                              <Play className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isLooping
                                  ? setLoopSentenceId(null)
                                  : playSentence(sentence, true)
                              }
                              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition ${
                                isLooping
                                  ? "bg-[var(--accent)] text-white"
                                  : "bg-white text-[var(--ink-muted)] ring-1 ring-[var(--paper-border)] hover:text-[var(--accent)]"
                              }`}
                              title={isLooping ? "取消单句循环" : "单句循环精听"}
                            >
                              <Repeat1 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                      <div className="min-w-0 flex-1">
                        {isMasked ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPeekedIds((prev) => ({
                                ...prev,
                                [sentence.id]: true,
                              }))
                            }
                            className="flex w-full items-center justify-between rounded-lg border border-dashed border-[var(--paper-border)] bg-white/80 px-3 py-2 text-left text-xs text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            <span>
                              {sentence.speaker
                                ? `[${sentence.speaker}] `
                                : ""}
                              第 {idx + 1} 句已遮盖（点击单句展开）
                            </span>
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        ) : dictationMode ? (
                          <ListeningDictationSentence
                            sentenceId={sentence.id}
                            speaker={sentence.speaker}
                            text={sentence.en}
                            resetSeed={dictationResetSeed}
                            showFirstLetterHint={dictationHint}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                            onFocusSentence={() => {
                              if (
                                hasSentenceTimestamps &&
                                sentence.startMs !== undefined
                              ) {
                                playSentence(sentence, dictationAutoLoop);
                              }
                            }}
                            onStatusChange={handleDictationSentenceStatus}
                          />
                        ) : (
                          <>
                            <p className="font-reading text-[15px] leading-relaxed text-[var(--ink)]">
                              {sentence.speaker && (
                                <span className="mr-1.5 inline-flex rounded bg-[var(--ink)] px-1.5 py-0.5 font-sans text-[11px] font-bold text-white">
                                  {sentence.speaker}
                                </span>
                              )}
                              <TokenizedText
                                text={sentence.en}
                                allowWordLookup={allowWordLookup}
                                onWordClick={onWordClick}
                              />
                            </p>
                            {allowShowZh && showZh && zhText && (
                              <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                                {zhText}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Questions & Deep Analysis Panel (hidden in Reading Mode) */}
        {!isReadingOnly && (
          <section className="space-y-3 lg:col-span-6 lg:max-h-[calc(100vh-19rem)] lg:overflow-y-auto lg:pr-1">
            {/* Segmented Switcher between 题目作答 & 本篇解析 when both are unlocked */}
            {canShowAnalysisPanel && !isAnalysisMode && (
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1 text-xs shadow-xs">
                <button
                  type="button"
                  onClick={() => setRightPaneView("questions")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold tabular-nums transition ${
                    rightPaneView === "questions"
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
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
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                  }`}
                >
                  <BookOpenCheck className="h-3.5 w-3.5" />
                  <span>本篇深度精析</span>
                </button>
              </div>
            )}

            {/* AnswerReviewPanel (replaces ListeningAnalysisPanel) */}
            {canShowAnalysisPanel &&
            (isAnalysisMode || rightPaneView === "analysis") ? (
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
                            className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg border px-2 text-xs font-bold transition ${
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
                    <div
                      ref={(el) => {
                        reviewPanelRefs.current[activeQ.id] = el;
                      }}
                      data-rewrong-qid={
                        wrongRetestActive && rewrongIdSet.has(activeQ.id)
                          ? activeQ.id
                          : undefined
                      }
                    >
                      <AnswerReviewPanel
                        paperId={paperId}
                        contentHash={contentHash}
                        userId={userId}
                        partType="listening"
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
                            ? () => {
                                const prevQ = questionsToRender[activeIdx - 1];
                                const proceed = () => onFocusQuestion(prevQ.id);
                                if (
                                  wrongRetestActive &&
                                  onBeforeReviewNavigate
                                ) {
                                  onBeforeReviewNavigate(
                                    activeQ.id,
                                    prevQ.id,
                                    questionsToRender.map((item) => item.id),
                                    proceed
                                  );
                                  return;
                                }
                                proceed();
                              }
                            : undefined
                        }
                        onNext={
                          activeIdx < questionsToRender.length - 1
                            ? () => {
                                const nextQ = questionsToRender[activeIdx + 1];
                                const proceed = () => onFocusQuestion(nextQ.id);
                                if (
                                  wrongRetestActive &&
                                  onBeforeReviewNavigate
                                ) {
                                  onBeforeReviewNavigate(
                                    activeQ.id,
                                    nextQ.id,
                                    questionsToRender.map((item) => item.id),
                                    proceed
                                  );
                                  return;
                                }
                                proceed();
                              }
                            : undefined
                        }
                        onReplayAudio={handleReplayAudioRange}
                        onToggleWrongErrorTag={onToggleWrongErrorTag}
                        wrongRetest={
                          wrongRetestActive && rewrongIdSet.has(activeQ.id)
                        }
                        onReviewAction={onMarkRewrongViewed}
                      />
                    </div>
                  </div>
                );
              })()
            ) : (
              /* Interactive Question Cards (study / exam / wrong) */
              <div className="space-y-3.5">
                <div className="flex items-center justify-between rounded-xl border border-[var(--paper-border)] bg-[var(--paper-subtle)]/70 px-3.5 py-2 text-[11px] text-[var(--ink-muted)]">
                  <span>
                    {studyMode === "wrong"
                      ? "错题重考：仅列出本篇未解决错题，提交做对后自动标为已攻克"
                      : studyMode === "exam"
                        ? isExamMode
                          ? "模拟考场 · 点击选项作答；题干在录音末尾朗读"
                          : "模拟考场 · 交卷后复盘：题干与解析已恢复"
                        : "点击选答案 · 右键或点右侧划线图标可排除干扰项"}
                  </span>
                  <span className="shrink-0 font-semibold text-[var(--ink)]">
                    共 {questionsToRender.length} 题
                  </span>
                </div>

                {questionsToRender.map((q, qIdx) => {
                  const selected = answers[q.id] ?? "";
                  const elimList = eliminated[q.id] ?? [];
                  const isCorrect = selected === q.answer;
                  const isFocused = focusedQuestionId === q.id;
                  const isFlagged = flaggedSet.has(q.id);
                  const showPerQReview =
                    canShowAnswersMarks ||
                    (studyMode === "study" &&
                      (unitSubmitted || checkedQuestionIds.has(q.id)));
                  const evIds = q.evidenceSentenceIds ?? [];
                  const isReviewOpen =
                    showPerQReview && openReviewQuestionIds.has(q.id);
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
                        <div className="flex items-start gap-2">
                          <span
                            className={`mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md px-1.5 text-xs font-bold ${
                              showPerQReview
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
                          <div>
                            {isExamMode ? (
                              <p className="text-sm font-medium leading-snug text-[var(--ink-muted)]">
                                第 {q.number} 题 · 题干在录音中朗读
                              </p>
                            ) : (
                              q.prompt && (
                                <p className="text-sm font-medium leading-snug text-[var(--ink)]">
                                  <TokenizedText
                                    text={q.prompt}
                                    allowWordLookup={allowWordLookup}
                                    onWordClick={onWordClick}
                                  />
                                </p>
                              )
                            )}
                            {allowShowZh && showZh && q.promptZh && (
                              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                                {q.promptZh}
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
                              className={`inline-flex h-10 w-10 items-center justify-center rounded-md border transition sm:h-6 sm:w-6 ${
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
                          {showPerQReview &&
                            (isCorrect ? (
                              <CheckCircle2 className="h-4 w-4 text-[var(--correct)]" />
                            ) : (
                              <XCircle className="h-4 w-4 text-[var(--wrong)]" />
                            ))}
                          {evIds.length > 0 &&
                            (showPerQReview || studyMode === "study") && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleReplaySentences(
                                    evIds,
                                    "answer",
                                    false
                                  );
                                  if (isRewrong) {
                                    onMarkRewrongViewed?.(q.id);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                              >
                                <Crosshair className="h-3 w-3" />
                                {hasSentenceTimestamps
                                  ? "回听定位句"
                                  : "高亮定位句"}
                              </button>
                            )}
                        </div>
                      </div>

                      {q.options && (
                        <div className="mt-3 space-y-2">
                          {q.options.map((opt) => {
                            const isPicked = selected === opt.key;
                            const isElim = elimList.includes(opt.key);
                            const isRightOpt = opt.key === q.answer;

                            let btnCls =
                              "border-[var(--paper-border)] bg-[var(--paper-bg)] hover:border-[var(--accent)]/50";
                            if (showPerQReview) {
                              if (isRightOpt) {
                                btnCls =
                                  "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)]";
                              } else if (isPicked && !isRightOpt) {
                                btnCls =
                                  "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)]";
                              }
                            } else if (isPicked) {
                              btnCls =
                                "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]";
                            }

                            return (
                              <div
                                key={opt.key}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (canInteractAnswer) {
                                    onFocusQuestion(q.id);
                                    onToggleEliminate(q.id, opt.key);
                                  }
                                }}
                                className={`flex w-full items-stretch rounded-xl border transition ${btnCls}`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (canInteractAnswer) {
                                      onFocusQuestion(q.id);
                                      onSelectAnswer(q.id, opt.key);
                                    }
                                  }}
                                  className={`flex flex-1 items-start gap-2.5 px-3 py-2 text-left text-xs ${
                                    isElim && canInteractAnswer
                                      ? "opacity-45 line-through"
                                      : ""
                                  }`}
                                >
                                  <span
                                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                      isPicked
                                        ? "bg-[var(--accent)] text-white"
                                        : "bg-white text-[var(--ink)] ring-1 ring-[var(--paper-border)]"
                                    }`}
                                  >
                                    {opt.key}
                                  </span>
                                  <span className="flex-1 leading-relaxed">
                                    <span className="block font-reading text-[13px]">
                                      {opt.text}
                                    </span>
                                    {allowShowZh && showZh && opt.zh && (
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
                                      onFocusQuestion(q.id);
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

                      {/* Study-mode on-demand check button (no /api/answer-check while answering) */}
                      {studyMode === "study" && !showPerQReview && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-3 flex justify-end"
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
                            }}
                            className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:min-h-0 sm:px-3 ${
                              selected
                                ? "bg-[var(--accent)] text-white shadow-xs hover:brightness-95"
                                : "border border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            }`}
                          >
                            <BookOpenCheck className="h-3.5 w-3.5" />
                            <span>查看解析</span>
                          </button>
                        </div>
                      )}

                      {showPerQReview && (
                        <div
                          ref={(el) => {
                            reviewPanelRefs.current[q.id] = el;
                          }}
                          data-rewrong-qid={isRewrong ? q.id : undefined}
                          onClick={(e) => e.stopPropagation()}
                          className="mt-3"
                        >
                          {isReviewOpen ? (
                            <AnswerReviewPanel
                              paperId={paperId}
                              contentHash={contentHash}
                              userId={userId}
                              partType="listening"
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
                              onReplayAudio={handleReplayAudioRange}
                              onToggleWrongErrorTag={onToggleWrongErrorTag}
                              wrongRetest={isRewrong}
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
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95 sm:min-h-0 sm:px-3"
                              >
                                <BookOpenCheck className="h-3.5 w-3.5" />
                                <span>查看解析</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
