import { NextResponse } from "next/server";
import { applySessionCookies, resolveIdentity } from "@/lib/auth/session";
import { getUserPaperProgress } from "@/lib/me/queries";
import { resolvePaperAudio } from "@/lib/papers/audio";
import { loadPaperById } from "@/lib/papers/loader";
import { computePaperContentHash } from "@/lib/papers/hash";
import { readTranslationForPaperFromStore } from "@/lib/papers/translation-store";
import { mergeTranslationIntoPaper } from "@/lib/papers/translation-merge";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  const loaded = await loadPaperById(paperId);
  if (!loaded) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  // Offline reading translations live in content/translations/<paperId>.json (mirrored to
  // R2). They are pinned to the paper's contentHash, so a stale sidecar is ignored and the
  // UI keeps its honest "本卷暂未提供内置译文" state instead of showing mismatched zh.
  let paper = loaded;
  let translationStatus:
    | "ok"
    | "missing"
    | "stale"
    | "invalid" = "missing";
  try {
    const translation = await readTranslationForPaperFromStore(
      paperId,
      computePaperContentHash(loaded)
    );
    translationStatus = translation.status;
    if (translation.status === "ok") {
      paper = mergeTranslationIntoPaper(loaded, translation.translation);
    }
  } catch (err) {
    console.warn(`[papers] translation merge failed for "${paperId}":`, err);
    translationStatus = "invalid";
  }

  const identity = await resolveIdentity(req);
  const { recentAttempts, unresolvedWrongs, paperWrongs } =
    await getUserPaperProgress(identity.userId, paperId);

  const resolvedAudio = resolvePaperAudio(paperId);

  return applySessionCookies(
    NextResponse.json({
      paper,
      translations: { status: translationStatus },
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
