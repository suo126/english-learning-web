import { NextResponse } from "next/server";
import { resolvePaperAudio } from "@/lib/papers/audio";
import { getCachedPaperContentHash, loadPaperById } from "@/lib/papers/loader";
import { getManifestEntryById } from "@/lib/papers/manifest";
import { readTranslationForPaperFromStore } from "@/lib/papers/translation-store";
import { mergeTranslationIntoPaper } from "@/lib/papers/translation-merge";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  const manifestEntry = getManifestEntryById(paperId);
  if (manifestEntry && (!manifestEntry.published || manifestEntry.hidden)) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }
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
      getCachedPaperContentHash(paperId, loaded)
    );
    translationStatus = translation.status;
    if (translation.status === "ok") {
      paper = mergeTranslationIntoPaper(loaded, translation.translation);
    }
  } catch (err) {
    console.warn(`[papers] translation merge failed for "${paperId}":`, err);
    translationStatus = "invalid";
  }

  const resolvedAudio = resolvePaperAudio(paperId);

  // Stateless public paper payload: personal progress & guest cookie minting are
  // handled exclusively by /api/me/paper to avoid duplicate DB queries and
  // competing Set-Cookie races on first visit.
  return NextResponse.json({
    paper,
    translations: { status: translationStatus },
    audio: {
      status: resolvedAudio.status,
      audioUrl: resolvedAudio.audioUrl,
      durationSec: resolvedAudio.durationSec,
    },
  });
}
