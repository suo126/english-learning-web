import { PAPER_VERSION_RE } from "@/lib/papers/version";

export const IMMUTABLE_CACHE_CONTROL =
  "public, max-age=31536000, immutable";
export const SHORT_CACHE_CONTROL =
  "public, s-maxage=60, stale-while-revalidate=600";
export const CATALOG_CACHE_CONTROL =
  "public, s-maxage=60, stale-while-revalidate=300";
export const PRIVATE_NO_STORE_CACHE_CONTROL = "private, no-store";

/**
 * Formats a strong ETag header value for a paper version.
 */
export function paperEtag(version: string): string {
  const cleaned = version.replace(/"/g, "").trim();
  return `"${cleaned}"`;
}

function normalizeWeakEtag(tag: string): string | null {
  const trimmed = tag.trim();
  if (!trimmed) return null;
  const withoutWeak = trimmed.startsWith("W/") ? trimmed.slice(2).trim() : trimmed;
  if (
    withoutWeak.length >= 2 &&
    withoutWeak.startsWith('"') &&
    withoutWeak.endsWith('"')
  ) {
    return withoutWeak;
  }
  return null;
}

/**
 * Evaluates an HTTP If-None-Match header against the current ETag using RFC 9110
 * weak comparison. Supports comma-separated lists, W/"..." weak tags, "*", and
 * empty/whitespace values.
 */
export function matchesIfNoneMatch(
  headerValue: string | null | undefined,
  etag: string
): boolean {
  if (!headerValue || !etag) return false;
  const trimmedHeader = headerValue.trim();
  if (!trimmedHeader) return false;

  const target = normalizeWeakEtag(etag);
  if (!target) return false;

  const candidates = trimmedHeader.split(",");
  for (const rawCandidate of candidates) {
    const candidate = rawCandidate.trim();
    if (!candidate) continue;
    if (candidate === "*") return true;
    const normalized = normalizeWeakEtag(candidate);
    if (normalized !== null && normalized === target) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true only when the requested query version is a valid 12-hex version
 * string that matches the paper's current build-time version exactly.
 */
export function isCurrentPaperVersion(
  requested: string | null | undefined,
  current: string | null | undefined
): boolean {
  if (!requested || !current) return false;
  if (!PAPER_VERSION_RE.test(requested)) return false;
  return requested === current;
}

/**
 * Builds the canonical absolute cache-key URL for a versioned paper response.
 */
export function buildVersionedPaperCacheUrl(
  origin: string,
  paperId: string,
  version: string
): string {
  const url = new URL(`/api/papers/${encodeURIComponent(paperId)}`, origin);
  url.searchParams.set("v", version);
  return url.toString();
}

/**
 * Builds the canonical absolute cache-key URL for a bare (unversioned) paper response.
 */
export function buildUnversionedPaperCacheUrl(
  origin: string,
  paperId: string
): string {
  const url = new URL(`/api/papers/${encodeURIComponent(paperId)}`, origin);
  return url.toString();
}

export function buildPaperCacheHeaders(
  version: string,
  options: { immutable: boolean }
): Record<string, string> {
  return {
    "Cache-Control": options.immutable
      ? IMMUTABLE_CACHE_CONTROL
      : SHORT_CACHE_CONTROL,
    ETag: paperEtag(version),
  };
}
