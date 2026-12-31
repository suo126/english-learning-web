import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { peekIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { attempts, wrongQuestions } from "@/lib/db/schema";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import { listPaperSummaries } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // Read-only identity peek: avoid minting a competing guest cookie in parallel
  // with /api/me/overview on the homepage.
  const identity = await peekIdentity(req);
  const summaries = listPaperSummaries();

  const [allAttempts, allWrong] = identity
    ? await (async () => {
        const db = await ensureDbReady();
        return Promise.all([
          db
            .select()
            .from(attempts)
            .where(eq(attempts.userId, identity.userId))
            .orderBy(desc(attempts.submittedAt)),
          db
            .select()
            .from(wrongQuestions)
            .where(eq(wrongQuestions.userId, identity.userId)),
        ]);
      })()
    : [[], []];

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
      v: paper.version,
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

  return NextResponse.json(
    { papers: enriched },
    { headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}
