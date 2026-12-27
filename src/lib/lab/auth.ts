import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { parseCookieFromHeader } from "@/lib/auth/guest";
import { getAuthSecret } from "@/lib/auth/secret";

export const LAB_COOKIE_NAME = "cet4_lab_session";
export const LAB_SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days
export const LAB_NOINDEX_VALUE = "noindex, nofollow";
export const LAB_API_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": LAB_NOINDEX_VALUE,
};
const LAB_SESSION_TTL_MS = LAB_SESSION_MAX_AGE_SEC * 1000;
const LAB_TOKEN_VERSION = "v1";
const LAB_KEY_DOMAIN = "cet4-studio:compound-lab:session-key:v1";
const HEX_64_RE = /^[a-f0-9]{64}$/i;
const HEX_16_RE = /^[a-f0-9]{16,32}$/i;

export interface VerifiedLabSession {
  issuedAtMs: number;
  expiresAtMs: number;
}

/**
 * Returns the trimmed COMPOUND_LAB_CODE secret from process.env, or null when
 * unset / blank. Never falls back to a default value (fail-closed).
 */
export function getConfiguredLabCode(): string | null {
  const raw = process.env.COMPOUND_LAB_CODE;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isLabEnabled(): boolean {
  return getConfiguredLabCode() !== null;
}

function sha256Buffer(input: string): Buffer {
  return crypto.createHash("sha256").update(input, "utf8").digest();
}

/**
 * Constant-time verification of a candidate code against COMPOUND_LAB_CODE.
 * Both values are hashed with SHA-256 into fixed 32-byte buffers before
 * `crypto.timingSafeEqual` so code length is never leaked by timing.
 * Returns false immediately if COMPOUND_LAB_CODE is unconfigured or candidate is blank.
 */
export function verifyLabCode(candidate: string | null | undefined): boolean {
  const configured = getConfiguredLabCode();
  if (!configured) return false;
  if (typeof candidate !== "string") return false;
  const trimmed = candidate.trim();
  if (trimmed.length === 0) return false;

  const expectedDigest = sha256Buffer(configured);
  const candidateDigest = sha256Buffer(trimmed);
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

/**
 * Derives an isolated signing key from AUTH_SECRET using HMAC domain separation
 * and binds it to the active COMPOUND_LAB_CODE so rotating or clearing the lab
 * code immediately invalidates existing lab session cookies.
 */
function deriveLabSigningKey(configuredCode: string): Buffer {
  const domainKey = crypto
    .createHmac("sha256", getAuthSecret())
    .update(LAB_KEY_DOMAIN, "utf8")
    .digest();
  return crypto
    .createHmac("sha256", domainKey)
    .update(configuredCode, "utf8")
    .digest();
}

function signLabPayload(payload: string, configuredCode: string): Buffer {
  return crypto
    .createHmac("sha256", deriveLabSigningKey(configuredCode))
    .update(payload, "utf8")
    .digest();
}

/**
 * Creates a signed lab session cookie value:
 * `v1.<issuedAtMs>.<expiresAtMs>.<nonceHex>.<sigHex>`
 */
export function createLabSessionCookieValue(nowMs: number = Date.now()): string {
  const configured = getConfiguredLabCode();
  if (!configured) {
    throw new Error("COMPOUND_LAB_CODE is not configured");
  }
  const issuedAtMs = Math.floor(nowMs);
  const expiresAtMs = issuedAtMs + LAB_SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = `${LAB_TOKEN_VERSION}.${issuedAtMs}.${expiresAtMs}.${nonce}`;
  const sigHex = signLabPayload(payload, configured).toString("hex");
  return `${payload}.${sigHex}`;
}

/**
 * Verifies the signature, version, and expiration of a `cet4_lab_session` cookie
 * using constant-time digest comparison. Always fails closed if COMPOUND_LAB_CODE
 * is unset.
 */
export function verifyLabSessionCookieValue(
  rawValue: string | null | undefined,
  nowMs: number = Date.now()
): VerifiedLabSession | null {
  const configured = getConfiguredLabCode();
  if (!configured || !rawValue) return null;

  const parts = rawValue.split(".");
  if (parts.length !== 5) return null;

  const [version, issuedStr, expiresStr, nonce, sigHex] = parts;
  if (
    version !== LAB_TOKEN_VERSION ||
    !/^\d+$/.test(issuedStr) ||
    !/^\d+$/.test(expiresStr) ||
    !HEX_16_RE.test(nonce) ||
    !HEX_64_RE.test(sigHex)
  ) {
    return null;
  }

  const issuedAtMs = Number(issuedStr);
  const expiresAtMs = Number(expiresStr);
  if (
    !Number.isSafeInteger(issuedAtMs) ||
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs <= issuedAtMs ||
    expiresAtMs <= nowMs
  ) {
    return null;
  }

  const payload = `${version}.${issuedAtMs}.${expiresAtMs}.${nonce}`;
  const expectedBuf = signLabPayload(payload, configured);
  const providedBuf = Buffer.from(sigHex.toLowerCase(), "hex");
  if (providedBuf.length !== expectedBuf.length) return null;

  return crypto.timingSafeEqual(providedBuf, expectedBuf)
    ? { issuedAtMs, expiresAtMs }
    : null;
}

export async function readLabCookie(req?: Request): Promise<string | null> {
  if (req) {
    return parseCookieFromHeader(req.headers.get("cookie"), LAB_COOKIE_NAME);
  }
  try {
    const store = await cookies();
    return store.get(LAB_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export async function verifyLabRequest(
  req?: Request
): Promise<VerifiedLabSession | null> {
  if (!isLabEnabled()) return null;
  const raw = await readLabCookie(req);
  return verifyLabSessionCookieValue(raw);
}

export function applyLabSessionCookie<T extends NextResponse>(
  res: T,
  cookieValue: string
): T {
  res.cookies.set(LAB_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: LAB_SESSION_MAX_AGE_SEC,
  });
  return res;
}

export function clearLabSessionCookie<T extends NextResponse>(res: T): T {
  res.cookies.set(LAB_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}

export type LabGuardResult =
  | { ok: true; session: VerifiedLabSession }
  | { ok: false; response: NextResponse };

/**
 * Strict fail-closed guard for all `/api/lab/*` data endpoints.
 * Unauthenticated or disabled requests always return 401 with `no-store`.
 */
export async function requireLabSession(req: Request): Promise<LabGuardResult> {
  const session = await verifyLabRequest(req);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: {
            code: "LAB_UNAUTHENTICATED",
            message: isLabEnabled()
              ? "请先通过实验区认证码解锁"
              : "实验区尚未启用，请联系站长完成服务端配置",
          },
        },
        {
          status: 401,
          headers: LAB_API_HEADERS,
        }
      ),
    };
  }
  return { ok: true, session };
}

// ---------------------------------------------------------------------------
// Gentle in-memory per-IP failed-attempt rate limit & progressive backoff
// (Workers-compatible; no KV/external dependency required)
// ---------------------------------------------------------------------------

interface AuthFailureBucket {
  failures: number;
  windowStartMs: number;
  blockedUntilMs: number;
}

const FAILURE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FREE_FAILURES = 5;
const BACKOFF_STEPS_SEC = [30, 60, 180, 300];
export const LAB_MAX_TRACKED_IPS = 1000;

const authFailureBuckets = new Map<string, AuthFailureBucket>();

function pruneStaleBuckets(nowMs: number): void {
  if (authFailureBuckets.size < LAB_MAX_TRACKED_IPS) return;
  for (const [key, bucket] of authFailureBuckets.entries()) {
    if (
      nowMs - bucket.windowStartMs > FAILURE_WINDOW_MS &&
      nowMs >= bucket.blockedUntilMs
    ) {
      authFailureBuckets.delete(key);
    }
  }
  // Enforce a hard upper bound via FIFO eviction (Map preserves insertion order)
  // so an active spoofed-IP burst cannot cause unbounded memory growth.
  while (authFailureBuckets.size >= LAB_MAX_TRACKED_IPS) {
    const oldestKey = authFailureBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    authFailureBuckets.delete(oldestKey);
  }
}

export type LabRateLimitCheck =
  | { allowed: true; remainingAttempts: number }
  | { allowed: false; retryAfterSec: number };

export function checkLabAuthAttemptAllowed(
  ip: string,
  nowMs: number = Date.now()
): LabRateLimitCheck {
  const bucket = authFailureBuckets.get(ip);
  if (!bucket) {
    return { allowed: true, remainingAttempts: MAX_FREE_FAILURES };
  }

  if (nowMs < bucket.blockedUntilMs) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((bucket.blockedUntilMs - nowMs) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  if (nowMs - bucket.windowStartMs > FAILURE_WINDOW_MS) {
    authFailureBuckets.delete(ip);
    return { allowed: true, remainingAttempts: MAX_FREE_FAILURES };
  }

  return {
    allowed: true,
    remainingAttempts: Math.max(0, MAX_FREE_FAILURES - bucket.failures),
  };
}

export function recordLabAuthFailure(
  ip: string,
  nowMs: number = Date.now()
): { failures: number; remainingAttempts: number; retryAfterSec: number } {
  const existing = authFailureBuckets.get(ip);
  if (!existing) {
    pruneStaleBuckets(nowMs);
  }

  const bucket: AuthFailureBucket =
    !existing || nowMs - existing.windowStartMs > FAILURE_WINDOW_MS
      ? { failures: 0, windowStartMs: nowMs, blockedUntilMs: 0 }
      : existing;

  bucket.failures += 1;

  let retryAfterSec = 0;
  if (bucket.failures >= MAX_FREE_FAILURES) {
    const stepIdx = Math.min(
      BACKOFF_STEPS_SEC.length - 1,
      bucket.failures - MAX_FREE_FAILURES
    );
    retryAfterSec = BACKOFF_STEPS_SEC[stepIdx];
    bucket.blockedUntilMs = nowMs + retryAfterSec * 1000;
  }

  // Refresh insertion order on update so actively offending IPs are not evicted first
  authFailureBuckets.delete(ip);
  authFailureBuckets.set(ip, bucket);
  return {
    failures: bucket.failures,
    remainingAttempts: Math.max(0, MAX_FREE_FAILURES - bucket.failures),
    retryAfterSec,
  };
}

export function clearLabAuthFailures(ip: string): void {
  authFailureBuckets.delete(ip);
}

export function resetLabAuthLimiterForTests(): void {
  authFailureBuckets.clear();
}

export function getLabAuthLimiterSizeForTests(): number {
  return authFailureBuckets.size;
}
