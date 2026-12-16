import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { mergeGuestIntoAccount } from "@/lib/auth/merge-guest";
import {
  hashPassword,
  isValidEmail,
  isValidPassword,
  normalizeEmail,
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

const checkRegisterRateLimit = createRateLimiter({
  maxRequests: 10,
  windowMs: 60_000,
});

const RegisterSchema = z.object({
  email: z.string(),
  password: z.string(),
  displayName: z.string().trim().max(50).optional(),
});

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  const limit = checkRegisterRateLimit(extractClientIp(req));
  if (!limit.allowed) {
    return apiErrorResponse(
      429,
      "RATE_LIMITED",
      "请求过于频繁，请稍后再试",
      { "Retry-After": String(limit.retryAfterSec) }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    return apiErrorResponse(400, "INVALID_INPUT", "注册参数格式不正确");
  }

  const normalizedEmail = normalizeEmail(parsed.data.email);
  const { password, displayName } = parsed.data;

  if (!isValidEmail(normalizedEmail)) {
    return apiErrorResponse(400, "INVALID_INPUT", "请输入有效的邮箱地址");
  }
  if (!isValidPassword(password)) {
    return apiErrorResponse(
      400,
      "INVALID_INPUT",
      "密码长度需为 8-72 个字符，且不能全为空白"
    );
  }

  try {
    const db = await ensureDbReady();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      return apiErrorResponse(409, "CONFLICT", "该邮箱已被注册");
    }

    const identity = await peekIdentity(req);
    const passwordHash = await hashPassword(password);
    const accountId = crypto.randomUUID();
    const now = new Date().toISOString();
    const finalDisplayName =
      displayName && displayName.length > 0
        ? displayName
        : normalizedEmail.split("@")[0] || "学习者";

    try {
      await db.insert(users).values({
        id: accountId,
        kind: "account",
        email: normalizedEmail,
        passwordHash,
        displayName: finalDisplayName,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("UNIQUE") || msg.includes("users_email_idx")) {
        return apiErrorResponse(409, "CONFLICT", "该邮箱已被注册");
      }
      throw err;
    }

    if (identity && identity.kind === "guest") {
      await mergeGuestIntoAccount(identity.userId, accountId);
    }

    const res = NextResponse.json(
      {
        user: {
          id: accountId,
          email: normalizedEmail,
          displayName: finalDisplayName,
          kind: "account" as const,
        },
      },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      }
    );

    clearGuestCookie(res);
    return applySessionCookies(res, {
      guestCookieToSet: null,
      sessionCookieToSet: createSessionCookieValue(accountId),
    });
  } catch (err) {
    console.error("[auth/register] failed:", err);
    return apiErrorResponse(500, "INTERNAL", "注册失败，请稍后重试");
  }
}
