import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { users } from "@/lib/db/schema";
import {
  GUEST_COOKIE_MAX_AGE,
  GUEST_COOKIE_NAME,
  GUEST_UUID_RE,
  createSignedGuestCookieValue,
  ensureGuestUserRow,
  parseCookieFromHeader,
  verifySignedGuestCookieValue,
} from "./guest";
import { getAuthSecret } from "./secret";

export const SESSION_COOKIE_NAME = "cet4_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days
const SESSION_TTL_MS = SESSION_MAX_AGE_SEC * 1000;

export interface ResolvedIdentity {
  userId: string;
  kind: "guest" | "account";
  email: string | null;
  displayName: string | null;
  guestCookieToSet: string | null;
  sessionCookieToSet: string | null;
}

export interface VerifiedSessionToken {
  userId: string;
  expiresAtMs: number;
}

function signSessionPayload(payload: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(payload)
    .digest("hex");
}

/**
 * Creates a signed session cookie value: `${userId}.${expiresAtMs}.${hmac}`.
 */
export function createSessionCookieValue(
  userId: string,
  nowMs: number = Date.now()
): string {
  const expiresAtMs = nowMs + SESSION_TTL_MS;
  const payload = `${userId}.${expiresAtMs}`;
  const sig = signSessionPayload(payload);
  return `${payload}.${sig}`;
}

/**
 * Verifies the signature and expiration of a `cet4_session` cookie value.
 */
export function verifySessionCookieValue(
  rawValue: string | undefined | null,
  nowMs: number = Date.now()
): VerifiedSessionToken | null {
  if (!rawValue) return null;
  const parts = rawValue.split(".");
  if (parts.length !== 3) return null;

  const [userId, expiresStr, sig] = parts;
  if (
    !GUEST_UUID_RE.test(userId) ||
    !/^\d+$/.test(expiresStr) ||
    sig.length !== 64
  ) {
    return null;
  }

  const expiresAtMs = Number(expiresStr);
  if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= nowMs) {
    return null;
  }

  const expected = signSessionPayload(`${userId}.${expiresAtMs}`);
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return null;

  return crypto.timingSafeEqual(sigBuf, expBuf)
    ? { userId, expiresAtMs }
    : null;
}

async function readCookieValue(
  req: Request | undefined,
  name: string
): Promise<string | null> {
  if (req) {
    return parseCookieFromHeader(req.headers.get("cookie"), name);
  }
  try {
    const store = await cookies();
    return store.get(name)?.value ?? null;
  } catch {
    return null;
  }
}

async function findUserFollowingMerge(userId: string): Promise<{
  user: {
    id: string;
    kind: "guest" | "account";
    email: string | null;
    displayName: string | null;
    mergedInto: string | null;
  };
  wasMerged: boolean;
} | null> {
  const db = await ensureDbReady();
  let currentId = userId;
  let wasMerged = false;

  for (let depth = 0; depth < 5; depth += 1) {
    const rows = await db
      .select({
        id: users.id,
        kind: users.kind,
        email: users.email,
        displayName: users.displayName,
        mergedInto: users.mergedInto,
      })
      .from(users)
      .where(eq(users.id, currentId))
      .limit(1);

    if (rows.length === 0) return null;
    const row = rows[0];
    if (row.mergedInto && row.mergedInto !== row.id) {
      wasMerged = true;
      currentId = row.mergedInto;
      continue;
    }

    return {
      user: {
        id: row.id,
        kind: row.kind === "account" ? "account" : "guest",
        email: row.email ?? null,
        displayName: row.displayName ?? null,
        mergedInto: row.mergedInto ?? null,
      },
      wasMerged,
    };
  }

  return null;
}

/**
 * Resolves the caller's identity in priority order:
 * 1. Verified account session (`cet4_session`) -> follows `merged_into` and rotates session cookie if merged.
 * 2. Verified guest cookie (`cet4_guest`) -> ensures guest row; if `merged_into` is set, resolves target account and rotates cookie.
 * 3. Mints a fresh guest user and signed guest cookie.
 */
export async function resolveIdentity(req?: Request): Promise<ResolvedIdentity> {
  const rawSession = await readCookieValue(req, SESSION_COOKIE_NAME);
  const verifiedSession = verifySessionCookieValue(rawSession);

  if (verifiedSession) {
    const resolved = await findUserFollowingMerge(verifiedSession.userId);
    if (resolved) {
      return {
        userId: resolved.user.id,
        kind: resolved.user.kind,
        email: resolved.user.email,
        displayName: resolved.user.displayName,
        guestCookieToSet: null,
        sessionCookieToSet: resolved.wasMerged
          ? createSessionCookieValue(resolved.user.id)
          : null,
      };
    }
  }

  const rawGuest = await readCookieValue(req, GUEST_COOKIE_NAME);
  const verifiedGuestId = verifySignedGuestCookieValue(rawGuest);

  if (verifiedGuestId && rawGuest) {
    await ensureGuestUserRow(verifiedGuestId, rawGuest);
    const resolved = await findUserFollowingMerge(verifiedGuestId);
    if (resolved) {
      if (resolved.wasMerged) {
        return {
          userId: resolved.user.id,
          kind: resolved.user.kind,
          email: resolved.user.email,
          displayName: resolved.user.displayName,
          guestCookieToSet:
            resolved.user.kind === "guest"
              ? createSignedGuestCookieValue(resolved.user.id)
              : null,
          sessionCookieToSet:
            resolved.user.kind === "account"
              ? createSessionCookieValue(resolved.user.id)
              : null,
        };
      }

      return {
        userId: resolved.user.id,
        kind: resolved.user.kind,
        email: resolved.user.email,
        displayName: resolved.user.displayName,
        guestCookieToSet: null,
        sessionCookieToSet: null,
      };
    }
  }

  const freshUserId = crypto.randomUUID();
  const freshCookieValue = createSignedGuestCookieValue(freshUserId);
  const resolvedId = await ensureGuestUserRow(freshUserId, freshCookieValue);

  return {
    userId: resolvedId,
    kind: "guest",
    email: null,
    displayName: null,
    guestCookieToSet: freshCookieValue,
    sessionCookieToSet: null,
  };
}

/**
 * Read-only identity resolution for Server Components that cannot set cookies.
 * Returns null if no valid session or guest cookie exists in the request.
 */
export async function peekIdentity(req?: Request): Promise<ResolvedIdentity | null> {
  const rawSession = await readCookieValue(req, SESSION_COOKIE_NAME);
  const verifiedSession = verifySessionCookieValue(rawSession);
  if (verifiedSession) {
    const resolved = await findUserFollowingMerge(verifiedSession.userId);
    if (resolved) {
      return {
        userId: resolved.user.id,
        kind: resolved.user.kind,
        email: resolved.user.email,
        displayName: resolved.user.displayName,
        guestCookieToSet: null,
        sessionCookieToSet: null,
      };
    }
  }

  const rawGuest = await readCookieValue(req, GUEST_COOKIE_NAME);
  const verifiedGuestId = verifySignedGuestCookieValue(rawGuest);
  if (verifiedGuestId) {
    const resolved = await findUserFollowingMerge(verifiedGuestId);
    if (resolved) {
      return {
        userId: resolved.user.id,
        kind: resolved.user.kind,
        email: resolved.user.email,
        displayName: resolved.user.displayName,
        guestCookieToSet: null,
        sessionCookieToSet: null,
      };
    }
  }

  return null;
}

/**
 * Applies any newly minted or rotated guest/session cookies onto a NextResponse.
 */
export function applySessionCookies<T extends NextResponse>(
  res: T,
  identity: Pick<ResolvedIdentity, "guestCookieToSet" | "sessionCookieToSet">
): T {
  const secure = process.env.NODE_ENV === "production";
  if (identity.guestCookieToSet) {
    res.cookies.set(GUEST_COOKIE_NAME, identity.guestCookieToSet, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      maxAge: GUEST_COOKIE_MAX_AGE,
    });
  }
  if (identity.sessionCookieToSet) {
    res.cookies.set(SESSION_COOKIE_NAME, identity.sessionCookieToSet, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      maxAge: SESSION_MAX_AGE_SEC,
    });
  }
  return res;
}

/**
 * Clears the account session cookie (`cet4_session`).
 */
export function clearSessionCookie<T extends NextResponse>(res: T): T {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}

/**
 * Clears the guest session cookie (`cet4_guest`).
 */
export function clearGuestCookie<T extends NextResponse>(res: T): T {
  res.cookies.set(GUEST_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
