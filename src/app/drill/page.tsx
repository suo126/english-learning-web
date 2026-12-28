import { Suspense } from "react";
import { DrillClient } from "@/components/drill/DrillClient";
import { listVisibleManifestEntries } from "@/lib/papers/manifest";

export const dynamic = "force-static";
export const revalidate = false;

export default function DrillPage() {
  const papers = listVisibleManifestEntries();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <section className="mb-6 rounded-3xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6">
        <p className="mb-2 text-xs font-medium text-[var(--accent)]">
          跨套卷专项
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-3xl">
          按题型专项突破
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--ink-muted)]">
          <span className="tabular-nums">{papers.length}</span> 套真题按 8 个题型聚合，可按年份或错题所在篇连刷，刷完自动记入错题本。
        </p>
      </section>

      <Suspense
        fallback={
          <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-8 text-center text-xs text-[var(--ink-muted)]">
            正在加载专项题库…
          </div>
        }
      >
        <DrillClient papers={papers} />
      </Suspense>
    </div>
  );
}
