import { NextResponse } from "next/server";
import { matchEdgeCache, putEdgeCache } from "@/lib/http/edge-cache";
import {
  buildPaperCacheHeaders,
  buildUnversionedPaperCacheUrl,
  buildVersionedPaperCacheUrl,
  isCurrentPaperVersion,
  matchesIfNoneMatch,
  paperEtag,
} from "@/lib/http/paper-cache";
import { resolvePaperAudio } from "@/lib/papers/audio";
import { getCachedPaperContentHash, loadPaperById } from "@/lib/papers/loader";
import { getManifestEntryById } from "@/lib/papers/manifest";
import { readTranslationForPaperFromStore } from "@/lib/papers/translation-store";
import { mergeTranslationIntoPaper } from "@/lib/papers/translation-merge";
import { computePaperVersion } from "@/lib/papers/version";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  const manifestEntry = getManifestEntryById(paperId);
  if (manifestEntry && (!manifestEntry.published || manifestEntry.hidden)) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const reqUrl = new URL(req.url);
  const requestedVersion = reqUrl.searchParams.get("v");
  const manifestVersion = manifestEntry?.version ?? null;
  const isImmutable = Boolean(
    manifestVersion && isCurrentPaperVersion(requestedVersion, manifestVersion)
  );
  const ifNoneMatch = req.headers.get("if-none-match");

  if (manifestVersion) {
    const etag = paperEtag(manifestVersion);
    const cacheHeaders = buildPaperCacheHeaders(manifestVersion, {
      immutable: isImmutable,
    });

    // Short-circuit 304 before any R2/storage read when client ETag matches.
    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      return new NextResponse(null, { status: 304, headers: cacheHeaders });
    }

    const cacheUrl = isImmutable
      ? buildVersionedPaperCacheUrl(reqUrl.origin, paperId, manifestVersion)
      : buildUnversionedPaperCacheUrl(reqUrl.origin, paperId);

    const cached = await matchEdgeCache(cacheUrl);
    if (cached) {
      if (isImmutable || cached.headers.get("etag") === etag) {
        return cached;
      }
    }
  }

  const loaded = await loadPaperById(paperId);
  if (!loaded) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  // Offline reading translations live in content/translations/<paperId>.json (mirrored to
  // R2). They are pinned to the paper's contentHash, so a stale sidecar is ignored and the
  // UI keeps its honest "本卷暂未提供内置译文" state instead of showing mismatched zh.
  let paper = loaded;
  let translationStatus: "ok" | "missing" | "stale" | "invalid" = "missing";
  const contentHash = getCachedPaperContentHash(paperId, loaded);
  try {
    const translation = await readTranslationForPaperFromStore(
      paperId,
      contentHash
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

  const effectiveVersion =
    manifestVersion ?? computePaperVersion({ contentHash, translationRaw: "" });
  const effectiveEtag = paperEtag(effectiveVersion);
  const responseHeaders = buildPaperCacheHeaders(effectiveVersion, {
    immutable: isImmutable,
  });

  if (!manifestVersion && matchesIfNoneMatch(ifNoneMatch, effectiveEtag)) {
    return new NextResponse(null, { status: 304, headers: responseHeaders });
  }

  // Stateless public paper payload: personal progress & guest cookie minting are
  // handled exclusively by /api/me/paper to avoid duplicate DB queries and
  // competing Set-Cookie races on first visit.
  const response = NextResponse.json(
    {
      paper,
      translations: { status: translationStatus },
      audio: {
        status: resolvedAudio.status,
        audioUrl: resolvedAudio.audioUrl,
        durationSec: resolvedAudio.durationSec,
      },
    },
    { status: 200, headers: responseHeaders }
  );

  if (manifestVersion) {
    const cacheUrl = isImmutable
      ? buildVersionedPaperCacheUrl(reqUrl.origin, paperId, manifestVersion)
      : buildUnversionedPaperCacheUrl(reqUrl.origin, paperId);
    await putEdgeCache(cacheUrl, response);
  }

  return response;
}
