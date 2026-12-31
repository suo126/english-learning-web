"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookMarked,
  CalendarClock,
  Check,
  CheckCircle2,
  Flame,
  Pencil,
  RotateCcw,
  Target,
  X,
} from "lucide-react";

interface HomeOverviewStats {
  totalAttempts: number;
  totalUnresolvedWrongs: number;
  totalVocab: number;
  masteredVocab: number;
  practicedPapersCount: number;
}

interface HomeContinueItem {
  paperId: string;
  scope: string;
  mode: string;
  updatedAt: string;
}

interface WeakestCategorySummary {
  key: "listening" | "banked_cloze" | "long_reading" | "careful_reading";
  label: string;
  accuracyPercent: number | null;
  unresolvedWrongs: number;
}

interface HomeOverviewPayload {
  profile?: {
    targetExamDate: string | null;
    displayName: string | null;
  };
  stats?: HomeOverviewStats;
  streakDays?: number;
  todayActive?: boolean;
  recentActivityDates?: string[];
  weakestCategory?: WeakestCategorySummary | null;
  recommendedPracticeHref?: string;
  recommendedPracticeLabel?: string;
  continue?: HomeContinueItem | null;
  dueWrong?: number;
  dueVocab?: number;
}

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function formatDateKey(date: Date): string {
  const shifted = new Date(date.getTime() + BEIJING_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Returns the 2nd Saturday of June (month=6) or December (month=12) for a given year. */
function secondSaturdayOf(year: number, month: 6 | 12): string {
  const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const offsetToFirstSat = (6 - firstDay + 7) % 7;
  const secondSatDay = 1 + offsetToFirstSat + 7;
  return `${year}-${String(month).padStart(2, "0")}-${String(secondSatDay).padStart(2, "0")}`;
}

/** Computes the next upcoming official CET-4 exam date (2nd Saturday of June or December). */
function getNextDefaultCet4Date(todayKey: string): string {
  const year = Number(todayKey.slice(0, 4));
  const candidates = [
    secondSaturdayOf(year, 6),
    secondSaturdayOf(year, 12),
    secondSaturdayOf(year + 1, 6),
  ];
  return candidates.find((d) => d >= todayKey) ?? candidates[candidates.length - 1];
}

function diffDaysBetweenKeys(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split("-").map(Number);
  const [ty, tm, td] = toKey.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / ONE_DAY_MS);
}

function formatFriendlyDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  if (!y || !m || !d) return dateKey;
  return `${y}年${Number(m)}月${Number(d)}日`;
}

function weakestCategoryToDrillTopic(
  key: WeakestCategorySummary["key"]
): string {
  switch (key) {
    case "listening":
      return "listening_a";
    case "banked_cloze":
      return "banked_cloze";
    case "long_reading":
      return "long_reading";
    case "careful_reading":
      return "careful_reading";
  }
}

export function HomeOverview({
  paperCount,
  paperTitles = {},
}: {
  paperCount: number;
  paperTitles?: Record<string, string>;
}) {
  const [overview, setOverview] = useState<HomeOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const [editingDate, setEditingDate] = useState(false);
  const [draftDate, setDraftDate] = useState("");
  const [savingDate, setSavingDate] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);

  const todayKey = useMemo(() => formatDateKey(new Date()), []);
  const defaultExamDate = useMemo(
    () => getNextDefaultCet4Date(todayKey),
    [todayKey]
  );

  const last28Days = useMemo(() => {
    const nowMs = Date.now();
    const list: string[] = [];
    for (let i = 27; i >= 0; i -= 1) {
      list.push(formatDateKey(new Date(nowMs - i * ONE_DAY_MS)));
    }
    return list;
  }, []);

  const loadOverview = useCallback(() => {
    let alive = true;
    setLoading(true);
    fetch("/api/me/overview", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HomeOverviewPayload | null) => {
        if (alive && data?.stats) setOverview(data);
      })
      .catch(() => {
        // personal numbers fall back to placeholder when the API is unreachable
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let cancelCurrent = loadOverview();
    const onAuthChanged = () => {
      cancelCurrent();
      cancelCurrent = loadOverview();
    };
    window.addEventListener("cet4-auth-changed", onAuthChanged);
    return () => {
      cancelCurrent();
      window.removeEventListener("cet4-auth-changed", onAuthChanged);
    };
  }, [loadOverview]);

  const stats = overview?.stats ?? null;
  const unresolvedWrongs = stats?.totalUnresolvedWrongs;
  const learningVocab =
    stats === null
      ? undefined
      : Math.max(0, stats.totalVocab - stats.masteredVocab);
  const continueItem = overview?.continue ?? null;
  const dueWrong = overview?.dueWrong ?? 0;
  const dueVocab = overview?.dueVocab ?? 0;
  const streakDays = overview?.streakDays ?? 0;
  const todayActive = Boolean(overview?.todayActive);
  const activeDatesSet = useMemo(
    () => new Set(overview?.recentActivityDates ?? []),
    [overview?.recentActivityDates]
  );

  const customExamDate = overview?.profile?.targetExamDate ?? null;
  const effectiveExamDate = customExamDate || defaultExamDate;
  const daysRemaining = diffDaysBetweenKeys(todayKey, effectiveExamDate);

  const handleOpenEditDate = () => {
    setDraftDate(effectiveExamDate);
    setDateError(null);
    setEditingDate(true);
  };

  const handleSaveExamDate = async (nextDate: string | null) => {
    setSavingDate(true);
    setDateError(null);
    try {
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetExamDate: nextDate }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(err?.error?.message || "保存考期失败");
      }
      const json = (await res.json()) as {
        profile?: { targetExamDate: string | null; displayName: string | null };
      };
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                targetExamDate: json.profile?.targetExamDate ?? nextDate,
                displayName:
                  json.profile?.displayName ?? prev.profile?.displayName ?? null,
              },
            }
          : prev
      );
      setEditingDate(false);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "";
      setDateError(
        /[\u4e00-\u9fff]/.test(rawMsg) ? rawMsg : "保存失败，请检查网络后重试"
      );
    } finally {
      setSavingDate(false);
    }
  };

  const weakestDrillHref = overview?.weakestCategory
    ? `/drill?topic=${weakestCategoryToDrillTopic(overview.weakestCategory.key)}`
    : "/drill";
  const weakestDrillLabel = overview?.weakestCategory
    ? `专项突破：${overview.weakestCategory.label}`
    : "按题型专项突破";
  const isFirstVisit =
    !loading &&
    stats !== null &&
    stats.totalAttempts === 0 &&
    stats.totalVocab === 0 &&
    continueItem === null;
  const firstVisitCtaHref =
    overview?.recommendedPracticeHref || "/drill?topic=careful_reading";
  const firstVisitCtaLabel =
    overview?.recommendedPracticeLabel ?? "去练第一套真题";

  return (
    <div className="mt-3 space-y-3 border-t border-[var(--paper-border)] pt-3 sm:mt-4 sm:space-y-4 sm:pt-4">
      {/* Row 1: Countdown Hero Card + 28-Day Streak + Low-Contrast Stat Summary */}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
        {/* Exam Countdown Card (Single Primary Hero Metric) */}
        <div className="flex flex-col justify-between rounded-xl border border-[var(--accent)]/20 bg-[var(--accent-soft)] p-3 sm:p-4 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--accent)]">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" />
              <span>四级考试倒计时</span>
            </div>
            {!editingDate ? (
              <button
                type="button"
                onClick={handleOpenEditDate}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)] sm:min-h-0 sm:px-1.5 sm:py-0.5"
                title="自定义目标考试日期"
              >
                <Pencil className="h-3 w-3" />
                <span>{customExamDate ? "改期" : "自定义"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingDate(false);
                  setDateError(null);
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] sm:min-h-0 sm:min-w-0 sm:p-0.5"
                aria-label="取消编辑日期"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {!editingDate ? (
            <div className="mt-2 flex items-end justify-between gap-2 sm:mt-3">
              <div className="flex items-baseline gap-1.5">
                {daysRemaining > 0 ? (
                  <>
                    <span className="text-4xl font-extrabold leading-none tracking-tight text-[var(--accent)] tabular-nums">
                      {daysRemaining}
                    </span>
                    <span className="text-xs font-medium text-[var(--ink-muted)]">
                      天后开考
                    </span>
                  </>
                ) : daysRemaining === 0 ? (
                  <span className="text-base font-bold text-[var(--accent)]">
                    今天就是考场日，稳住发挥！
                  </span>
                ) : (
                  <span className="text-sm font-semibold text-[var(--ink)]">
                    目标考期已过，点击右上角更新
                  </span>
                )}
              </div>
              <span className="shrink-0 text-xs text-[var(--ink-muted)] tabular-nums">
                {formatFriendlyDate(effectiveExamDate)}
              </span>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="date"
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1 text-base text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none sm:min-h-0 sm:px-2 sm:text-xs"
                  aria-label="选择目标考试日期"
                />
                <button
                  type="button"
                  disabled={savingDate || !draftDate}
                  onClick={() => handleSaveExamDate(draftDate)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-50 sm:min-h-0 sm:px-2.5"
                >
                  <Check className="h-3 w-3" />
                  <span>{savingDate ? "保存中" : "保存"}</span>
                </button>
                {customExamDate && (
                  <button
                    type="button"
                    disabled={savingDate}
                    onClick={() => handleSaveExamDate(null)}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] sm:min-h-0 sm:px-2"
                    title="恢复默认下场官方考期"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>默认</span>
                  </button>
                )}
              </div>
              {dateError && (
                <p className="text-[11px] text-[var(--wrong)]">{dateError}</p>
              )}
            </div>
          )}
        </div>

        {/* Streak + 28-Day Activity Heatmap */}
        <div className="flex flex-col justify-between rounded-xl bg-[var(--paper-subtle)]/70 p-3 sm:p-4 lg:col-span-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 text-[var(--ink-muted)]">
              <Flame
                className={`h-3.5 w-3.5 shrink-0 ${
                  streakDays > 0 ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                }`}
              />
              <span>
                连续学习{" "}
                <strong className="font-semibold text-[var(--ink)] tabular-nums">
                  {loading ? "—" : streakDays}
                </strong>{" "}
                天
              </span>
            </div>
            <span
              className={`text-[11px] font-medium ${
                todayActive
                  ? "text-[var(--correct)]"
                  : "text-[var(--ink-muted)]"
              }`}
            >
              {todayActive ? "今日已打卡" : "今日待开始"}
            </span>
          </div>

          <div className="mt-2 sm:mt-3">
            <div
              className="grid grid-cols-14 gap-1"
              aria-label="近 28 天学习活跃记录"
            >
              {last28Days.map((dayKey) => {
                const active = activeDatesSet.has(dayKey);
                const isToday = dayKey === todayKey;
                return (
                  <span
                    key={dayKey}
                    title={`${dayKey}${active ? " · 已学习" : " · 未记录"}`}
                    className={`h-2.5 w-full rounded-[3px] transition ${
                      active
                        ? "bg-[var(--accent)]"
                        : "bg-[var(--paper-border)]/80"
                    } ${isToday ? "ring-1 ring-[var(--ink)]/40 ring-offset-1" : ""}`}
                  />
                );
              })}
            </div>
            <div className="mt-1.5 text-[11px] text-[var(--ink-muted)] sm:mt-2">
              近 28 天活跃
            </div>
          </div>
        </div>

        {/* Low-Contrast Stat Summary Row */}
        <div className="flex flex-col justify-between rounded-xl bg-[var(--paper-subtle)]/70 p-3 sm:p-4 lg:col-span-4">
          <div className="hidden text-xs font-medium text-[var(--ink-muted)] sm:block">
            学习概览
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-[var(--ink-muted)] sm:mt-3">
            <span className="inline-flex items-baseline gap-1">
              <span>收录</span>
              <strong className="text-sm font-semibold text-[var(--ink)] tabular-nums">
                {paperCount}
              </strong>
              <span>套</span>
            </span>
            <span aria-hidden="true" className="text-[var(--ink-muted)]/50">
              ·
            </span>
            <Link
              href="/review"
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink)] sm:min-h-0"
            >
              <span>待攻克错题</span>
              <strong
                aria-label={loading ? "加载待攻克错题数" : undefined}
                className={`text-sm font-semibold tabular-nums ${
                  !loading && (unresolvedWrongs ?? 0) > 0
                    ? "text-[var(--wrong)]"
                    : "text-[var(--ink)]"
                }`}
              >
                {loading ? "—" : (unresolvedWrongs ?? "—")}
              </strong>
            </Link>
            <span aria-hidden="true" className="text-[var(--ink-muted)]/50">
              ·
            </span>
            <Link
              href="/review?tab=vocab"
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink)] sm:min-h-0"
            >
              <span>复习中生词</span>
              <strong
                aria-label={loading ? "加载复习中生词数" : undefined}
                className={`text-sm font-semibold tabular-nums ${
                  !loading && (learningVocab ?? 0) > 0
                    ? "text-[var(--accent)]"
                    : "text-[var(--ink)]"
                }`}
              >
                {loading ? "—" : (learningVocab ?? "—")}
              </strong>
            </Link>
          </div>
        </div>
      </div>

      {/* Row 2: Today's Review Queue & Quick Launch Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--paper-border)] pt-3 sm:gap-3 sm:pt-4">
        {isFirstVisit ? (
          <>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              还没开始？做完第一套真题后，错题与生词会自动记录，无需先注册。
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Link
                href={firstVisitCtaHref}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white transition hover:brightness-95 sm:min-h-0 sm:px-3"
              >
                <span>{firstVisitCtaLabel}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </Link>
              <Link
                href={weakestDrillHref}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--paper-subtle)] px-3 py-1.5 font-medium text-[var(--ink)] transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] sm:min-h-0 sm:py-1"
              >
                <span>{weakestDrillLabel}</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-[var(--ink-muted)]">今日待办</span>

              <Link
                href="/review?tab=vocab&autostart=flashcard"
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 py-1.5 font-medium tabular-nums transition sm:min-h-0 sm:py-1 ${
                  dueVocab > 0
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-95"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {dueVocab > 0 ? (
                  <BookMarked className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--correct)]" />
                )}
                <span>
                  {loading
                    ? "到期生词 …"
                    : dueVocab > 0
                      ? `复习 ${dueVocab} 个到期生词`
                      : "今日生词已清零"}
                </span>
              </Link>

              <Link
                href={
                  dueWrong > 0
                    ? "/review?tab=wrong&filter=unresolved&autostart=wrong-srs"
                    : "/review?tab=wrong&filter=unresolved"
                }
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 py-1.5 font-medium tabular-nums transition sm:min-h-0 sm:py-1 ${
                  dueWrong > 0
                    ? "bg-[var(--wrong-soft)] text-[var(--wrong)] hover:brightness-95"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {dueWrong > 0 ? (
                  <Target className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--correct)]" />
                )}
                <span>
                  {loading
                    ? "到期错题 …"
                    : dueWrong > 0
                      ? `攻克 ${dueWrong} 道到期错题`
                      : "暂无到期错题"}
                </span>
              </Link>

              <Link
                href={weakestDrillHref}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--paper-subtle)] px-3 py-1.5 font-medium text-[var(--ink)] transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] sm:min-h-0 sm:py-1"
              >
                <span>{weakestDrillLabel}</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {continueItem && (
              <Link
                href={`/practice/${encodeURIComponent(continueItem.paperId)}`}
                className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white transition hover:brightness-95 sm:min-h-0 sm:px-3"
              >
                <span className="truncate">
                  继续上次：{paperTitles[continueItem.paperId] ?? continueItem.paperId}
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}
