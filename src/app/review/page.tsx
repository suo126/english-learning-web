import { Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import { ReviewClient } from "@/components/review/ReviewClient";
import { peekIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { attempts, vocabEntries, wrongQuestions } from "@/lib/db/schema";
import { listPaperSummaries } from "@/lib/papers/loader";
import { computeStudyStats } from "@/lib/scoring/stats";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const identity = await peekIdentity();
  const db = identity ? await ensureDbReady() : null;
  const [allAttempts, wrongs, vocabs] =
    identity && db
      ? await Promise.all([
          db
            .select()
            .from(attempts)
            .where(eq(attempts.userId, identity.userId))
            .orderBy(desc(attempts.submittedAt)),
          db
            .select()
            .from(wrongQuestions)
            .where(eq(wrongQuestions.userId, identity.userId))
            .orderBy(desc(wrongQuestions.updatedAt)),
          db
            .select()
            .from(vocabEntries)
            .where(eq(vocabEntries.userId, identity.userId))
            .orderBy(desc(vocabEntries.updatedAt)),
        ])
      : [[], [], []];

  const papers = listPaperSummaries();
  const defaultPaperId = papers[0]?.id ?? "sample-cet4";
  const stats = await computeStudyStats(allAttempts, wrongs, vocabs, defaultPaperId);

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-8 text-sm text-[var(--ink-muted)]">
          正在加载错题与生词本…
        </div>
      }
    >
      <ReviewClient
        key={identity?.userId ?? "anon"}
        userId={identity?.userId ?? null}
        initialWrongs={wrongs}
        initialVocab={vocabs}
        initialStats={stats}
      />
    </Suspense>
  );
}
