"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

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

interface HomeOverviewPayload {
  stats?: HomeOverviewStats;
  continue?: HomeContinueItem | null;
}

export function HomeOverview({ paperCount }: { paperCount: number }) {
  const [overview, setOverview] = useState<HomeOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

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
    const cancel = loadOverview();
    const onAuthChanged = () => {
      loadOverview();
    };
    window.addEventListener("cet4-auth-changed", onAuthChanged);
    return () => {
      cancel();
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

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center">
          <div className="text-xl font-bold text-[var(--ink)]">{paperCount}</div>
          <div className="text-xs text-[var(--ink-muted)]">收录套卷</div>
        </div>
        <Link
          href="/review"
          className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center transition hover:border-[var(--accent)]/40"
        >
          {loading ? (
            <div
              className="mx-auto my-1 h-5 w-10 animate-pulse rounded-md bg-[var(--paper-subtle)]"
              aria-label="加载待攻克错题数"
            />
          ) : (
            <div className="text-xl font-bold text-[var(--wrong)]">
              {unresolvedWrongs ?? "—"}
            </div>
          )}
          <div className="text-xs text-[var(--ink-muted)]">待攻克错题</div>
        </Link>
        <Link
          href="/review?tab=vocab"
          className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center transition hover:border-[var(--accent)]/40"
        >
          {loading ? (
            <div
              className="mx-auto my-1 h-5 w-10 animate-pulse rounded-md bg-[var(--paper-subtle)]"
              aria-label="加载复习中生词数"
            />
          ) : (
            <div className="text-xl font-bold text-[var(--accent)]">
              {learningVocab ?? "—"}
            </div>
          )}
          <div className="text-xs text-[var(--ink-muted)]">复习中生词</div>
        </Link>
      </div>

      {continueItem && (
        <div className="flex justify-end">
          <Link
            href={`/practice/${encodeURIComponent(continueItem.paperId)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
          >
            <span>继续上次：{continueItem.paperId} →</span>
          </Link>
        </div>
      )}
    </div>
  );
}
