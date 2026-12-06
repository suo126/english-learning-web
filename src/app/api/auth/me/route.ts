import { NextResponse } from "next/server";
import { applySessionCookies, resolveIdentity } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  const user =
    identity.kind === "account"
      ? {
          id: identity.userId,
          kind: identity.kind,
          email: identity.email,
          displayName: identity.displayName,
        }
      : null;

  return applySessionCookies(
    NextResponse.json(
      { user },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    ),
    identity
  );
}
