import { NextResponse } from "next/server";
import { peekIdentity } from "@/lib/auth/session";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // Read-only identity peek: avoid minting a competing guest cookie in parallel
  // with /api/me/paper or /api/me/overview on first visit.
  const identity = await peekIdentity(req);
  const user =
    identity && identity.kind === "account"
      ? {
          id: identity.userId,
          kind: identity.kind,
          email: identity.email,
          displayName: identity.displayName,
        }
      : null;

  return NextResponse.json(
    { user },
    { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}
