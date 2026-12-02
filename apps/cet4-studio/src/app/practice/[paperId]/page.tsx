import { Suspense } from "react";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { PracticeWorkspace } from "@/components/practice/PracticeWorkspace";
import { ensureDbReady } from "@/lib/db";
import { attempts, wrongQuestions } from "@/lib/db/schema";
import { loadPaperById } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export default async function PracticePaperPage({
  params,
}: {
  params: Promise<{ paperId: string }>;
}) {
  const { paperId } = await params;
  const paper = loadPaperById(paperId);
  if (!paper) {
    notFound();
  }

  const db = await ensureDbReady();
  const [attemptRows, paperWrongRows] = await Promise.all([
    db
      .select()
      .from(attempts)
      .where(eq(attempts.paperId, paperId))
      .orderBy(desc(attempts.submittedAt))
      .limit(20),
    db
      .select({
        id: wrongQuestions.id,
        questionId: wrongQuestions.questionId,
        unitId: wrongQuestions.unitId,
        status: wrongQuestions.status,
        errorTags: wrongQuestions.errorTags,
      })
      .from(wrongQuestions)
      .where(eq(wrongQuestions.paperId, paperId)),
  ]);

  const latestAttempt = attemptRows[0] ?? null;
  const unresolvedWrongRows = paperWrongRows
    .filter((row) => row.status === "unresolved")
    .map((row) => ({
      questionId: row.questionId,
      unitId: row.unitId,
    }));

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-8 text-sm text-[var(--ink-muted)]">
          正在加载试卷工作台...
        </div>
      }
    >
      <PracticeWorkspace
        paper={paper}
        latestAttempt={latestAttempt}
        paperAttempts={attemptRows}
        initialUnresolvedWrongs={unresolvedWrongRows}
        initialPaperWrongs={paperWrongRows}
      />
    </Suspense>
  );
}
