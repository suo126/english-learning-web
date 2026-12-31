import { NextResponse } from "next/server";
import { peekIdentity } from "@/lib/auth/session";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import {
  getAnonymousOverviewData,
  getUserOverviewData,
} from "@/lib/me/queries";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await peekIdentity(req);
  const overview = identity
    ? await getUserOverviewData(identity.userId)
    : await getAnonymousOverviewData();

  return NextResponse.json(overview, {
    status: 200,
    headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL },
  });
}
