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
  FileCheck2,
  Headphones,
  History,
  Languages,
  PenTool,
  Search,
  X,
} from "lucide-react";
import type {
  MissingPaperPart,
  PaperCompleteness,
  PaperManifestEntry,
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

interface PaperStatsResponse {
  papers: Array<{
    id: string;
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
    text: "无音频",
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
    text: "缺写作/翻译",
    cls: "bg-violet-50 text-violet-700 border-violet-200",
    hint: "部分主观题暂缺",
  },
  skeleton: {
    text: "内容待补",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    hint: "本卷内容尚不完整",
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

type LibraryFilter =
  | "all"
  | "full"
  | "with_audio"
  | "reading_only"
  | "incomplete"
  | "practiced";

interface LibraryState {
  query: string;
  selectedYear: string;
  selectedType: LibraryFilter;
  showAll: boolean;
  scrollY: number;
}

function isLibraryFilter(value: unknown): value is LibraryFilter {
  return (
    value === "all" ||
    value === "full" ||
    value === "with_audio" ||
    value === "reading_only" ||
    value === "incomplete" ||
    value === "practiced"
  );
}

function filterPapers(
  papers: PaperManifestEntry[],
  progressByPaper: Record<string, PaperProgressMeta>,
  query: string,
  selectedYear: string,
  selectedType: LibraryFilter
): PaperManifestEntry[] {
  const q = query.trim().toLowerCase();
  return papers.filter((p) => {
    if (selectedYear !== "all") {
      if (selectedYear === "sample") {
        if (p.id !== "sample-cet4") return false;
      } else if (p.id === "sample-cet4" || String(p.year) !== selectedYear) {
        return false;
      }
    }

    if (selectedType === "full" && p.completeness !== "full") return false;
    if (selectedType === "with_audio" && p.audio.status !== "ok") return false;
    if (selectedType === "reading_only" && p.counts.listeningQuestions > 0) {
      return false;
    }
    if (selectedType === "incomplete" && p.completeness === "full") {
      return false;
    }
    if (
      selectedType === "practiced" &&
      (progressByPaper[p.id]?.attemptCount ?? 0) === 0
    ) {
      return false;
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

export function PaperLibraryClient({ papers }: PaperLibraryClientProps) {
  const [query, setQuery] = useState("");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<LibraryFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [lastPosition, setLastPosition] =
    useState<LastPracticePosition | null>(null);
  const [restored, setRestored] = useState(false);
  const [progressByPaper, setProgressByPaper] = useState<
    Record<string, PaperProgressMeta>
  >({});
  const [totalAttempts, setTotalAttempts] = useState<number | null>(null);

  const restoredRef = useRef(false);
  const restorePendingRef = useRef(false);
  const restoredScrollYRef = useRef(0);
  const scrollYRef = useRef(0);
  const stateRef = useRef({
    query,
    selectedYear,
    selectedType,
    showAll,
  });
  stateRef.current = { query, selectedYear, selectedType, showAll };

  const persistLibraryState = useCallback(() => {
    if (!restoredRef.current) return;
    try {
      const state = stateRef.current;
      localStorage.setItem(
        LIBRARY_STATE_KEY,
        JSON.stringify({
          query: state.query,
          selectedYear: state.selectedYear,
          selectedType: state.selectedType,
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
      if (typeof saved.selectedYear === "string") {
        setSelectedYear(saved.selectedYear);
      }
      if (isLibraryFilter(saved.selectedType)) {
        setSelectedType(saved.selectedType);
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

    restoredRef.current = true;
    restorePendingRef.current = true;
    setRestored(true);
  }, [papers]);

  // After the restored state has rendered, restore scroll or center the target card.
  useLayoutEffect(() => {
    if (!restored || !restorePendingRef.current) return;
    restorePendingRef.current = false;
    const targetId = lastPosition?.paperId ?? null;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (restoredScrollYRef.current > 0) {
          window.scrollTo({ top: restoredScrollYRef.current });
        }
        const target = targetId
          ? document.getElementById(`paper-${targetId}`)
          : null;
        if (target) {
          const rect = target.getBoundingClientRect();
          if (rect.top < 0 || rect.bottom > window.innerHeight) {
            target.scrollIntoView({ block: "center" });
          }
        }
        scrollYRef.current = window.scrollY;
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [restored, lastPosition, papers]);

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
    selectedYear,
    selectedType,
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

  // Personal progress lives behind the guest cookie, so it is fetched after the
  // static page paints instead of being read from the database during render.
  useEffect(() => {
    let alive = true;
    fetch("/api/papers", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PaperStatsResponse | null) => {
        if (!alive || !data?.papers) return;
        const next: Record<string, PaperProgressMeta> = {};
        let attempts = 0;
        for (const item of data.papers) {
          attempts += item.stats.attemptCount;
          if (item.stats.attemptCount > 0 || item.stats.unresolvedWrong > 0) {
            next[item.id] = {
              attemptCount: item.stats.attemptCount,
              latestCorrect: item.stats.latestAttempt?.objectiveCorrect ?? 0,
              latestTotal: item.stats.latestAttempt?.objectiveTotal ?? 0,
              latestEstimatedScore:
                item.stats.latestAttempt?.estimatedScore ?? null,
              unresolvedWrongs: item.stats.unresolvedWrong,
            };
          }
        }
        setProgressByPaper(next);
        setTotalAttempts(attempts);
      })
      .catch(() => {
        // progress badges stay empty when the API is unreachable
      });
    return () => {
      alive = false;
    };
  }, []);

  const availableYears = useMemo(() => {
    const years = Array.from(
      new Set(
        papers.filter((p) => p.id !== "sample-cet4").map((p) => p.year)
      )
    ).sort((a, b) => b - a);
    return years;
  }, [papers]);

  const counts = useMemo(() => {
    let full = 0;
    let withAudio = 0;
    let readingOnly = 0;
    let incomplete = 0;
    let practiced = 0;
    for (const p of papers) {
      if (p.completeness === "full") full += 1;
      if (p.audio.status === "ok") withAudio += 1;
      if (p.counts.listeningQuestions === 0) readingOnly += 1;
      if (p.completeness !== "full") incomplete += 1;
      if ((progressByPaper[p.id]?.attemptCount ?? 0) > 0) practiced += 1;
    }
    return { full, withAudio, readingOnly, incomplete, practiced };
  }, [papers, progressByPaper]);

  const lastPaper = useMemo(
    () =>
      lastPosition
        ? papers.find((p) => p.id === lastPosition.paperId) ?? null
        : null,
    [lastPosition, papers]
  );
  const lastPositionHref =
    lastPaper && lastPosition
      ? buildResumeHref(lastPaper.id, lastPosition)
      : null;
  const lastQuestionLabel = getQuestionNumberLabel(
    lastPosition?.questionId ?? null
  );

  const filteredPapers = useMemo(
    () =>
      filterPapers(
        papers,
        progressByPaper,
        query,
        selectedYear,
        selectedType
      ),
    [papers, progressByPaper, query, selectedYear, selectedType]
  );

  const isFiltering =
    query.trim().length > 0 || selectedYear !== "all" || selectedType !== "all";
  const visiblePapers =
    isFiltering || showAll
      ? filteredPapers
      : filteredPapers.slice(0, INITIAL_VISIBLE_COUNT);
  const hiddenCount = filteredPapers.length - visiblePapers.length;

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
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:brightness-95"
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
                placeholder="搜索年份、考期或关键词..."
                className="w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-1.5 pl-8 pr-8 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70 focus:border-[var(--accent)] focus:bg-white focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  aria-label="清空搜索"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <span className="hidden text-xs text-[var(--ink-muted)] md:inline">
              {totalAttempts === null ? "累计提交 —" : `累计提交 ${totalAttempts} 次`}
            </span>
          </div>
        </div>

        {/* Year Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
            年份：
          </span>
          <button
            type="button"
            onClick={() => setSelectedYear("all")}
            className={`rounded-lg border px-2.5 py-1 font-medium transition ${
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
              className={`rounded-lg border px-2.5 py-1 font-medium transition ${
                selectedYear === String(y)
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {y}
            </button>
          ))}
        </div>

        {/* Type / Completeness / Progress Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
            类型：
          </span>
          {(
            [
              { id: "all", label: `全部 (${papers.length})` },
              { id: "full", label: `完整卷 (${counts.full})` },
              { id: "with_audio", label: `有音频 (${counts.withAudio})` },
              {
                id: "reading_only",
                label: `仅阅读 30 题 (${counts.readingOnly})`,
              },
              { id: "incomplete", label: `内容待补 (${counts.incomplete})` },
              { id: "practiced", label: `已刷过 (${counts.practiced})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedType(item.id)}
              className={`rounded-lg border px-2.5 py-1 font-medium transition ${
                selectedType === item.id
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Paper Cards Grid */}
      {filteredPapers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-10 text-center text-sm text-[var(--ink-muted)]">
          没有找到匹配的试卷。
          {isFiltering && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedYear("all");
                setSelectedType("all");
              }}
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
              const diff =
                DIFFICULTY_LABEL[paper.difficulty] ?? DIFFICULTY_LABEL.medium;
              const badge =
                COMPLETENESS_BADGE[paper.completeness] ??
                COMPLETENESS_BADGE.skeleton;
              const isSample = paper.id === "sample-cet4";
              const isLastPositionPaper =
                lastPosition?.paperId === paper.id;
              const resumeHref = buildResumeHref(
                paper.id,
                isLastPositionPaper ? lastPosition : null
              );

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
                          {paper.year} 年 {paper.month} 月 · 第 {paper.setNumber}{" "}
                          套
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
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

                    <h3 className="mt-3 text-lg font-bold text-[var(--ink)]">
                      {paper.title}
                    </h3>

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
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          <span>阅读 ({paper.counts.readingQuestions}题)</span>
                        </Link>
                      )}
                      {paper.counts.listeningUnits > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=listening`}
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <Headphones className="h-3.5 w-3.5" />
                          <span>听力 ({paper.counts.listeningQuestions}题)</span>
                        </Link>
                      )}
                      {paper.counts.writing > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=writing`}
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <PenTool className="h-3.5 w-3.5" />
                          <span>写作</span>
                        </Link>
                      )}
                      {paper.counts.translation > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=translation`}
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <Languages className="h-3.5 w-3.5" />
                          <span>翻译</span>
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Footer Progress & Primary Action */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--paper-border)] pt-4">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-muted)]">
                      {prog && prog.attemptCount > 0 ? (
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
                      ) : (
                        <span>
                          尚未开始 · 共 {paper.counts.totalObjectiveQuestions}{" "}
                          道客观题
                        </span>
                      )}
                    </div>

                    <Link
                      href={resumeHref}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-95"
                    >
                      <span>
                        {prog && prog.attemptCount > 0
                          ? "继续刷题 / 复盘"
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-5 py-2.5 text-xs font-semibold text-[var(--ink)] shadow-xs transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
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
