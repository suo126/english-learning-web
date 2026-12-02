import Link from "next/link";
import { desc } from "drizzle-orm";
import {
  ArrowRight,
  BookOpen,
  FileCheck2,
  Headphones,
  Languages,
  PenTool,
  Sparkles,
  Terminal,
} from "lucide-react";
import { ensureDbReady } from "@/lib/db";
import { attempts, vocabEntries, wrongQuestions } from "@/lib/db/schema";
import { listPaperSummaries } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

const DIFFICULTY_LABEL: Record<string, { text: string; cls: string }> = {
  easy: { text: "偏易", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  medium: { text: "适中", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  hard: { text: "偏难", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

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

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Hero & Overview Stats */}
      <section className="mb-8 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>动静分离 · 本地 SQLite 持久化</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-3xl">
              英语四级刷题与精读卷库
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              真题包以静态文件存放于 <code className="rounded bg-[var(--paper-subtle)] px-1.5 py-0.5 text-xs">content/papers/</code>，做题记录、错题笔记、生词本与查词缓存均落在本地 SQLite，随时可导出为 Markdown 复盘。
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-3 text-center">
              <div className="text-xl font-bold text-[var(--ink)]">
                {papers.length}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">静态套卷</div>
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

      {/* Paper Cards */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--ink)]">
            可选试卷（按考期排序）
          </h2>
          <span className="text-xs text-[var(--ink-muted)]">
            累计提交 {allAttempts.length} 次刷题记录
          </span>
        </div>

        {papers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-10 text-center text-sm text-[var(--ink-muted)]">
            当前 <code className="rounded bg-[var(--paper-subtle)] px-1.5 py-0.5">content/papers/</code> 下暂无有效试卷包。
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {papers.map((paper) => {
              const paperAttempts = allAttempts.filter(
                (a) => a.paperId === paper.id
              );
              const latest = paperAttempts[0];
              const paperUnresolved = allWrongs.filter(
                (w) => w.paperId === paper.id && w.status === "unresolved"
              ).length;
              const diff =
                DIFFICULTY_LABEL[paper.difficulty] ?? DIFFICULTY_LABEL.medium;

              return (
                <article
                  key={paper.id}
                  className="flex flex-col justify-between rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs transition hover:border-[var(--accent)]/40 hover:shadow-sm"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-[var(--ink)] px-2 py-0.5 text-xs font-semibold uppercase text-white">
                          {paper.examType}
                        </span>
                        <span className="text-xs font-medium text-[var(--ink-muted)]">
                          {paper.year} 年 {paper.month} 月 · 第 {paper.setNumber} 套
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                            paper.audioStatus === "complete"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                          title={
                            paper.audioStatus === "complete"
                              ? "听力音轨完整"
                              : paper.audioStatus === "partial"
                                ? `有 ${paper.missingAudioUnits} 个听力单元暂缺 MP3`
                                : "暂缺听力 MP3，仍可看原文与刷题"
                          }
                        >
                          {paper.audioStatus === "complete"
                            ? "完整"
                            : paper.audioStatus === "partial"
                              ? "部分缺音频"
                              : "缺音频"}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${diff.cls}`}
                        >
                          难度 {diff.text}
                        </span>
                      </div>
                    </div>

                    <h3 className="mt-3 text-lg font-bold text-[var(--ink)]">
                      {paper.title}
                    </h3>

                    {paper.description && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                        {paper.description}
                      </p>
                    )}

                    {/* Tags */}
                    {paper.tags.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {paper.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-[var(--paper-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Quick Section Shortcuts */}
                    <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      {paper.counts.readingUnits > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=reading`}
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          <span>阅读 ({paper.counts.readingQuestions}题)</span>
                        </Link>
                      )}
                      {paper.counts.listeningUnits > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=listening`}
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <Headphones className="h-3.5 w-3.5" />
                          <span>听力 ({paper.counts.listeningQuestions}题)</span>
                        </Link>
                      )}
                      {paper.counts.writing > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=writing`}
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <PenTool className="h-3.5 w-3.5" />
                          <span>写作</span>
                        </Link>
                      )}
                      {paper.counts.translation > 0 && (
                        <Link
                          href={`/practice/${paper.id}?part=translation`}
                          className="flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-2 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <Languages className="h-3.5 w-3.5" />
                          <span>翻译</span>
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Footer Progress & Primary Action */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--paper-border)] pt-4">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-muted)]">
                      {latest ? (
                        <>
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--correct)]">
                            <FileCheck2 className="h-3.5 w-3.5" />
                            上次 {latest.objectiveCorrect}/{latest.objectiveTotal} 题
                            {latest.estimatedScore !== null
                              ? ` · 估分 ${Math.round(latest.estimatedScore)}`
                              : ""}
                          </span>
                          {paperUnresolved > 0 && (
                            <span className="text-[var(--wrong)]">
                              待改错 {paperUnresolved} 题
                            </span>
                          )}
                        </>
                      ) : (
                        <span>尚未开始 · 共 {paper.counts.totalObjectiveQuestions} 道客观题</span>
                      )}
                    </div>

                    <Link
                      href={`/practice/${paper.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-95"
                    >
                      <span>{latest ? "继续刷题 / 复盘" : "开始刷题"}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Offline Pipeline Quick Guide */}
      <section className="mt-8 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-subtle)]/70 p-5">
        <div className="flex items-start gap-3">
          <Terminal className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
          <div className="text-xs leading-relaxed text-[var(--ink-muted)]">
            <div className="font-semibold text-[var(--ink)]">
              如何添加新的真题包（离线管线）
            </div>
            <p className="mt-1">
              在 <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">apps/cet4-studio/content/papers/&lt;paperId&gt;/</code> 下放入符合 Schema 的 <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">paper.json</code> 与音频文件（如 <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">audio.mp3</code>），执行{" "}
              <code className="rounded bg-white px-1.5 py-0.5 text-[var(--ink)]">
                pnpm --filter @vibe/cet4-studio validate:papers
              </code>{" "}
              通过 Zod 与引用完整性校验后刷新页面即可出现。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
