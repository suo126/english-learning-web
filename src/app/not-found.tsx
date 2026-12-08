import Link from "next/link";
import { ArrowLeft, BookMarked, FileQuestion } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-2xl items-center justify-center px-4 py-12 sm:px-6">
      <div className="w-full rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-8 text-center shadow-xs sm:p-10">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
          <FileQuestion className="h-7 w-7" />
        </div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
          404 · 页面不存在
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[var(--ink)]">
          这套卷子或页面不存在 / 已下线
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
          请检查链接是否正确，或回到首页卷库重新选择历年四级真题，也可以前往错题与生词本继续复盘。
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回卷库</span>
          </Link>
          <Link
            href="/review"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-5 py-2.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <BookMarked className="h-3.5 w-3.5" />
            <span>去错题本</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
