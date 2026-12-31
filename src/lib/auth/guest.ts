import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getAuthSecret } from "./secret";

export const GUEST_COOKIE_NAME = "cet4_guest";
export const GUEST_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year
export const GUEST_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function signGuestId(userId: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(userId)
    .digest("hex");
}

function hashGuestToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createSignedGuestCookieValue(userId: string): string {
  return `${userId}.${signGuestId(userId)}`;
}

export function verifySignedGuestCookieValue(
  rawValue: string | undefined | null
): string | null {
  if (!rawValue) return null;
  const dotIdx = rawValue.indexOf(".");
  if (dotIdx <= 0) return null;

  const userId = rawValue.slice(0, dotIdx);
  const sig = rawValue.slice(dotIdx + 1);
  if (!GUEST_UUID_RE.test(userId) || sig.length !== 64) return null;

  const expected = signGuestId(userId);
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return null;

  return crypto.timingSafeEqual(sigBuf, expBuf) ? userId : null;
}

export function parseCookieFromHeader(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return null;
      }
    }
  }
  return null;
}

export interface GuestSessionContext {
  userId: string;
  cookieValueToSet: string | null;
}

export interface EnsuredGuestUserRow {
  id: string;
  kind: "guest" | "account";
  email: string | null;
  displayName: string | null;
  mergedInto: string | null;
}

export async function ensureGuestUserRowDetails(
  userId: string,
  cookieValue: string
): Promise<EnsuredGuestUserRow> {
  const db = await ensureDbReady();
  const existing = await db
    .select({
      id: users.id,
      kind: users.kind,
      email: users.email,
      displayName: users.displayName,
      mergedInto: users.mergedInto,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (existing.length > 0) {
    const row = existing[0];
    return {
      id: row.id,
      kind: row.kind === "account" ? "account" : "guest",
      email: row.email ?? null,
      displayName: row.displayName ?? null,
      mergedInto: row.mergedInto ?? null,
    };
  }

  const now = new Date().toISOString();
  await db
    .insert(users)
    .values({
      id: userId,
      kind: "guest",
      guestTokenHash: hashGuestToken(cookieValue),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  return {
    id: userId,
    kind: "guest",
    email: null,
    displayName: null,
    mergedInto: null,
  };
}

export async function ensureGuestUserRow(
  userId: string,
  cookieValue: string
): Promise<string> {
  const row = await ensureGuestUserRowDetails(userId, cookieValue);
  return row.mergedInto || row.id;
}

/**
 * Resolves the current guest userId from an incoming Request (Route Handlers).
 * Issues a new signed UUID when the cookie is absent or tampered with.
 */
export async function resolveGuestSession(
  req?: Request
): Promise<GuestSessionContext> {
  let rawCookie: string | null = null;
  if (req) {
    rawCookie = parseCookieFromHeader(
      req.headers.get("cookie"),
      GUEST_COOKIE_NAME
    );
  } else {
    try {
      const store = await cookies();
      rawCookie = store.get(GUEST_COOKIE_NAME)?.value ?? null;
    } catch {
      rawCookie = null;
    }
  }

  const verifiedUserId = verifySignedGuestCookieValue(rawCookie);
  if (verifiedUserId && rawCookie) {
    const resolvedId = await ensureGuestUserRow(verifiedUserId, rawCookie);
    return {
      userId: resolvedId,
      cookieValueToSet: null,
    };
  }

  const freshUserId = crypto.randomUUID();
  const freshCookieValue = createSignedGuestCookieValue(freshUserId);
  const resolvedId = await ensureGuestUserRow(freshUserId, freshCookieValue);

  return {
    userId: resolvedId,
    cookieValueToSet: freshCookieValue,
  };
}

/**
 * Attaches the HttpOnly guest session cookie to a NextResponse if newly minted.
 */
export function applyGuestCookie<T extends NextResponse>(
  res: T,
  session: GuestSessionContext
): T {
  if (!session.cookieValueToSet) return res;
  res.cookies.set(GUEST_COOKIE_NAME, session.cookieValueToSet, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GUEST_COOKIE_MAX_AGE,
  });
  return res;
}
