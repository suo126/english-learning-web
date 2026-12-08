import { NextResponse } from "next/server";
import { getManifestEntryById } from "@/lib/papers/manifest";
import { readTranslationForPaperFromStore } from "@/lib/papers/translation-store";

export const dynamic = "force-dynamic";

const SAFE_ID_RE = /^[a-z0-9-]+$/;

export async function GET(
  req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  if (!SAFE_ID_RE.test(paperId)) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Invalid paperId" } },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const entry = getManifestEntryById(paperId);
  if (!entry || !entry.published) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Paper not found" } },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await readTranslationForPaperFromStore(
    paperId,
    entry.contentHash
  );

  if (result.status === "ok") {
    const url = new URL(req.url);
    const version = url.searchParams.get("v");
    const cacheControl =
      version && version === entry.contentHash
        ? "public, max-age=31536000, immutable"
        : "public, max-age=300";

    return NextResponse.json(
      {
        status: "ok",
        paperId,
        contentHash: entry.contentHash,
        reading: result.translation.reading,
        listening: result.translation.listening ?? null,
      },
      { status: 200, headers: { "Cache-Control": cacheControl } }
    );
  }

  if (result.status === "missing") {
    return NextResponse.json(
      {
        status: "missing",
        paperId,
        contentHash: entry.contentHash,
        reading: null,
        listening: null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Both "stale" and "invalid" surface as status: "stale" with no-store.
  return NextResponse.json(
    {
      status: "stale",
      paperId,
      contentHash: entry.contentHash,
      reading: null,
      listening: null,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
