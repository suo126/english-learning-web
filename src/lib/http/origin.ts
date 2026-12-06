import { NextResponse } from "next/server";

export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "CONFLICT"
  | "INTERNAL";

export function apiErrorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    { error: { code, message } },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...extraHeaders,
      },
    }
  );
}

/**
 * Verifies that the request `Origin` header is present and matches `Host` (or
 * `x-forwarded-host`) to block cross-site state-changing requests.
 */
export function verifySameOrigin(req: Request): NextResponse | null {
  const origin = req.headers.get("origin");
  if (!origin) {
    return apiErrorResponse(403, "FORBIDDEN", "Missing Origin header");
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return apiErrorResponse(403, "FORBIDDEN", "Invalid Origin header");
  }

  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") {
    return apiErrorResponse(403, "FORBIDDEN", "Invalid Origin protocol");
  }

  const forwardedHost = req.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || req.headers.get("host")?.trim();
  if (!host || originUrl.host.toLowerCase() !== host.toLowerCase()) {
    return apiErrorResponse(403, "FORBIDDEN", "Cross-origin request forbidden");
  }

  return null;
}
