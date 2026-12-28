"use client";

import Link from "next/link";
import {
  ArrowRight,
  Award,
  BarChart3,
  Clock,
  Tag,
  Target,
  TrendingUp,
} from "lucide-react";
import type { StudyStatsSummary } from "@/lib/scoring/stats";
import { StudyShareCardButton } from "./StudyShareCardButton";

interface StatsDashboardProps {
  stats: StudyStatsSummary;
}

export function StatsDashboard({ stats }: StatsDashboardProps) {
  const hasTrend = stats.scoreTrend.length >= 2;
  const maxTrend = Math.max(
    450,
    ...stats.scoreTrend.map((p) => p.estimatedScore)
  );
  const minTrend = Math.min(
    250,
    ...stats.scoreTrend.map((p) => p.estimatedScore)
  );
  const span = Math.max(100, maxTrend - minTrend);

  return (
    <div className="space-y-4">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <Award className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>最高 710 估分</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[var(--ink)] tabular-nums">
            {stats.bestEstimatedScore !== null ? stats.bestEstimatedScore : "--"}
          </div>
          <div className="mt-1 text-[11px] text-[var(--ink-muted)] tabular-nums">
            {stats.bestEstimatedScore !== null
              ? stats.bestEstimatedScore >= 425
                ? "已过 425 及格线"
                : `距 425 线差 ${425 - stats.bestEstimatedScore} 分`
              : "完成一次整卷交卷后解锁"}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <BarChart3 className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>已刷套卷 / 次数</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[var(--ink)] tabular-nums">
            {stats.practicedPapersCount}
            <span className="ml-1 text-xs font-medium text-[var(--ink-muted)]">
              套 · {stats.totalAttempts} 次
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--ink-muted)] tabular-nums">
            待攻克错题 {stats.totalUnresolvedWrongs} 道
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>累计刷题时长</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[var(--ink)] tabular-nums">
            {stats.totalDurationMinutes}
            <span className="ml-1 text-xs font-medium text-[var(--ink-muted)]">
              分钟
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
            持续积累，稳步提分
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <Target className="h-3.5 w-3.5 text-[var(--correct)]" />
            <span>生词掌握进度</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[var(--ink)] tabular-nums">
            {stats.masteredVocab}
            <span className="ml-1 text-xs font-medium text-[var(--ink-muted)]">
              / {stats.totalVocab}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--ink-muted)] tabular-nums">
            {stats.totalVocab > 0
              ? `掌握率 ${Math.round((stats.masteredVocab / stats.totalVocab) * 100)}%`
              : "阅读点词即可一键收藏"}
          </div>
        </div>
      </div>

      {/* Weakest Section Diagnosis Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--accent)]/20 bg-[var(--accent-soft)]/70 p-4 sm:px-5">
        <div className="space-y-1">
          <div className="text-xs font-bold text-[var(--accent)]">
            薄弱题型
          </div>
          <p className="text-xs leading-relaxed text-[var(--ink)] tabular-nums">
            {stats.weakestCategory ? (
              <>
                当前最需要优先提分的模块是{" "}
                <strong>{stats.weakestCategory.label}</strong>
                {stats.weakestCategory.accuracyPercent !== null
                  ? `（累计正确率 ${stats.weakestCategory.accuracyPercent}%，${stats.weakestCategory.correct}/${stats.weakestCategory.attempted} 题）`
                  : ""}
                {stats.weakestCategory.unresolvedWrongs > 0
                  ? `，尚有 ${stats.weakestCategory.unresolvedWrongs} 道待攻克错题`
                  : ""}
                。建议采用“单篇精练 + 复盘定位句”集中突破。
              </>
            ) : (
              "做完一套卷，这里会标出你的薄弱题型。"
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StudyShareCardButton stats={stats} />
          <Link
            href={stats.recommendedPracticeHref}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
          >
            <span>{stats.recommendedPracticeLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Per-Section Accuracy Breakdown */}
        <section className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-5 lg:col-span-6">
          <h3 className="text-sm font-bold text-[var(--ink)]">
            四大客观题型正确率分布
          </h3>
          <div className="mt-4 space-y-4">
            {stats.categories.map((cat) => {
              const pct = cat.accuracyPercent ?? 0;
              const barColor =
                cat.accuracyPercent === null
                  ? "bg-[var(--paper-subtle)]"
                  : pct >= 75
                    ? "bg-[var(--correct)]"
                    : pct >= 55
                      ? "bg-amber-500"
                      : "bg-[var(--wrong)]";

              return (
                <div key={cat.key}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--ink)]">
                      {cat.label}
                    </span>
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {cat.accuracyPercent !== null ? (
                        <>
                          <strong className="text-[var(--ink)]">
                            {cat.accuracyPercent}%
                          </strong>{" "}
                          ({cat.correct}/{cat.attempted})
                        </>
                      ) : (
                        "尚未练习"
                      )}
                      {cat.unresolvedWrongs > 0 && (
                        <span className="ml-2 text-[var(--wrong)]">
                          · 待改错 {cat.unresolvedWrongs}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--paper-subtle)]">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{
                        width: `${cat.accuracyPercent !== null ? Math.max(4, pct) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 710 Score Trend Chart (Pure Responsive SVG) */}
        <section className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-5 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--ink)]">
              <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
              <span>整卷 710 估分趋势（最近 10 次）</span>
            </h3>
            <span className="text-[11px] text-[var(--ink-muted)]">
              虚线 = 425 及格线
            </span>
          </div>

          {stats.scoreTrend.length === 0 ? (
            <div className="mt-4 flex h-44 items-center justify-center rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 text-center text-xs text-[var(--ink-muted)]">
              完成整卷交卷后，这里会自动绘制你的四级 710 估分成长曲线。
            </div>
          ) : (
            <div className="mt-4">
              <svg
                viewBox="0 0 420 170"
                className="h-44 w-full overflow-visible"
                role="img"
                aria-label="四级 710 估分趋势图"
              >
                {/* 425 Pass Line */}
                {(() => {
                  const y425 =
                    140 - ((Math.min(maxTrend, Math.max(minTrend, 425)) - minTrend) / span) * 115;
                  return (
                    <g>
                      <line
                        x1={24}
                        x2={400}
                        y1={y425}
                        y2={y425}
                        stroke="currentColor"
                        strokeDasharray="4 4"
                        className="text-emerald-500/60"
                      />
                      <text
                        x={402}
                        y={y425 + 3}
                        fontSize={10}
                        className="fill-emerald-700"
                      >
                        425
                      </text>
                    </g>
                  );
                })()}

                {/* Connecting Path */}
                {hasTrend && (
                  <polyline
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={stats.scoreTrend
                      .map((p, idx) => {
                        const x =
                          32 +
                          (idx / Math.max(1, stats.scoreTrend.length - 1)) * 356;
                        const y =
                          140 - ((p.estimatedScore - minTrend) / span) * 115;
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />
                )}

                {/* Points & Labels */}
                {stats.scoreTrend.map((p, idx) => {
                  const x =
                    stats.scoreTrend.length === 1
                      ? 210
                      : 32 +
                        (idx / Math.max(1, stats.scoreTrend.length - 1)) * 356;
                  const y = 140 - ((p.estimatedScore - minTrend) / span) * 115;
                  return (
                    <g key={p.attemptId}>
                      <circle
                        cx={x}
                        cy={y}
                        r={4.5}
                        fill="var(--accent)"
                        stroke="white"
                        strokeWidth={2}
                      />
                      <text
                        x={x}
                        y={y - 10}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={700}
                        className="fill-[var(--ink)]"
                      >
                        {p.estimatedScore}
                      </text>
                      <text
                        x={x}
                        y={160}
                        textAnchor="middle"
                        fontSize={9}
                        className="fill-[var(--ink-muted)]"
                      >
                        {p.dateLabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>
      </div>

      {/* Reading Error Tag Distribution */}
      <section className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--ink)]">
            <Tag className="h-4 w-4 text-[var(--accent)]" />
            <span>阅读高频错因分布</span>
          </h3>
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)] tabular-nums">
            已标注 {stats.totalTaggedReadingWrongs} 道阅读错题
          </span>
        </div>

        {stats.readingErrorTagStats.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-5 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
            还没有带错因标签的阅读错题。在练习页复盘或错题本里给做错的阅读题点选错因，这里会自动汇总出你的高频错因排行榜。
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {stats.readingErrorTagStats.map((t, idx) => {
              const topCount = stats.readingErrorTagStats[0]?.count ?? 0;
              const width =
                topCount > 0 ? Math.max(6, Math.round((t.count / topCount) * 100)) : 0;
              return (
                <div key={t.tag}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="w-5 shrink-0 text-[11px] font-bold text-amber-600 tabular-nums">
                        #{idx + 1}
                      </span>
                      <span className="truncate font-semibold text-[var(--ink)]">
                        {t.tag}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                      <strong className="text-[var(--ink)]">{t.count}</strong> 次
                      <span className="ml-1.5 text-rose-500">{t.percent}%</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--paper-subtle)]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        idx === 0
                          ? "bg-gradient-to-r from-rose-500 to-amber-400"
                          : "bg-gradient-to-r from-rose-400/80 to-amber-300/80"
                      }`}
                      style={{ width: `${width}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
