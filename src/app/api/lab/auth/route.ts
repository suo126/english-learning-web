import { NextResponse } from "next/server";
import { z } from "zod";
import { verifySameOrigin } from "@/lib/http/origin";
import { extractClientIp } from "@/lib/http/rate-limit";
import {
  applyLabSessionCookie,
  checkLabAuthAttemptAllowed,
  clearLabAuthFailures,
  createLabSessionCookieValue,
  isLabEnabled,
  LAB_SESSION_MAX_AGE_SEC,
  recordLabAuthFailure,
  verifyLabCode,
} from "@/lib/lab/auth";

export const dynamic = "force-dynamic";

const LabAuthBodySchema = z.object({
  code: z.string().min(1).max(256),
});

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  if (!isLabEnabled()) {
    return NextResponse.json(
      {
        error: {
          code: "LAB_DISABLED",
          message: "实验区尚未启用（待配置环境变量 COMPOUND_LAB_CODE）",
        },
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const ip = extractClientIp(req);
  const limit = checkLabAuthAttemptAllowed(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `尝试次数过多，请 ${limit.retryAfterSec} 秒后再试`,
          retryAfterSec: limit.retryAfterSec,
        },
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(limit.retryAfterSec),
        },
      }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = LabAuthBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_INPUT",
          message: "请输入实验区认证码",
        },
      },
      {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const ok = verifyLabCode(parsed.data.code);
  if (!ok) {
    const failure = recordLabAuthFailure(ip);
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    if (failure.retryAfterSec > 0) {
      headers["Retry-After"] = String(failure.retryAfterSec);
    }
    return NextResponse.json(
      {
        error: {
          code: "INVALID_CODE",
          message:
            failure.retryAfterSec > 0
              ? `认证码不正确，请 ${failure.retryAfterSec} 秒后再试`
              : "认证码不正确，请核对后重试",
          remainingAttempts: failure.remainingAttempts,
        },
      },
      {
        status: 401,
        headers,
      }
    );
  }

  clearLabAuthFailures(ip);
  const nowMs = Date.now();
  const cookieValue = createLabSessionCookieValue(nowMs);
  const expiresAt = new Date(nowMs + LAB_SESSION_MAX_AGE_SEC * 1000).toISOString();

  const res = NextResponse.json(
    {
      ok: true,
      authenticated: true,
      expiresAt,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
  return applyLabSessionCookie(res, cookieValue);
}
