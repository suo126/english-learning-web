import { NextResponse } from "next/server";
import { applySessionCookies, resolveIdentity } from "@/lib/auth/session";
import { apiErrorResponse } from "@/lib/http/origin";
import { getUserPaperProgress } from "@/lib/me/queries";
import { getManifestEntryById } from "@/lib/papers/manifest";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim() ?? "";

  if (!paperId) {
    return apiErrorResponse(400, "INVALID_INPUT", "paperId is required");
  }

  const manifestEntry = getManifestEntryById(paperId);
  if (!manifestEntry || !manifestEntry.published || manifestEntry.hidden) {
    return apiErrorResponse(404, "NOT_FOUND", "Paper not found");
  }

  const identity = await resolveIdentity(req);
  const progress = await getUserPaperProgress(identity.userId, paperId);

  return applySessionCookies(
    NextResponse.json(
      {
        userId: identity.userId,
        attempts: progress.recentAttempts.map((row) => ({
          id: row.id,
          scope: row.scope,
          mode: row.mode,
          answersJson: row.answersJson,
          eliminatedJson: row.eliminatedJson,
          objectiveCorrect: row.objectiveCorrect,
          objectiveTotal: row.objectiveTotal,
          estimatedScore: row.estimatedScore,
          submittedAt: row.submittedAt,
        })),
        wrongQuestionIds: progress.unresolvedWrongs.map((w) => w.questionId),
        paperWrongs: progress.paperWrongs,
        draft: null,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    ),
    identity
  );
}
