import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { attempts, wrongQuestions } from "@/lib/db/schema";
import { listPaperSummaries } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export async function GET() {
  const summaries = listPaperSummaries();
  const db = await ensureDbReady();

  const [allAttempts, allWrong] = await Promise.all([
    db.select().from(attempts).orderBy(desc(attempts.submittedAt)),
    db.select().from(wrongQuestions),
  ]);

  const enriched = summaries.map((paper) => {
    const paperAttempts = allAttempts.filter((a) => a.paperId === paper.id);
    const latestAttempt = paperAttempts[0] ?? null;
    const bestScore = paperAttempts.reduce<number | null>((best, a) => {
      if (a.estimatedScore === null) return best;
      return best === null ? a.estimatedScore : Math.max(best, a.estimatedScore);
    }, null);
    const unresolvedWrong = allWrong.filter(
      (w) => w.paperId === paper.id && w.status === "unresolved"
    ).length;

    return {
      ...paper,
      stats: {
        attemptCount: paperAttempts.length,
        bestScore,
        unresolvedWrong,
        latestAttempt: latestAttempt
          ? {
              id: latestAttempt.id,
              scope: latestAttempt.scope,
              objectiveCorrect: latestAttempt.objectiveCorrect,
              objectiveTotal: latestAttempt.objectiveTotal,
              estimatedScore: latestAttempt.estimatedScore,
              submittedAt: latestAttempt.submittedAt,
            }
          : null,
      },
    };
  });

  return NextResponse.json({ papers: enriched });
}
