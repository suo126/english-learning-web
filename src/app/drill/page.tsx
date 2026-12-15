import { Suspense } from "react";
import { Crosshair } from "lucide-react";
import { DrillClient } from "@/components/drill/DrillClient";
import { listVisibleManifestEntries } from "@/lib/papers/manifest";

export const dynamic = "force-static";
export const revalidate = false;

export default function DrillPage() {
  const papers = listVisibleManifestEntries();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <section className="mb-6 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-7">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
          <Crosshair className="h-3.5 w-3.5" />
          <span>跨套卷专项攻坚 · 哪项薄弱练哪项</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-3xl">
          四级按题型专项突破
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--ink-muted)]">
          打破整卷限制，将 2020–2025 历年真题按 8 大官方题型聚合抽题。支持按年份、未做优先或错题所在篇一键生成专项连刷队列，刷完自动回写错题本与学情诊断。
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
