"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface HomeOverviewStats {
  totalAttempts: number;
  totalUnresolvedWrongs: number;
  totalVocab: number;
  masteredVocab: number;
  practicedPapersCount: number;
}

export function HomeOverview({ paperCount }: { paperCount: number }) {
  const [stats, setStats] = useState<HomeOverviewStats | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/stats", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { stats?: HomeOverviewStats } | null) => {
        if (alive && data?.stats) setStats(data.stats);
      })
      .catch(() => {
        // personal numbers stay at their placeholder when the API is unreachable
      });
    return () => {
      alive = false;
    };
  }, []);

  const unresolvedWrongs = stats?.totalUnresolvedWrongs;
  const learningVocab =
    stats === null ? undefined : Math.max(0, stats.totalVocab - stats.masteredVocab);

  return (
    <div className="grid grid-cols-3 gap-3 sm:gap-4">
      <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center">
        <div className="text-xl font-bold text-[var(--ink)]">{paperCount}</div>
        <div className="text-xs text-[var(--ink-muted)]">收录套卷</div>
      </div>
      <Link
        href="/review"
        className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center transition hover:border-[var(--accent)]/40"
      >
        <div className="text-xl font-bold text-[var(--wrong)]">
          {unresolvedWrongs ?? "—"}
        </div>
        <div className="text-xs text-[var(--ink-muted)]">待攻克错题</div>
      </Link>
      <Link
        href="/review?tab=vocab"
        className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center transition hover:border-[var(--accent)]/40"
      >
        <div className="text-xl font-bold text-[var(--accent)]">
          {learningVocab ?? "—"}
        </div>
        <div className="text-xs text-[var(--ink-muted)]">复习中生词</div>
      </Link>
    </div>
  );
}
