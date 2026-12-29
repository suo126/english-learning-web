"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, RefreshCw } from "lucide-react";
import { captureClientException } from "@/lib/observability-client";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app-error]", error);
    captureClientException(error, { tags: { boundary: "root" } });
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[65vh] max-w-2xl items-center justify-center px-4 py-12 sm:px-6">
      <div className="w-full rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-8 text-center shadow-xs sm:p-10">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--wrong-soft)] text-[var(--wrong)]">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--wrong)]">
          页面加载异常
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[var(--ink)]">
          页面暂时开小差了
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
          可能是网络波动或服务端短暂繁忙导致的异常。你的本地作答草稿不会丢失，请重试加载或返回首页卷库。
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重试加载</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-5 py-2.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回卷库</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
