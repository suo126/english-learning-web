import { Suspense } from "react";
import { desc } from "drizzle-orm";
import { ReviewClient } from "@/components/review/ReviewClient";
import { ensureDbReady } from "@/lib/db";
import { vocabEntries, wrongQuestions } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const db = await ensureDbReady();
  const [wrongs, vocabs] = await Promise.all([
    db.select().from(wrongQuestions).orderBy(desc(wrongQuestions.updatedAt)),
    db.select().from(vocabEntries).orderBy(desc(vocabEntries.updatedAt)),
  ]);

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-8 text-sm text-[var(--ink-muted)]">
          正在加载错题与生词本...
        </div>
      }
    >
      <ReviewClient initialWrongs={wrongs} initialVocab={vocabs} />
    </Suspense>
  );
}
