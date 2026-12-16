export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
  cleanupIntervalMs?: number;
}

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number };

function normalizeIp(value: string): string {
  let ip = value.trim();
  if (ip.startsWith("[")) {
    const end = ip.indexOf("]");
    if (end > 0) ip = ip.slice(1, end);
  } else {
    const colonCount = (ip.match(/:/g) ?? []).length;
    if (colonCount === 1) {
      ip = ip.slice(0, ip.indexOf(":"));
    }
  }
  return ip;
}

/**
 * Extracts the client IP, prioritizing platform-enforced headers:
 * 1. `cf-connecting-ip` (Cloudflare Workers / Cloudflare edge; tamper-proof)
 * 2. `x-real-ip` (reverse proxy)
 * 3. last hop of `x-forwarded-for` (nearest trusted proxy)
 */
export function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) {
    const normalized = normalizeIp(cfIp);
    if (normalized) return normalized;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) {
    const normalized = normalizeIp(realIp);
    if (normalized) return normalized;
  }
  const forwarded = req.headers.get("x-forwarded-for");
  if (!forwarded) return "unknown";
  const hops = forwarded
    .split(",")
    .map((hop) => hop.trim())
    .filter((hop) => hop.length > 0);
  const last = hops[hops.length - 1];
  if (!last) return "unknown";
  const normalized = normalizeIp(last);
  return normalized.length > 0 ? normalized : "unknown";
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
