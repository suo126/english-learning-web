import { NextResponse } from "next/server";
import { applySessionCookies, resolveIdentity } from "@/lib/auth/session";
import { getUserOverviewData } from "@/lib/me/queries";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  const overview = await getUserOverviewData(identity.userId);

  return applySessionCookies(
    NextResponse.json(overview, {
      status: 200,
      headers: { "Cache-Control": "private, max-age=60" },
    }),
    identity
  );
}
