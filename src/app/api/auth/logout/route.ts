import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  createSignedGuestCookieValue,
  ensureGuestUserRow,
} from "@/lib/auth/guest";
import {
  applySessionCookies,
  clearGuestCookie,
  clearSessionCookie,
} from "@/lib/auth/session";
import { apiErrorResponse, verifySameOrigin } from "@/lib/http/origin";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  try {
    const freshGuestId = crypto.randomUUID();
    const freshGuestCookie = createSignedGuestCookieValue(freshGuestId);
    await ensureGuestUserRow(freshGuestId, freshGuestCookie);

    const res = NextResponse.json(
      { ok: true },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    clearSessionCookie(res);
    clearGuestCookie(res);
    return applySessionCookies(res, {
      guestCookieToSet: freshGuestCookie,
      sessionCookieToSet: null,
    });
  } catch (err) {
    console.error("[auth/logout] failed:", err);
    return apiErrorResponse(500, "INTERNAL", "退出登录失败");
  }
}
