import Link from "next/link";
import { desc } from "drizzle-orm";
import { Sparkles, Terminal } from "lucide-react";
import {
  PaperLibraryClient,
  type PaperProgressMeta,
} from "@/components/home/PaperLibraryClient";
import { ensureDbReady } from "@/lib/db";
import { attempts, vocabEntries, wrongQuestions } from "@/lib/db/schema";
import { listPaperSummaries } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const papers = listPaperSummaries();
  const db = await ensureDbReady();
  const [allAttempts, allWrongs, allVocab] = await Promise.all([
    db.select().from(attempts).orderBy(desc(attempts.submittedAt)),
    db.select().from(wrongQuestions),
    db.select().from(vocabEntries),
  ]);

  const unresolvedWrongTotal = allWrongs.filter(
    (w) => w.status === "unresolved"
  ).length;
  const unmasteredVocabTotal = allVocab.filter((v) => v.mastered === 0).length;

  const progressByPaper: Record<string, PaperProgressMeta> = {};
  for (const paper of papers) {
    const paperAttempts = allAttempts.filter((a) => a.paperId === paper.id);
    const latest = paperAttempts[0];
    const unresolvedWrongs = allWrongs.filter(
      (w) => w.paperId === paper.id && w.status === "unresolved"
    ).length;
    if (latest || unresolvedWrongs > 0) {
      progressByPaper[paper.id] = {
        attemptCount: paperAttempts.length,
        latestCorrect: latest?.objectiveCorrect ?? 0,
        latestTotal: latest?.objectiveTotal ?? 0,
        latestEstimatedScore: latest?.estimatedScore ?? null,
        unresolvedWrongs,
      };
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Hero & Overview Stats */}
      <section className="mb-6 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>2020–2025 历年四级真题 · 离线可刷</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-3xl">
              英语四级刷题与精读卷库
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              支持单篇精练与整卷模考、原声听力 A-B 复读、点词即查与一键生词本。所有做题记录、错题笔记与生词沉淀均安全保存在本地，支持随时导出 Markdown 复盘。
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center">
              <div className="text-xl font-bold text-[var(--ink)]">
                {papers.length}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">收录套卷</div>
            </div>
            <Link
              href="/review"
              className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center transition hover:border-[var(--accent)]/40"
            >
              <div className="text-xl font-bold text-[var(--wrong)]">
                {unresolvedWrongTotal}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">待攻克错题</div>
            </Link>
            <Link
              href="/review?tab=vocab"
              className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center transition hover:border-[var(--accent)]/40"
            >
              <div className="text-xl font-bold text-[var(--accent)]">
                {unmasteredVocabTotal}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">复习中生词</div>
            </Link>
          </div>
        </div>
      </section>

      {/* Interactive Filterable Paper Library */}
      <PaperLibraryClient
        papers={papers}
        progressByPaper={progressByPaper}
        totalAttempts={allAttempts.length}
      />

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
          通过校验后刷新页面即可出现。
        </p>
      </details>
    </div>
  );
}
