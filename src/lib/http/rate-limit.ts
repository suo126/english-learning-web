export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
  cleanupIntervalMs?: number;
  maxTrackedIps?: number;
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
 * 1. `cf-connecting-ip` (Cloudflare Workers / Cloudflare edge; overwritten at edge)
 * 2. `x-real-ip` (fallback only when `cf-connecting-ip` is absent)
 * 3. last hop of `x-forwarded-for` (fallback only when both headers above are absent)
 *
 * Security note: in production on Cloudflare Workers, edge routing strips/overwrites
 * `cf-connecting-ip`. Outside Cloudflare, upstream proxies must strip client-supplied
 * forwarding headers, and sensitive endpoints (such as `/api/lab/auth`) should also be
 * protected by Cloudflare WAF rate-limiting rules because Workers isolates are stateless.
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
    maxTrackedIps = 2000,
  } = config;
  const ipWindowMap = new Map<string, number[]>();
  let lastCleanupMs = 0;

  function cleanupExpiredBuckets(nowMs: number, force = false): void {
    if (!force && nowMs - lastCleanupMs < cleanupIntervalMs) return;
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
    while (ipWindowMap.size >= maxTrackedIps) {
      const oldestKey = ipWindowMap.keys().next().value;
      if (oldestKey === undefined) break;
      ipWindowMap.delete(oldestKey);
    }
  }

  return function checkRateLimit(ip: string): RateLimitResult {
    const nowMs = Date.now();
    cleanupExpiredBuckets(nowMs, ipWindowMap.size >= maxTrackedIps);

    const cutoff = nowMs - windowMs;
    const existing = ipWindowMap.get(ip) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      ipWindowMap.delete(ip);
      ipWindowMap.set(ip, recent);
      const oldest = recent[0] ?? nowMs;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldest + windowMs - nowMs) / 1000)
      );
      return { allowed: false, retryAfterSec };
    }

    recent.push(nowMs);
    ipWindowMap.delete(ip);
    ipWindowMap.set(ip, recent);
    return { allowed: true };
  };
}
