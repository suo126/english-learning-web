"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Crosshair,
  Headphones,
  PenTool,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { PaperManifestEntry, PaperUnitSubType } from "@/lib/papers/types";
import type { StudyMode } from "@/lib/practice/modes";
import {
  buildDrillItemHref,
  DRILL_TOPICS,
  getDrillTopicMeta,
  isValidDrillTopicId,
  writeDrillQueue,
  type DrillQueueItem,
  type DrillTopicId,
} from "@/lib/practice/drill-queue";
import type { StudyStatsSummary } from "@/lib/scoring/stats";

interface DrillClientProps {
  papers: PaperManifestEntry[];
}

interface PaperProgressMapEntry {
  attemptCount: number;
  unresolvedWrong: number;
  hasAudio: boolean;
}

interface IndexedDrillUnit extends DrillQueueItem {
  subType: PaperUnitSubType;
  hasAudio: boolean;
  isSample: boolean;
}

const GROUP_META: Array<{
  key: "reading" | "listening" | "subjective";
  title: string;
  icon: typeof BookOpen;
}> = [
  { key: "reading", title: "阅读理解专项", icon: BookOpen },
  { key: "listening", title: "听力理解专项", icon: Headphones },
  { key: "subjective", title: "写作与翻译专项", icon: PenTool },
];

const BATCH_SIZES = [3, 5, 10, 0] as const;

function inferUnitSubType(
  part: "listening" | "reading" | "writing" | "translation",
  unitId: string,
  subType?: PaperUnitSubType
): PaperUnitSubType {
  if (subType) return subType;
  if (part === "writing") return "writing";
  if (part === "translation") return "translation";
  if (part === "listening") {
    if (unitId.includes("sec-a")) return "section_a";
    if (unitId.includes("sec-b")) return "section_b";
    return "section_c";
  }
  if (unitId.includes("sec-a") || unitId.includes("banked")) {
    return "banked_cloze";
  }
  if (unitId.includes("sec-b") || unitId.includes("long")) {
    return "long_reading";
  }
  return "careful_reading";
}

export function DrillClient({ papers }: DrillClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const topicParam = searchParams.get("topic");

  const [selectedTopic, setSelectedTopic] = useState<DrillTopicId>(() =>
    isValidDrillTopicId(topicParam) ? topicParam : "careful_reading"
  );
  const [selectedExamType, setSelectedExamType] = useState<
    "all" | "cet4" | "cet6"
  >("all");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<
    "unpracticed_first" | "all" | "with_wrongs"
  >("unpracticed_first");
  const [onlyWithAudio, setOnlyWithAudio] = useState(true);
  const [practiceMode, setPracticeMode] = useState<StudyMode>("study");
  const [batchSize, setBatchSize] = useState<number>(5);

  const [progressByPaper, setProgressByPaper] = useState<
    Record<string, PaperProgressMapEntry>
  >({});
  const [stats, setStats] = useState<StudyStatsSummary | null>(null);

  useEffect(() => {
    if (isValidDrillTopicId(topicParam)) {
      setSelectedTopic(topicParam);
    }
  }, [topicParam]);

  const loadPersonalData = useCallback(() => {
    let alive = true;
    Promise.all([
      fetch("/api/papers", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch("/api/stats", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([papersRes, statsRes]) => {
      if (!alive) return;
      if (papersRes?.papers && Array.isArray(papersRes.papers)) {
        const nextMap: Record<string, PaperProgressMapEntry> = {};
        for (const p of papersRes.papers as Array<{
          id: string;
          hasAudio?: boolean;
          stats?: { attemptCount?: number; unresolvedWrong?: number };
        }>) {
          nextMap[p.id] = {
            attemptCount: p.stats?.attemptCount ?? 0,
            unresolvedWrong: p.stats?.unresolvedWrong ?? 0,
            hasAudio: Boolean(p.hasAudio),
          };
        }
        setProgressByPaper(nextMap);
      }
      if (statsRes?.stats) {
        setStats(statsRes.stats as StudyStatsSummary);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const cancel = loadPersonalData();
    const onAuth = () => loadPersonalData();
    window.addEventListener("cet4-auth-changed", onAuth);
    return () => {
      cancel();
      window.removeEventListener("cet4-auth-changed", onAuth);
    };
  }, [loadPersonalData]);

  const availableExamTypes = useMemo(() => {
    const set = new Set<"cet4" | "cet6">();
    for (const p of papers) {
      if (p.id !== "sample-cet4") set.add(p.examType);
    }
    return Array.from(set);
  }, [papers]);

  const scopedPapers = useMemo(
    () =>
      selectedExamType === "all"
        ? papers
        : papers.filter((p) => p.examType === selectedExamType),
    [papers, selectedExamType]
  );

  // Flatten all published units across all papers (excluding sample-cet4 by default unless only paper)
  const allUnits = useMemo<IndexedDrillUnit[]>(() => {
    const list: IndexedDrillUnit[] = [];
    for (const paper of scopedPapers) {
      const units = paper.unitsSummary ?? [];
      const dynamicHasAudio = progressByPaper[paper.id]?.hasAudio;
      const paperHasAudio =
        dynamicHasAudio !== undefined ? dynamicHasAudio : paper.hasAudio;
      const isSample = paper.id === "sample-cet4";

      for (const u of units) {
        const subType = inferUnitSubType(u.part, u.unitId, u.subType);
        list.push({
          paperId: paper.id,
          paperTitle: paper.title,
          year: paper.year,
          month: paper.month,
          part: u.part,
          unitId: u.unitId,
          label: u.label,
          questionCount: u.questionCount,
          subType,
          hasAudio: u.part === "listening" ? paperHasAudio : true,
          isSample,
        });
      }
    }
    return list;
  }, [scopedPapers, progressByPaper]);

  const countsByTopic = useMemo(() => {
    const map: Record<DrillTopicId, { total: number; playable: number }> = {
      banked_cloze: { total: 0, playable: 0 },
      long_reading: { total: 0, playable: 0 },
      careful_reading: { total: 0, playable: 0 },
      listening_a: { total: 0, playable: 0 },
      listening_b: { total: 0, playable: 0 },
      listening_c: { total: 0, playable: 0 },
      writing: { total: 0, playable: 0 },
      translation: { total: 0, playable: 0 },
    };

    for (const topic of DRILL_TOPICS) {
      const matched = allUnits.filter(
        (u) => !u.isSample && u.subType === topic.subType
      );
      map[topic.id] = {
        total: matched.length,
        playable: matched.filter((u) => u.hasAudio).length,
      };
    }
    return map;
  }, [allUnits]);

  const activeTopicMeta = useMemo(
    () => getDrillTopicMeta(selectedTopic),
    [selectedTopic]
  );

  const availableYears = useMemo(() => {
    const years = Array.from(
      new Set(
        allUnits
          .filter((u) => !u.isSample && u.subType === activeTopicMeta.subType)
          .map((u) => u.year)
      )
    ).sort((a, b) => b - a);
    return years;
  }, [allUnits, activeTopicMeta.subType]);

  const filteredUnits = useMemo(() => {
    let list = allUnits.filter(
      (u) => !u.isSample && u.subType === activeTopicMeta.subType
    );

    if (activeTopicMeta.part === "listening" && onlyWithAudio) {
      list = list.filter((u) => u.hasAudio);
    }

    if (selectedYear !== "all") {
      list = list.filter((u) => String(u.year) === selectedYear);
    }

    if (statusFilter === "with_wrongs") {
      list = list.filter(
        (u) => (progressByPaper[u.paperId]?.unresolvedWrong ?? 0) > 0
      );
    }

    if (statusFilter === "unpracticed_first") {
      list = [...list].sort((a, b) => {
        const aPracticed = (progressByPaper[a.paperId]?.attemptCount ?? 0) > 0 ? 1 : 0;
        const bPracticed = (progressByPaper[b.paperId]?.attemptCount ?? 0) > 0 ? 1 : 0;
        if (aPracticed !== bPracticed) return aPracticed - bPracticed;
        if (b.year !== a.year) return b.year - a.year;
        return b.month - a.month;
      });
    }

    return list;
  }, [
    allUnits,
    activeTopicMeta.subType,
    activeTopicMeta.part,
    onlyWithAudio,
    selectedYear,
    statusFilter,
    progressByPaper,
  ]);

  const plannedQueue = useMemo(() => {
    if (batchSize <= 0) return filteredUnits;
    return filteredUnits.slice(0, batchSize);
  }, [filteredUnits, batchSize]);

  const launchDrillQueue = (items: DrillQueueItem[], startIndex = 0) => {
    if (items.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(startIndex, items.length - 1));
    writeDrillQueue({
      topicId: activeTopicMeta.id,
      topicLabel: activeTopicMeta.label,
      mode: practiceMode,
      items,
      currentIndex: clampedIdx,
      createdAt: new Date().toISOString(),
    });
    router.push(buildDrillItemHref(items[clampedIdx], practiceMode));
  };

  const categoryStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { accuracyPercent: number | null; unresolvedWrongs: number }
    >();
    for (const c of stats?.categories ?? []) {
      map.set(c.key, {
        accuracyPercent: c.accuracyPercent,
        unresolvedWrongs: c.unresolvedWrongs,
      });
    }
    return map;
  }, [stats]);

  const weakestKey = stats?.weakestCategory?.key ?? null;
  const personalProgressLoaded =
    stats !== null && Object.keys(progressByPaper).length > 0;
  const hasAnyUnresolvedWrong = useMemo(
    () =>
      Object.values(progressByPaper).some(
        (entry) => (entry.unresolvedWrong ?? 0) > 0
      ),
    [progressByPaper]
  );
  const isNoWrongsEmptyState =
    statusFilter === "with_wrongs" &&
    personalProgressLoaded &&
    !hasAnyUnresolvedWrong;
  const isLoadingWrongsFilter =
    statusFilter === "with_wrongs" && !personalProgressLoaded;

  return (
    <div className="space-y-6">
      {/* Adaptive CET-4 / CET-6 Level Switcher (activates automatically when CET-6 papers exist) */}
      {availableExamTypes.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-4 py-3 text-xs shadow-xs">
          <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
            题库级别
          </span>
          {(
            [
              { id: "all", label: "全部（四六级）" },
              { id: "cet4", label: "大学英语四级 CET-4" },
              { id: "cet6", label: "大学英语六级 CET-6" },
            ] as const
          ).map((lvl) => (
            <button
              key={lvl.id}
              type="button"
              onClick={() => {
                setSelectedExamType(lvl.id);
                setSelectedYear("all");
              }}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-full px-3 py-1 transition sm:min-h-0 ${
                selectedExamType === lvl.id
                  ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                  : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
              }`}
            >
              {lvl.label}
            </button>
          ))}
        </div>
      )}

      {/* Topic Selector Grid grouped by Reading / Listening / Subjective */}
      <div className="space-y-6">
        {GROUP_META.map((group) => {
          const GroupIcon = group.icon;
          const groupTopics = DRILL_TOPICS.filter((t) => t.group === group.key);
          return (
            <section key={group.key}>
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
                <GroupIcon className="h-3.5 w-3.5" />
                <span>{group.title}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {groupTopics.map((topic) => {
                  const isSelected = selectedTopic === topic.id;
                  const countInfo = countsByTopic[topic.id];
                  const catStat = topic.statsCategoryKey
                    ? categoryStatsMap.get(topic.statsCategoryKey)
                    : undefined;
                  const isWeakest =
                    weakestKey !== null && topic.statsCategoryKey === weakestKey;

                  return (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => {
                        setSelectedTopic(topic.id);
                        setSelectedYear("all");
                      }}
                      className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/60 shadow-xs"
                          : "border-[var(--paper-border)] bg-[var(--paper-surface)] hover:border-[var(--accent)]/40"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm font-bold text-[var(--ink)]">
                            {topic.label}
                          </div>
                          {isWeakest ? (
                            <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                              优先突破
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-[var(--paper-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                              {topic.part === "listening"
                                ? `${countInfo.playable} 篇有音频`
                                : `${countInfo.total} 篇真题`}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                          {topic.subtitle}
                        </p>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-[var(--paper-border)]/70 pt-3 text-[11px]">
                        <span className="text-[var(--ink-muted)] tabular-nums">
                          {topic.scoreHint}
                        </span>
                        {catStat && catStat.accuracyPercent !== null ? (
                          <span
                            className={`font-semibold tabular-nums ${
                              catStat.accuracyPercent >= 75
                                ? "text-[var(--correct)]"
                                : catStat.accuracyPercent >= 55
                                  ? "text-amber-700"
                                  : "text-[var(--wrong)]"
                            }`}
                          >
                            正确率 {catStat.accuracyPercent}%
                          </span>
                        ) : (
                          <span className="text-[var(--ink-muted)]">
                            {isSelected ? "已选中" : "点击抽题"}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Selected Topic Drill Builder & Unit List */}
      <section className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-[var(--paper-border)] pb-4 md:flex-row md:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Crosshair className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-lg font-bold text-[var(--ink)]">
                {activeTopicMeta.label} · 专项抽题台
              </h2>
              <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                共 {filteredUnits.length} 篇
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              连刷时顶部会自动出现「上一篇 / 下一篇」专项进度栏，可跨套卷连续作答并自动同步错题与生词。
            </p>
          </div>

          <button
            type="button"
            disabled={plannedQueue.length === 0}
            onClick={() => launchDrillQueue(plannedQueue, 0)}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white tabular-nums shadow-xs transition hover:brightness-95 disabled:opacity-50 sm:min-h-0"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>
              {plannedQueue.length > 0
                ? `连刷 ${plannedQueue.length} 篇`
                : "暂无可刷篇目"}
            </span>
          </button>
        </div>

        {/* Filter Controls */}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          {/* Batch Size */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
              连刷篇数
            </span>
            {BATCH_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setBatchSize(sz)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3 py-1 tabular-nums transition sm:min-h-0 sm:min-w-0 ${
                  batchSize === sz
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                }`}
              >
                {sz === 0 ? "全部" : `${sz} 篇`}
              </button>
            ))}
          </div>

          {/* Mode */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
              模式
            </span>
            {(
              [
                { id: "study", label: "精学模式" },
                { id: "exam", label: "考试模式" },
                { id: "analysis", label: "解析模式" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPracticeMode(m.id)}
                className={`inline-flex min-h-[44px] items-center justify-center rounded-full px-3 py-1 transition sm:min-h-0 ${
                  practiceMode === m.id
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Status Filter */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[11px] font-medium text-[var(--ink-muted)]">
              排序
            </span>
            {(
              [
                { id: "unpracticed_first", label: "未做优先" },
                { id: "all", label: "按年份" },
                { id: "with_wrongs", label: "仅含错题卷" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`inline-flex min-h-[44px] items-center justify-center rounded-full px-3 py-1 transition sm:min-h-0 ${
                  statusFilter === s.id
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Year Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-[var(--ink-muted)]">
              年份
            </span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="min-h-[44px] rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1 text-base font-medium text-[var(--ink)] tabular-nums focus:border-[var(--accent)] focus:outline-none sm:min-h-0 sm:px-2.5 sm:text-xs"
              aria-label="按年份筛选专项题"
            >
              <option value="all">全部年份</option>
              {availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y} 年
                </option>
              ))}
            </select>
          </div>

          {/* Listening Audio Filter */}
          {activeTopicMeta.part === "listening" && (
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 font-medium text-[var(--ink)] sm:min-h-0 sm:gap-1.5">
              <input
                type="checkbox"
                checked={onlyWithAudio}
                onChange={(e) => setOnlyWithAudio(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)] sm:h-3.5 sm:w-3.5"
              />
              <span>仅看有原声音频</span>
            </label>
          )}
        </div>

        {/* Unit List */}
        {filteredUnits.length === 0 ? (
          isLoadingWrongsFilter ? (
            <div className="mt-4 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-8 text-center text-xs text-[var(--ink-muted)]">
              正在加载错题记录…
            </div>
          ) : isNoWrongsEmptyState ? (
            <div className="mt-4 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-8 text-center text-xs text-[var(--ink-muted)]">
              <p className="text-[var(--ink)]">
                你还没有错题。先完整做一套真题并交卷，做错的题会自动出现在这里。
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("unpracticed_first");
                    setSelectedYear("all");
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-95 sm:min-h-0"
                >
                  查看全部真题篇目
                </button>
                <Link
                  href="/"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-4 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0"
                >
                  去卷库做整卷
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-8 text-center text-xs text-[var(--ink-muted)]">
              当前筛选条件下暂无匹配的专项真题，试试放宽年份或切换为「按年份」。
            </div>
          )
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredUnits.slice(0, 30).map((unit, idx) => {
              const prog = progressByPaper[unit.paperId];
              const practiced = (prog?.attemptCount ?? 0) > 0;
              const wrongCount = prog?.unresolvedWrong ?? 0;

              return (
                <button
                  key={`${unit.paperId}::${unit.unitId}`}
                  type="button"
                  onClick={() => launchDrillQueue(filteredUnits, idx)}
                  className="group flex flex-col justify-between rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-left transition hover:border-[var(--accent)]/50 hover:bg-white"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink)]">
                        {unit.paperTitle}
                      </span>
                      {practiced ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-[var(--correct)]">
                          <CheckCircle2 className="h-3 w-3" />
                          已刷
                        </span>
                      ) : (
                        <span className="shrink-0 rounded bg-[var(--paper-subtle)] px-1.5 py-0.5 text-[10px]">
                          未做
                        </span>
                      )}
                    </div>
                    <div
                      title={unit.label}
                      className="mt-1 line-clamp-2 text-xs font-medium text-[var(--ink-muted)] group-hover:text-[var(--ink)]"
                    >
                      {unit.label}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 text-[var(--ink-muted)] tabular-nums">
                      <span>{unit.questionCount} 题</span>
                      {unit.part === "listening" &&
                        (unit.hasAudio ? (
                          <span className="inline-flex items-center gap-0.5 text-teal-700">
                            <Volume2 className="h-3 w-3" />
                            音频
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-amber-700">
                            <VolumeX className="h-3 w-3" />
                            无音频
                          </span>
                        ))}
                      {wrongCount > 0 && (
                        <span className="text-[var(--wrong)]">
                          卷内待改错 {wrongCount}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent)]">
                      <span>开刷</span>
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {filteredUnits.length > 30 && (
          <p className="mt-3 text-center text-[11px] text-[var(--ink-muted)] tabular-nums">
            列表展示前 30 篇，点击上方「连刷」或筛选年份可覆盖全部 {filteredUnits.length} 篇。
          </p>
        )}
      </section>
    </div>
  );
}
