import { NextResponse } from "next/server";
import { verifySameOrigin } from "@/lib/http/origin";
import { clearLabSessionCookie, LAB_API_HEADERS } from "@/lib/lab/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const originErr = verifySameOrigin(req);
  if (originErr) return originErr;

  const res = NextResponse.json(
    { ok: true, authenticated: false },
    {
      status: 200,
      headers: LAB_API_HEADERS,
    }
  );
  return clearLabSessionCookie(res);
}
