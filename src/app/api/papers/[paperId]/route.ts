import { NextResponse } from "next/server";
import { applySessionCookies, resolveIdentity } from "@/lib/auth/session";
import { getUserPaperProgress } from "@/lib/me/queries";
import { resolvePaperAudio } from "@/lib/papers/audio";
import { loadPaperById } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  const paper = await loadPaperById(paperId);
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const identity = await resolveIdentity(req);
  const { recentAttempts, unresolvedWrongs, paperWrongs } =
    await getUserPaperProgress(identity.userId, paperId);

  const resolvedAudio = resolvePaperAudio(paperId);

  return applySessionCookies(
    NextResponse.json({
      paper,
      audio: {
        status: resolvedAudio.status,
        audioUrl: resolvedAudio.audioUrl,
        durationSec: resolvedAudio.durationSec,
      },
      recentAttempts,
      unresolvedWrongs,
      paperWrongs,
    }),
    identity
  );
}
