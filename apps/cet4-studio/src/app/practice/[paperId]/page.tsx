import { Suspense } from "react";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { PracticeWorkspace } from "@/components/practice/PracticeWorkspace";
import { ensureDbReady } from "@/lib/db";
import { attempts } from "@/lib/db/schema";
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
  const rows = await db
    .select()
    .from(attempts)
    .where(eq(attempts.paperId, paperId))
    .orderBy(desc(attempts.submittedAt))
    .limit(1);

  const latestAttempt = rows[0] ?? null;

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-8 text-sm text-[var(--ink-muted)]">
          正在加载试卷工作台...
        </div>
      }
    >
      <PracticeWorkspace paper={paper} latestAttempt={latestAttempt} />
    </Suspense>
  );
}
