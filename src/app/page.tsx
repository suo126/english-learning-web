import Link from "next/link";
import { Sparkles, Terminal } from "lucide-react";
import { HomeOverview } from "@/components/home/HomeOverview";
import { PaperLibraryClient } from "@/components/home/PaperLibraryClient";
import { listVisibleManifestEntries } from "@/lib/papers/manifest";

// Fully static: the paper list comes from the build-time manifest, and every
// personal number is fetched on the client from /api/stats.
export const dynamic = "force-static";
export const revalidate = false;

export default function HomePage() {
  const papers = listVisibleManifestEntries();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Hero & Overview Stats */}
      <section className="mb-6 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>2020–2025 历年四级真题 · 精读与模考</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-3xl">
              英语四级刷题与精读卷库
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              支持单篇精练与整卷模考、原声听力 A-B 复读、点词即查与 SM-2 间隔重复生词本。做题记录、错题笔记与生词沉淀均保存在游客档案中，登录后自动合并，支持随时导出 Markdown 复盘。
            </p>
          </div>

          <HomeOverview paperCount={papers.length} />
        </div>
      </section>

      {/* Interactive Filterable Paper Library */}
      <PaperLibraryClient papers={papers} />

      {/* Collapsible Developer Note for Adding Papers */}
      <details className="mt-8 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-subtle)]/60 p-4 text-xs text-[var(--ink-muted)]">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-[var(--ink)]">
          <Terminal className="h-4 w-4 text-[var(--accent)]" />
          <span>扩展卷库说明（导入自定义真题包）</span>
        </summary>
        <p className="mt-2.5 pl-6 leading-relaxed">
          在{" "}
          <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">
            apps/cet4-studio/content/papers/&lt;paperId&gt;/
          </code>{" "}
          下放入符合 Schema 的{" "}
          <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">
            paper.json
          </code>{" "}
          与音频文件（如{" "}
          <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">
            audio.mp3
          </code>
          ），执行{" "}
          <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">
            pnpm --filter @vibe/cet4-studio validate:papers
          </code>{" "}
          通过校验、重新构建生成 manifest 后刷新页面即可出现。
        </p>
      </details>
    </div>
  );
}
