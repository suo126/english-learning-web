import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  CATALOG_CACHE_CONTROL,
  matchesIfNoneMatch,
  paperEtag,
} from "@/lib/http/paper-cache";
import { readPapersManifest } from "@/lib/papers/manifest";
import { toShortVersion } from "@/lib/papers/version";

export const dynamic = "force-dynamic";

/**
 * Pure static public catalog endpoint: serves only build-time manifest metadata
 * with zero user stats, zero cookie reads, and zero Set-Cookie headers so it
 * can be safely cached at the edge.
 */
export async function GET(req: Request) {
  const manifest = readPapersManifest();
  const visible = manifest.papers.filter((p) => p.published && !p.hidden);

  const catalogSignature = visible
    .map((p) => `${p.id}:${p.version}`)
    .join("|");
  const catalogVersion = toShortVersion(
    crypto.createHash("sha256").update(catalogSignature).digest("hex")
  );
  const etag = paperEtag(catalogVersion);
  const headers = {
    "Cache-Control": CATALOG_CACHE_CONTROL,
    ETag: etag,
  };

  if (matchesIfNoneMatch(req.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, { status: 304, headers });
  }

  const papers = visible.map((p) => ({
    id: p.id,
    examType: p.examType,
    title: p.title,
    year: p.year,
    month: p.month,
    setNumber: p.setNumber,
    difficulty: p.difficulty,
    tags: p.tags,
    ...(p.description ? { description: p.description } : {}),
    counts: p.counts,
    completeness: p.completeness,
    missingParts: p.missingParts,
    audio: p.audio,
    audioStatus: p.audioStatus,
    hasAudio: p.hasAudio,
    missingAudioUnits: p.missingAudioUnits ?? 0,
    unitsSummary: p.unitsSummary ?? [],
    contentHash: p.contentHash,
    version: p.version,
    v: p.version,
    hasReviews: p.hasReviews,
  }));

  return NextResponse.json(
    {
      generatedAt: manifest.generatedAt,
      papers,
    },
    { status: 200, headers }
  );
}
