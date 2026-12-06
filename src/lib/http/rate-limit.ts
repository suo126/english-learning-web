export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
  cleanupIntervalMs?: number;
}

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number };

/**
 * Extracts client IP from `x-forwarded-for`, falling back to `"unknown"`.
 */
export function extractClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (!forwarded) return "unknown";
  const first = forwarded.split(",")[0]?.trim();
  return first && first.length > 0 ? first : "unknown";
}

/**
 * Creates an in-memory sliding-window per-IP rate limiter.
 */
export function createRateLimiter(config: RateLimitConfig) {
  const {
    maxRequests,
    windowMs,
    cleanupIntervalMs = windowMs,
  } = config;
  const ipWindowMap = new Map<string, number[]>();
  let lastCleanupMs = 0;

  function cleanupExpiredBuckets(nowMs: number): void {
    if (nowMs - lastCleanupMs < cleanupIntervalMs) return;
    lastCleanupMs = nowMs;
    const cutoff = nowMs - windowMs;
    for (const [ip, timestamps] of ipWindowMap.entries()) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        ipWindowMap.delete(ip);
      } else if (recent.length !== timestamps.length) {
        ipWindowMap.set(ip, recent);
      }
    }
  }

  return function checkRateLimit(ip: string): RateLimitResult {
    const nowMs = Date.now();
    cleanupExpiredBuckets(nowMs);

    const cutoff = nowMs - windowMs;
    const existing = ipWindowMap.get(ip) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      ipWindowMap.set(ip, recent);
      const oldest = recent[0] ?? nowMs;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldest + windowMs - nowMs) / 1000)
      );
      return { allowed: false, retryAfterSec };
    }

    recent.push(nowMs);
    ipWindowMap.set(ip, recent);
    return { allowed: true };
  };
}
