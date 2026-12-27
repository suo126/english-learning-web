"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Clock,
  FileCheck2,
  Headphones,
  History,
  Languages,
  ListTree,
  PenTool,
  Search,
  VolumeX,
  X,
} from "lucide-react";
import type {
  MissingPaperPart,
  PaperAudioStatus,
  PaperCompleteness,
  PaperManifestEntry,
  PaperUnitSummary,
} from "@/lib/papers/types";
import {
  buildResumeHref,
  getQuestionNumberLabel,
  readLastPracticePosition,
  type LastPracticePosition,
} from "@/lib/practice/last-position";

interface PaperProgressMeta {
  attemptCount: number;
  latestCorrect: number;
  latestTotal: number;
  latestEstimatedScore: number | null;
  unresolvedWrongs: number;
}

interface PaperAudioMeta {
  audioStatus: PaperAudioStatus;
  hasAudio: boolean;
  missingAudioUnits: number;
}

interface LocalDraftMeta {
  answeredCount: number;
  hasSubjectiveDraft: boolean;
  hasMatchingHash: boolean;
}

interface PaperStatsResponse {
  papers: Array<{
    id: string;
    hasAudio?: boolean;
    audioStatus?: PaperAudioStatus;
    missingAudioUnits?: number;
    stats: {
      attemptCount: number;
      bestScore: number | null;
      unresolvedWrong: number;
      latestAttempt: {
        objectiveCorrect: number;
        objectiveTotal: number;
        estimatedScore: number | null;
      } | null;
    };
  }>;
}

interface OverviewContinueResponse {
  continue?: {
    paperId: string;
    scope: string;
    mode: string;
    updatedAt: string;
  } | null;
}

interface PaperLibraryClientProps {
  papers: PaperManifestEntry[];
}

const DIFFICULTY_LABEL: Record<string, { text: string; cls: string }> = {
  easy: {
    text: "偏易",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  medium: {
    text: "适中",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
  },
  hard: { text: "偏难", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const COMPLETENESS_BADGE: Record<
  PaperCompleteness,
  { text: string; cls: string; hint: string }
> = {
  full: {
    text: "完整卷",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    hint: "听力、阅读、写作、翻译齐全",
  },
  no_audio: {
    text: "缺音频",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    hint: "本卷暂无音频，可做阅读/写作/翻译",
  },
  partial_audio: {
    text: "部分缺音频",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    hint: "部分听力暂无音频",
  },
  reading_only: {
    text: "仅阅读 30 题",
    cls: "bg-sky-50 text-sky-800 border-sky-200",
    hint: "本卷无听力，只能测阅读（约 40 分钟）",
  },
  no_writing: {
    text: "缺写译卷",
    cls: "bg-violet-50 text-violet-700 border-violet-200",
    hint: "包含听力与阅读，缺写作/翻译",
  },
  skeleton: {
    text: "内容待补",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    hint: "本卷内容尚不完整",
  },
};

const AUDIO_STATUS_BADGE: Record<
  PaperAudioStatus,
  { text: string; cls: string; hasSound: boolean }
> = {
  complete: {
    text: "全卷可听",
    cls: "border-teal-200 bg-teal-50 text-teal-800",
    hasSound: true,
  },
  partial: {
    text: "部分篇缺",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
    hasSound: true,
  },
  reading_only: {
    text: "无听力",
    cls: "border-slate-200 bg-slate-50 text-slate-600",
    hasSound: false,
  },
  missing: {
    text: "无听力",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
    hasSound: false,
  },
  disabled: {
    text: "音频关闭",
    cls: "border-slate-200 bg-slate-50 text-slate-600",
    hasSound: false,
  },
};

const MISSING_PART_LABEL: Record<MissingPaperPart, string> = {
  listening: "无听力",
  audio: "无音频",
  writing: "缺写作",
  translation: "缺翻译",
};

const INITIAL_VISIBLE_COUNT = 12;
const LIBRARY_STATE_KEY = "cet4-library-state";

type PaperCategoryFilter =
  | "all"
  | "full"
  | "missing_subjective"
  | "reading_only"
  | "other_incomplete";

type AudioFilter = "all" | "with_audio" | "no_audio";
type ProgressFilter = "all" | "unstarted" | "in_progress" | "completed";
type PaperProgressState = "unstarted" | "in_progress" | "completed";
type ExamTypeFilter = "all" | "cet4" | "cet6";

interface LibraryState {
  query: string;
  selectedExamType?: ExamTypeFilter;
  selectedYear: string;
  selectedType: PaperCategoryFilter | string;
  selectedAudio?: AudioFilter;
  selectedStatus?: ProgressFilter;
  showAll: boolean;
  scrollY: number;
}

function isExamTypeFilter(value: unknown): value is ExamTypeFilter {
  return value === "all" || value === "cet4" || value === "cet6";
}

function isCategoryFilter(value: unknown): value is PaperCategoryFilter {
  return (
    value === "all" ||
    value === "full" ||
    value === "missing_subjective" ||
    value === "reading_only" ||
    value === "other_incomplete"
  );
}

function isAudioFilter(value: unknown): value is AudioFilter {
  return value === "all" || value === "with_audio" || value === "no_audio";
}

function isProgressFilter(value: unknown): value is ProgressFilter {
  return (
    value === "all" ||
    value === "unstarted" ||
    value === "in_progress" ||
    value === "completed"
  );
}

function getPaperCategory(
  p: PaperManifestEntry
): Exclude<PaperCategoryFilter, "all"> {
  if (p.completeness === "full") return "full";
  if (p.counts.listeningUnits === 0 || p.completeness === "reading_only") {
    return "reading_only";
  }
  if (p.completeness === "no_writing") return "missing_subjective";
  return "other_incomplete";
}

function getEffectiveAudioStatus(
  paper: PaperManifestEntry,
  audioByPaper: Record<string, PaperAudioMeta>
): PaperAudioStatus {
  const dynamicStatus = audioByPaper[paper.id]?.audioStatus;
  if (dynamicStatus) return dynamicStatus;
  if (paper.audioStatus) return paper.audioStatus;
  if (paper.counts.listeningUnits === 0) return "reading_only";
  if (paper.audio.status === "disabled") return "disabled";
  if (paper.completeness === "partial_audio") return "partial";
  if (paper.audio.status === "ok") return "complete";
  return "missing";
}

function computeRealMaxScore(paper: PaperManifestEntry): {
  maxScore: number;
  badgeText: string;
} {
  const hasWriting = paper.counts.writing > 0;
  const hasListening = paper.counts.listeningUnits > 0;
  const hasReading = paper.counts.readingUnits > 0;
  const hasTranslation = paper.counts.translation > 0;

  const total =
    (hasWriting ? 106.5 : 0) +
    (hasListening ? 248.5 : 0) +
    (hasReading ? 248.5 : 0) +
    (hasTranslation ? 106.5 : 0);

  const scoreStr = Number.isInteger(total) ? String(total) : total.toFixed(1);

  if (hasWriting && hasListening && hasReading && hasTranslation) {
    return { maxScore: total, badgeText: "满分 710" };
  }
  if (!hasListening && !hasWriting && !hasTranslation && hasReading) {
    return { maxScore: total, badgeText: `满分 ${scoreStr}（仅阅读）` };
  }
  const missingNames: string[] = [];
  if (!hasListening) missingNames.push("无听力");
  if (!hasWriting && !hasTranslation) {
    missingNames.push("缺写译");
  } else {
    if (!hasWriting) missingNames.push("缺写作");
    if (!hasTranslation) missingNames.push("缺翻译");
  }
  if (!hasReading) missingNames.push("缺阅读");

  return {
    maxScore: total,
    badgeText:
      missingNames.length > 0
        ? `满分 ${scoreStr}（${missingNames.join("·")}）`
        : `满分 ${scoreStr}`,
  };
}

function scanLocalDrafts(
  papers: PaperManifestEntry[]
): Record<string, LocalDraftMeta> {
  if (typeof window === "undefined") return {};
  const byId = new Map<string, PaperManifestEntry>();
  for (const p of papers) {
    byId.set(p.id, p);
  }

  const drafts: Record<string, LocalDraftMeta> = {};
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith("cet4-draft:")) continue;
      const parts = key.split(":");
      if (parts.length < 2) continue;

      let matchedPaper: PaperManifestEntry | undefined;
      let hasMatchingHash = false;

      const tail = parts[parts.length - 1];
      const prev = parts.length >= 3 ? parts[parts.length - 2] : "";
      if (byId.has(tail)) {
        matchedPaper = byId.get(tail);
      } else if (prev && byId.has(prev)) {
        const candidate = byId.get(prev)!;
        if (tail === candidate.contentHash) {
          matchedPaper = candidate;
          hasMatchingHash = true;
        }
      }

      if (!matchedPaper) continue;

      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as {
          answers?: Record<string, unknown>;
          writingText?: unknown;
          translationText?: unknown;
        };
        const answeredCount =
          parsed.answers && typeof parsed.answers === "object"
            ? Object.values(parsed.answers).filter(
                (v) => typeof v === "string" && v.trim().length > 0
              ).length
            : 0;
        const hasSubjectiveDraft =
          (typeof parsed.writingText === "string" &&
            parsed.writingText.trim().length > 0) ||
          (typeof parsed.translationText === "string" &&
            parsed.translationText.trim().length > 0);

        if (answeredCount === 0 && !hasSubjectiveDraft) continue;

        const existing = drafts[matchedPaper.id];
        if (
          !existing ||
          (hasMatchingHash && !existing.hasMatchingHash) ||
          (hasMatchingHash === existing.hasMatchingHash &&
            answeredCount > existing.answeredCount)
        ) {
          drafts[matchedPaper.id] = {
            answeredCount,
            hasSubjectiveDraft,
            hasMatchingHash,
          };
        }
      } catch {
        // ignore malformed draft JSON
      }
    }
  } catch {
    // ignore inaccessible localStorage
  }
  return drafts;
}

function getPaperProgressState(
  prog: PaperProgressMeta | undefined,
  draft: LocalDraftMeta | undefined
): PaperProgressState {
  if (prog && prog.attemptCount > 0) return "completed";
  if (draft && (draft.answeredCount > 0 || draft.hasSubjectiveDraft)) {
    return "in_progress";
  }
  return "unstarted";
}

function filterPapers(
  papers: PaperManifestEntry[],
  progressByPaper: Record<string, PaperProgressMeta>,
  draftByPaper: Record<string, LocalDraftMeta>,
  audioByPaper: Record<string, PaperAudioMeta>,
  query: string,
  selectedExamType: ExamTypeFilter,
  selectedYear: string,
  selectedType: PaperCategoryFilter,
  selectedAudio: AudioFilter,
  selectedStatus: ProgressFilter
): PaperManifestEntry[] {
  const q = query.trim().toLowerCase();
  return papers.filter((p) => {
    if (selectedExamType !== "all" && p.examType !== selectedExamType) {
      return false;
    }

    if (selectedYear !== "all") {
      if (selectedYear === "sample") {
        if (p.id !== "sample-cet4") return false;
      } else if (p.id === "sample-cet4" || String(p.year) !== selectedYear) {
        return false;
      }
    }

    if (selectedType !== "all" && getPaperCategory(p) !== selectedType) {
      return false;
    }

    if (selectedAudio !== "all") {
      const audioStatus = getEffectiveAudioStatus(p, audioByPaper);
      const isPlayable =
        audioStatus === "complete" || audioStatus === "partial";
      if (selectedAudio === "with_audio" && !isPlayable) return false;
      if (selectedAudio === "no_audio" && isPlayable) return false;
    }

    if (selectedStatus !== "all") {
      const state = getPaperProgressState(
        progressByPaper[p.id],
        draftByPaper[p.id]
      );
      if (state !== selectedStatus) return false;
    }

    if (q) {
      const haystack = [
        p.title,
        p.id,
        `${p.year}年${p.month}月`,
        `${p.year}-${p.month}`,
        p.description ?? "",
        ...p.tags,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

function groupUnitsByPart(units: PaperUnitSummary[]): Array<{
  key: string;
  title: string;
  items: PaperUnitSummary[];
}> {
  const listening = units.filter((u) => u.part === "listening");
  const reading = units.filter((u) => u.part === "reading");
  const subjective = units.filter(
    (u) => u.part === "writing" || u.part === "translation"
  );
  const groups: Array<{ key: string; title: string; items: PaperUnitSummary[] }> =
    [];
  if (reading.length > 0) {
    groups.push({ key: "reading", title: "阅读理解", items: reading });
  }
  if (listening.length > 0) {
    groups.push({ key: "listening", title: "听力理解", items: listening });
  }
  if (subjective.length > 0) {
    groups.push({ key: "subjective", title: "写作与翻译", items: subjective });
  }
  return groups;
}

export function PaperLibraryClient({ papers }: PaperLibraryClientProps) {
  const [query, setQuery] = useState("");
  const [selectedExamType, setSelectedExamType] =
    useState<ExamTypeFilter>("all");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedType, setSelectedType] =
    useState<PaperCategoryFilter>("all");
  const [selectedAudio, setSelectedAudio] = useState<AudioFilter>("all");
  const [selectedStatus, setSelectedStatus] = useState<ProgressFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [lastPosition, setLastPosition] =
    useState<LastPracticePosition | null>(null);
  const [overviewContinuePaperId, setOverviewContinuePaperId] = useState<
    string | null
  >(null);
  const [restored, setRestored] = useState(false);
  const [progressByPaper, setProgressByPaper] = useState<
    Record<string, PaperProgressMeta>
  >({});
  const [audioByPaper, setAudioByPaper] = useState<
    Record<string, PaperAudioMeta>
  >({});
  const [draftByPaper, setDraftByPaper] = useState<
    Record<string, LocalDraftMeta>
  >({});
  const [statusLoading, setStatusLoading] = useState(true);
  const [totalAttempts, setTotalAttempts] = useState<number | null>(null);
  const [openUnitDrawerIds, setOpenUnitDrawerIds] = useState<
    Record<string, boolean>
  >({});

  const restoredRef = useRef(false);
  const restorePendingRef = useRef(false);
  const restoredScrollYRef = useRef(0);
  const scrollYRef = useRef(0);
  const stateRef = useRef({
    query,
    selectedExamType,
    selectedYear,
    selectedType,
    selectedAudio,
    selectedStatus,
    showAll,
  });
  stateRef.current = {
    query,
    selectedExamType,
    selectedYear,
    selectedType,
    selectedAudio,
    selectedStatus,
    showAll,
  };

  const persistLibraryState = useCallback(() => {
    if (!restoredRef.current) return;
    try {
      const state = stateRef.current;
      localStorage.setItem(
        LIBRARY_STATE_KEY,
        JSON.stringify({
          query: state.query,
          selectedExamType: state.selectedExamType,
          selectedYear: state.selectedYear,
          selectedType: state.selectedType,
          selectedAudio: state.selectedAudio,
          selectedStatus: state.selectedStatus,
          showAll: state.showAll,
          scrollY: scrollYRef.current,
        } satisfies LibraryState)
      );
    } catch {
      // ignore quota / unavailable storage
    }
  }, []);

  // Restore filters / expansion synchronously after hydration, before paint,
  // so the first frame already shows the expanded list instead of 12 + jump.
  useLayoutEffect(() => {
    let saved: Partial<LibraryState> | null = null;
    try {
      const raw = localStorage.getItem(LIBRARY_STATE_KEY);
      if (raw) saved = JSON.parse(raw) as Partial<LibraryState>;
    } catch {
      // ignore malformed storage
    }
    if (saved) {
      if (typeof saved.query === "string") setQuery(saved.query);
      if (isExamTypeFilter(saved.selectedExamType)) {
        setSelectedExamType(saved.selectedExamType);
      }
      if (typeof saved.selectedYear === "string") {
        setSelectedYear(saved.selectedYear);
      }
      if (isCategoryFilter(saved.selectedType)) {
        setSelectedType(saved.selectedType);
      } else if (saved.selectedType === "with_audio") {
        setSelectedAudio("with_audio");
      } else if (saved.selectedType === "practiced") {
        setSelectedStatus("completed");
      } else if (saved.selectedType === "incomplete") {
        setSelectedType("missing_subjective");
      }
      if (isAudioFilter(saved.selectedAudio)) {
        setSelectedAudio(saved.selectedAudio);
      }
      if (isProgressFilter(saved.selectedStatus)) {
        setSelectedStatus(saved.selectedStatus);
      }
      if (typeof saved.scrollY === "number" && saved.scrollY >= 0) {
        restoredScrollYRef.current = saved.scrollY;
      }
      if (saved.showAll) setShowAll(true);
    }

    const position = readLastPracticePosition();
    setLastPosition(position);
    if (position) {
      const index = papers.findIndex((p) => p.id === position.paperId);
      if (index >= INITIAL_VISIBLE_COUNT) setShowAll(true);
    }
    setDraftByPaper(scanLocalDrafts(papers));

    restoredRef.current = true;
    restorePendingRef.current = true;
    setRestored(true);
  }, [papers]);

  // After the restored state has rendered, restore saved scroll position without hijacking
  // fresh top-of-page visits (users can use the "最近练习" banner to jump directly).
  useLayoutEffect(() => {
    if (!restored || !restorePendingRef.current) return;
    restorePendingRef.current = false;
    if (restoredScrollYRef.current <= 0) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        window.scrollTo({ top: restoredScrollYRef.current });
        scrollYRef.current = window.scrollY;
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [restored]);

  useEffect(() => {
    const onScroll = () => {
      scrollYRef.current = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Persist on state edits, on clicks (before any client navigation), on refresh.
  useEffect(() => {
    if (!restored) return;
    persistLibraryState();
  }, [
    restored,
    query,
    selectedExamType,
    selectedYear,
    selectedType,
    selectedAudio,
    selectedStatus,
    showAll,
    persistLibraryState,
  ]);

  useEffect(() => {
    const flush = () => persistLibraryState();
    window.addEventListener("click", flush, true);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("click", flush, true);
      window.removeEventListener("pagehide", flush);
    };
  }, [persistLibraryState]);

  const fetchProgressAndAudio = useCallback(() => {
    let alive = true;
    setStatusLoading(true);
    setDraftByPaper(scanLocalDrafts(papers));
    setLastPosition(readLastPracticePosition());

    Promise.all([
      fetch("/api/papers", { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<PaperStatsResponse>) : null))
        .catch(() => null),
      fetch("/api/me/overview", { cache: "no-store" })
        .then((res) =>
          res.ok ? (res.json() as Promise<OverviewContinueResponse>) : null
        )
        .catch(() => null),
    ])
      .then(([papersData, overviewData]) => {
        if (!alive) return;
        if (papersData?.papers) {
          const nextProgress: Record<string, PaperProgressMeta> = {};
          const nextAudio: Record<string, PaperAudioMeta> = {};
          let attempts = 0;
          for (const item of papersData.papers) {
            attempts += item.stats.attemptCount;
            if (
              item.stats.attemptCount > 0 ||
              item.stats.unresolvedWrong > 0
            ) {
              nextProgress[item.id] = {
                attemptCount: item.stats.attemptCount,
                latestCorrect: item.stats.latestAttempt?.objectiveCorrect ?? 0,
                latestTotal: item.stats.latestAttempt?.objectiveTotal ?? 0,
                latestEstimatedScore:
                  item.stats.latestAttempt?.estimatedScore ?? null,
                unresolvedWrongs: item.stats.unresolvedWrong,
              };
            }
            if (item.audioStatus) {
              nextAudio[item.id] = {
                audioStatus: item.audioStatus,
                hasAudio: Boolean(item.hasAudio),
                missingAudioUnits: item.missingAudioUnits ?? 0,
              };
            }
          }
          setProgressByPaper(nextProgress);
          setAudioByPaper(nextAudio);
          setTotalAttempts(attempts);
        }
        setOverviewContinuePaperId(overviewData?.continue?.paperId ?? null);
      })
      .finally(() => {
        if (alive) setStatusLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [papers]);

  useEffect(() => {
    const cancel = fetchProgressAndAudio();
    const onAuthChanged = () => {
      fetchProgressAndAudio();
    };
    const onStorageOrFocus = () => {
      setDraftByPaper(scanLocalDrafts(papers));
      setLastPosition(readLastPracticePosition());
    };
    window.addEventListener("cet4-auth-changed", onAuthChanged);
    window.addEventListener("focus", onStorageOrFocus);
    window.addEventListener("storage", onStorageOrFocus);
    return () => {
      cancel();
      window.removeEventListener("cet4-auth-changed", onAuthChanged);
      window.removeEventListener("focus", onStorageOrFocus);
      window.removeEventListener("storage", onStorageOrFocus);
    };
  }, [fetchProgressAndAudio, papers]);

  const availableExamTypes = useMemo(() => {
    const set = new Set<"cet4" | "cet6">();
    for (const p of papers) {
      set.add(p.examType);
    }
    return Array.from(set);
  }, [papers]);

  const examScopedPapers = useMemo(
    () =>
      selectedExamType === "all"
        ? papers
        : papers.filter((p) => p.examType === selectedExamType),
    [papers, selectedExamType]
  );

  const availableYears = useMemo(() => {
    const years = Array.from(
      new Set(
        examScopedPapers
          .filter((p) => p.id !== "sample-cet4")
          .map((p) => p.year)
      )
    ).sort((a, b) => b - a);
    return years;
  }, [examScopedPapers]);

  const counts = useMemo(() => {
    let full = 0;
    let missingSubjective = 0;
    let readingOnly = 0;
    let otherIncomplete = 0;
    let withAudio = 0;
    let noAudio = 0;
    let unstarted = 0;
    let inProgress = 0;
    let completed = 0;

    for (const p of examScopedPapers) {
      const cat = getPaperCategory(p);
      if (cat === "full") full += 1;
      else if (cat === "missing_subjective") missingSubjective += 1;
      else if (cat === "reading_only") readingOnly += 1;
      else otherIncomplete += 1;

      const audioStatus = getEffectiveAudioStatus(p, audioByPaper);
      if (audioStatus === "complete" || audioStatus === "partial") {
        withAudio += 1;
      } else {
        noAudio += 1;
      }

      const state = getPaperProgressState(
        progressByPaper[p.id],
        draftByPaper[p.id]
      );
      if (state === "completed") completed += 1;
      else if (state === "in_progress") inProgress += 1;
      else unstarted += 1;
    }

    return {
      full,
      missingSubjective,
      readingOnly,
      otherIncomplete,
      withAudio,
      noAudio,
      unstarted,
      inProgress,
      completed,
    };
  }, [examScopedPapers, audioByPaper, progressByPaper, draftByPaper]);

  const resumePaperId = lastPosition?.paperId ?? overviewContinuePaperId;
  const lastPaper = useMemo(
    () =>
      resumePaperId
        ? papers.find((p) => p.id === resumePaperId) ?? null
        : null,
    [resumePaperId, papers]
  );
  const lastPositionHref =
    lastPaper && lastPosition?.paperId === lastPaper.id
      ? buildResumeHref(lastPaper.id, lastPosition)
      : lastPaper
        ? `/practice/${lastPaper.id}`
        : null;
  const lastQuestionLabel = getQuestionNumberLabel(
    lastPosition?.questionId ?? null
  );

  const filteredPapers = useMemo(
    () =>
      filterPapers(
        papers,
        progressByPaper,
        draftByPaper,
        audioByPaper,
        query,
        selectedExamType,
        selectedYear,
        selectedType,
        selectedAudio,
        selectedStatus
      ),
    [
      papers,
      progressByPaper,
      draftByPaper,
      audioByPaper,
      query,
      selectedExamType,
      selectedYear,
      selectedType,
      selectedAudio,
      selectedStatus,
    ]
  );

  const isFiltering =
    query.trim().length > 0 ||
    selectedExamType !== "all" ||
    selectedYear !== "all" ||
    selectedType !== "all" ||
    selectedAudio !== "all" ||
    selectedStatus !== "all";
  const visiblePapers =
    isFiltering || showAll
      ? filteredPapers
      : filteredPapers.slice(0, INITIAL_VISIBLE_COUNT);
  const hiddenCount = filteredPapers.length - visiblePapers.length;

  const resetAllFilters = () => {
    setQuery("");
    setSelectedExamType("all");
    setSelectedYear("all");
    setSelectedType("all");
    setSelectedAudio("all");
    setSelectedStatus("all");
  };

  return (
    <section className="space-y-4">
      {/* Quick Resume Banner */}
      {lastPaper && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/70 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm">
            <History className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="text-[var(--ink-muted)]">最近练习：</span>
            <strong className="font-semibold text-[var(--ink)]">
              {lastPaper.title}
            </strong>
          </div>
          <Link
            href={lastPositionHref ?? `/practice/${lastPaper.id}`}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:brightness-95 sm:min-h-0"
          >
            <span>继续上次刷题</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="space-y-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              历年真题卷库
            </h2>
            <span className="rounded-full bg-[var(--paper-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-muted)]">
              显示 {filteredPapers.length} / {papers.length} 套
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索年份、考期或关键词…"
                className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-1.5 pl-8 pr-10 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70 focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:min-h-0 sm:pr-8 sm:text-xs"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-0.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] sm:right-2 sm:h-6 sm:w-6"
                  aria-label="清空搜索"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <span className="hidden text-xs text-[var(--ink-muted)] md:inline-flex md:items-center">
              {statusLoading ? (
                <span
                  className="inline-block h-4 w-24 animate-pulse rounded bg-[var(--paper-subtle)]"
                  aria-label="加载累计提交次数"
                />
              ) : totalAttempts === null ? (
                "累计提交 —"
              ) : (
                `累计提交 ${totalAttempts} 次`
              )}
            </span>
          </div>
        </div>

        {/* Adaptive Exam Level Switcher (auto-activates once CET-6 papers exist) */}
        {availableExamTypes.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
              级别：
            </span>
            {(
              [
                { id: "all", label: `全部 (${papers.length})` },
                {
                  id: "cet4",
                  label: `四级 CET-4 (${papers.filter((p) => p.examType === "cet4").length})`,
                },
                {
                  id: "cet6",
                  label: `六级 CET-6 (${papers.filter((p) => p.examType === "cet6").length})`,
                },
              ] as const
            ).map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                onClick={() => {
                  setSelectedExamType(lvl.id);
                  setSelectedYear("all");
                }}
                className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg border px-3 py-1 font-semibold transition sm:min-h-0 sm:min-w-0 sm:px-2.5 ${
                  selectedExamType === lvl.id
                    ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {lvl.label}
              </button>
            ))}
          </div>
        )}

        {/* Year Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
            年份：
          </span>
          <button
            type="button"
            onClick={() => setSelectedYear("all")}
            className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg border px-3 py-1 font-medium transition sm:min-h-0 sm:min-w-0 sm:px-2.5 ${
              selectedYear === "all"
                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            全部
          </button>
          {availableYears.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setSelectedYear(String(y))}
              className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg border px-3 py-1 font-medium transition sm:min-h-0 sm:min-w-0 sm:px-2.5 ${
                selectedYear === String(y)
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {y}
            </button>
          ))}
        </div>

        {/* Mutually Exclusive Type Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
            卷型：
          </span>
          {(
            [
              { id: "all", label: `全部 (${examScopedPapers.length})` },
              { id: "full", label: `完整卷 (${counts.full})` },
              {
                id: "missing_subjective",
                label: `缺写译卷 (${counts.missingSubjective})`,
              },
              {
                id: "reading_only",
                label: `仅阅读 30 题 (${counts.readingOnly})`,
              },
              ...(counts.otherIncomplete > 0
                ? [
                    {
                      id: "other_incomplete" as const,
                      label: `其他待补 (${counts.otherIncomplete})`,
                    },
                  ]
                : []),
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedType(item.id)}
              className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg border px-3 py-1 font-medium transition sm:min-h-0 sm:min-w-0 sm:px-2.5 ${
                selectedType === item.id
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Audio & Progress Status Filters */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
              音频：
            </span>
            {(
              [
                { id: "all", label: "全部" },
                { id: "with_audio", label: `有音频 (${counts.withAudio})` },
                { id: "no_audio", label: `无听力 (${counts.noAudio})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedAudio(item.id)}
                className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg border px-3 py-1 font-medium transition sm:min-h-0 sm:min-w-0 sm:px-2.5 ${
                  selectedAudio === item.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
              状态：
            </span>
            {(
              [
                { id: "all", label: "全部" },
                { id: "unstarted", label: `未做 (${counts.unstarted})` },
                { id: "in_progress", label: `进行中 (${counts.inProgress})` },
                { id: "completed", label: `已完成 (${counts.completed})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedStatus(item.id)}
                className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg border px-3 py-1 font-medium transition sm:min-h-0 sm:min-w-0 sm:px-2.5 ${
                  selectedStatus === item.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Paper Cards Grid */}
      {filteredPapers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-10 text-center text-sm text-[var(--ink-muted)]">
          没有找到匹配的试卷。
          {isFiltering && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="ml-2 font-medium text-[var(--accent)] underline"
            >
              重置筛选条件
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2">
            {visiblePapers.map((paper) => {
              const prog = progressByPaper[paper.id];
              const draft = draftByPaper[paper.id];
              const progressState = getPaperProgressState(prog, draft);
              const diff =
                DIFFICULTY_LABEL[paper.difficulty] ?? DIFFICULTY_LABEL.medium;
              const badge =
                COMPLETENESS_BADGE[paper.completeness] ??
                COMPLETENESS_BADGE.skeleton;
              const effectiveAudioStatus = getEffectiveAudioStatus(
                paper,
                audioByPaper
              );
              const audioBadge =
                AUDIO_STATUS_BADGE[effectiveAudioStatus] ??
                AUDIO_STATUS_BADGE.missing;
              const scoreMeta = computeRealMaxScore(paper);
              const isSample = paper.id === "sample-cet4";
              const isLastPositionPaper =
                lastPosition?.paperId === paper.id;
              const resumeHref = buildResumeHref(
                paper.id,
                isLastPositionPaper ? lastPosition : null
              );
              const unitsSummary = paper.unitsSummary ?? [];
              const unitDrawerOpen = Boolean(openUnitDrawerIds[paper.id]);
              const unitGroups = unitDrawerOpen
                ? groupUnitsByPart(unitsSummary)
                : [];

              return (
                <article
                  key={paper.id}
                  id={`paper-${paper.id}`}
                  className={`flex flex-col justify-between rounded-2xl border bg-[var(--paper-surface)] p-5 shadow-xs transition hover:border-[var(--accent)]/40 hover:shadow-sm ${
                    isLastPositionPaper
                      ? "border-amber-400 ring-2 ring-amber-300/60"
                      : "border-[var(--paper-border)]"
                  }`}
                >
                  <div>
                    {isLastPositionPaper && (
                      <div className="mb-2 inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                        <History className="h-3 w-3" />
                        <span>
                          上次练到这里
                          {lastQuestionLabel
                            ? ` · 第 ${lastQuestionLabel} 题`
                            : ""}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-[var(--ink)] px-2 py-0.5 text-xs font-semibold uppercase text-white">
                          {isSample ? "演示卷" : paper.examType}
                        </span>
                        <span className="text-xs font-medium text-[var(--ink-muted)]">
                          {paper.year} 年 {paper.month} 月 · 第{" "}
                          {paper.setNumber} 套
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${audioBadge.cls}`}
                          title={
                            effectiveAudioStatus === "partial"
                              ? `部分听力篇目缺失音频`
                              : audioBadge.text
                          }
                        >
                          {audioBadge.hasSound ? (
                            <Headphones className="h-3 w-3" />
                          ) : (
                            <VolumeX className="h-3 w-3" />
                          )}
                          <span>{audioBadge.text}</span>
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${badge.cls}`}
                          title={badge.hint}
                        >
                          {badge.text}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${diff.cls}`}
                        >
                          难度 {diff.text}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-lg font-bold text-[var(--ink)]">
                        {paper.title}
                      </h3>
                      <span className="rounded-md border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)]">
                        {scoreMeta.badgeText}
                      </span>
                    </div>

                    {paper.description && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                        {paper.description}
                      </p>
                    )}

                    {/* Missing-part note */}
                    {paper.missingParts.length > 0 && (
                      <p className="mt-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        缺失：
                        {paper.missingParts
                          .map((part) => MISSING_PART_LABEL[part])
                          .join(" · ")}
                      </p>
                    )}

                    {/* Tags */}
                    {paper.tags.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {paper.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-[var(--paper-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Quick Section Shortcuts */}
                    <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      {paper.counts.readingUnits > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=reading`}
                          className="flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          <span>阅读 ({paper.counts.readingQuestions}题)</span>
                        </Link>
                      )}
                      {paper.counts.listeningUnits > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=listening`}
                          className="flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0"
                        >
                          <Headphones className="h-3.5 w-3.5" />
                          <span>
                            听力 ({paper.counts.listeningQuestions}题)
                          </span>
                        </Link>
                      )}
                      {paper.counts.writing > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=writing`}
                          className="flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0"
                        >
                          <PenTool className="h-3.5 w-3.5" />
                          <span>写作</span>
                        </Link>
                      )}
                      {paper.counts.translation > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=translation`}
                          className="flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0"
                        >
                          <Languages className="h-3.5 w-3.5" />
                          <span>翻译</span>
                        </Link>
                      )}
                    </div>

                    {/* Single-Unit Direct Practice Drawer */}
                    {unitsSummary.length > 0 && (
                      <div className="mt-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenUnitDrawerIds((prev) => ({
                              ...prev,
                              [paper.id]: !prev[paper.id],
                            }))
                          }
                          aria-expanded={unitDrawerOpen}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)]/70 px-3 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0 sm:px-2.5"
                        >
                          <ListTree className="h-3.5 w-3.5" />
                          <span>单篇专练（{unitsSummary.length} 篇）</span>
                          <ChevronDown
                            className={`h-3 w-3 transition-transform ${
                              unitDrawerOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>

                        {unitDrawerOpen && (
                          <div className="mt-2 space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3 text-xs">
                            {unitGroups.map((group) => (
                              <div key={group.key}>
                                <div className="mb-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                                  {group.title}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {group.items.map((unit) => (
                                    <Link
                                      key={unit.unitId}
                                      href={`/practice/${paper.id}?part=${unit.part}&unit=${encodeURIComponent(unit.unitId)}`}
                                      className="inline-flex min-h-[40px] max-w-full items-center gap-1 rounded-md border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2.5 py-1 text-[11px] text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0 sm:px-2"
                                    >
                                      <span className="truncate max-w-[220px]">
                                        {unit.label}
                                      </span>
                                      {(unit.part === "listening" ||
                                        unit.part === "reading") && (
                                        <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                                          {unit.questionCount}题
                                        </span>
                                      )}
                                    </Link>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Footer Progress & Primary Action */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--paper-border)] pt-4">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-muted)]">
                      {statusLoading ? (
                        <span
                          className="inline-block h-4 w-36 animate-pulse rounded bg-[var(--paper-subtle)]"
                          aria-label="加载做题进度"
                        />
                      ) : progressState === "completed" && prog ? (
                        <>
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--correct)]">
                            <FileCheck2 className="h-3.5 w-3.5" />
                            上次 {prog.latestCorrect}/{prog.latestTotal} 题
                            {prog.latestEstimatedScore !== null
                              ? ` · 估分 ${Math.round(prog.latestEstimatedScore)}`
                              : ""}
                          </span>
                          {prog.unresolvedWrongs > 0 && (
                            <span className="text-[var(--wrong)]">
                              待改错 {prog.unresolvedWrongs} 题
                            </span>
                          )}
                        </>
                      ) : progressState === "in_progress" && draft ? (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                          <Clock className="h-3.5 w-3.5" />
                          {draft.answeredCount > 0
                            ? `进行中 ${draft.answeredCount}/${paper.counts.totalObjectiveQuestions} 题`
                            : "进行中 · 已暂存主观题草稿"}
                        </span>
                      ) : (
                        <span>
                          尚未开始 · 共 {paper.counts.totalObjectiveQuestions}{" "}
                          道客观题
                        </span>
                      )}
                    </div>

                    <Link
                      href={resumeHref}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-95 sm:min-h-0"
                    >
                      <span>
                        {progressState === "completed"
                          ? "继续刷题 / 复盘"
                          : progressState === "in_progress"
                            ? "继续作答"
                            : "开始刷题"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          {hiddenCount > 0 && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-5 py-2.5 text-xs font-semibold text-[var(--ink)] shadow-xs transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0"
              >
                <ChevronDown className="h-4 w-4" />
                <span>展开剩余 {hiddenCount} 套真题</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
