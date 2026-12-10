import { NextResponse } from "next/server";
import {
  getAudioBaseUrl,
  isAudioEnabled,
  readAudioManifest,
} from "@/lib/papers/audio";
import { listPaperSummaries } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

/**
 * Lightweight operational health check (Issue #8).
 *
 * Reports what the running deployment actually serves, so a paper that fails
 * schema validation at build time (build-content throws) or a missing R2 audio
 * manifest shows up here instead of only in server stderr.
 */
export async function GET() {
  try {
    const papers = listPaperSummaries();
    const manifest = readAudioManifest();
    const listening = papers.filter((p) => p.counts.listeningUnits > 0);
    const withPlayableAudio = listening.filter((p) => p.audioStatus !== "missing");

    return NextResponse.json({
      ok: true,
      papers: {
        total: papers.length,
        listening: listening.length,
        withPlayableAudio: withPlayableAudio.length,
        missingAudio: listening
          .filter((p) => p.audioStatus === "missing")
          .map((p) => p.id),
      },
      audio: {
        enabled: isAudioEnabled(),
        baseUrl: getAudioBaseUrl() || null,
        manifestEntries: Object.keys(manifest.papers).length,
      },
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "health check failed",
      },
      { status: 500 }
    );
  }
}
