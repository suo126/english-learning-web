import crypto from "node:crypto";

export const PAPER_VERSION_LENGTH = 12;
export const PAPER_VERSION_RE = /^[0-9a-f]{12}$/;

/**
 * Normalizes a hex digest into a 12-character lowercase version string.
 */
export function toShortVersion(hash: string): string {
  return hash.trim().toLowerCase().slice(0, PAPER_VERSION_LENGTH);
}

/**
 * Computes a deterministic, build-stable 12-char lowercase hex version for a paper
 * from its pedagogical contentHash and the raw translation sidecar text (if present).
 * Any change to either paper.json content or content/translations/<paperId>.json
 * automatically produces a new version key with zero manual cache invalidation.
 */
export function computePaperVersion(input: {
  contentHash: string;
  translationRaw?: string | null;
}): string {
  const payload = `${input.contentHash}|${input.translationRaw ?? ""}`;
  const digest = crypto.createHash("sha256").update(payload).digest("hex");
  return toShortVersion(digest);
}
