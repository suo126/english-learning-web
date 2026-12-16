import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { mergeGuestIntoAccount } from "@/lib/auth/merge-guest";
import {
  isValidEmail,
  normalizeEmail,
  verifyPassword,
} from "@/lib/auth/password";
import {
  applySessionCookies,
  clearGuestCookie,
  createSessionCookieValue,
  peekIdentity,
} from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { apiErrorResponse, verifySameOrigin } from "@/lib/http/origin";
import { createRateLimiter, extractClientIp } from "@/lib/http/rate-limit";

export const dynamic = "force-dynamic";

const checkLoginRateLimit = createRateLimiter({
  maxRequests: 10,
  windowMs: 60_000,
});

const LoginSchema = z.object({
  email: z.string(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  const limit = checkLoginRateLimit(extractClientIp(req));
  if (!limit.allowed) {
    return apiErrorResponse(
      429,
      "RATE_LIMITED",
      "请求过于频繁，请稍后再试",
      { "Retry-After": String(limit.retryAfterSec) }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return apiErrorResponse(400, "INVALID_INPUT", "请输入邮箱和密码");
  }

  const normalizedEmail = normalizeEmail(parsed.data.email);
  if (!isValidEmail(normalizedEmail)) {
    return apiErrorResponse(400, "INVALID_INPUT", "请输入有效的邮箱地址");
  }

  try {
    const db = await ensureDbReady();
    const rows = await db
      .select({
        id: users.id,
        kind: users.kind,
        email: users.email,
        passwordHash: users.passwordHash,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    const account = rows[0];
    const passwordOk =
      account &&
      account.kind === "account" &&
      (await verifyPassword(parsed.data.password, account.passwordHash));

    if (!passwordOk || !account) {
      return apiErrorResponse(401, "INVALID_CREDENTIALS", "邮箱或密码错误");
    }

    const identity = await peekIdentity(req);
    if (identity && identity.kind === "guest" && identity.userId !== account.id) {
      await mergeGuestIntoAccount(identity.userId, account.id);
    }

    const res = NextResponse.json(
      {
        user: {
          id: account.id,
          email: account.email,
          displayName: account.displayName,
          kind: "account" as const,
        },
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );

    clearGuestCookie(res);
    return applySessionCookies(res, {
      guestCookieToSet: null,
      sessionCookieToSet: createSessionCookieValue(account.id),
    });
  } catch (err) {
    console.error("[auth/login] failed:", err);
    return apiErrorResponse(500, "INTERNAL", "登录失败，请稍后重试");
  }
}
