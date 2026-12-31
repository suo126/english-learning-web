/**
 * Pure local reset-marker helpers preventing a prior server `latestAttempt`
 * from resurrecting answers or review snapshots after the user explicitly
 * clicked "重新开考 / 清空作答".
 */

export const RESET_MARKER_PREFIX = "cet4-reset:v1";

export function getResetMarkerKey(
  paperId: string,
  userId?: string | null
): string {
  return `${RESET_MARKER_PREFIX}:${paperId}:${userId || "pending"}`;
}

export function isAttemptBeforeReset(
  resetAtIso: string | null | undefined,
  attemptSubmittedAt: string | null | undefined
): boolean {
  if (!resetAtIso || !attemptSubmittedAt) {
    return false;
  }
  const resetMs = Date.parse(resetAtIso);
  const attemptMs = Date.parse(attemptSubmittedAt);
  if (!Number.isFinite(resetMs) || !Number.isFinite(attemptMs)) {
    return false;
  }
  return attemptMs <= resetMs;
}

export function pickLatestResetMarker(
  ...markers: Array<string | null | undefined>
): string | null {
  let latestIso: string | null = null;
  let latestMs = -Infinity;
  for (const marker of markers) {
    if (!marker) continue;
    const ms = Date.parse(marker);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = marker;
    }
  }
  return latestIso;
}
