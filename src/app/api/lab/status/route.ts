import { NextResponse } from "next/server";
import { isLabEnabled, verifyLabRequest } from "@/lib/lab/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const enabled = isLabEnabled();
  if (!enabled) {
    return NextResponse.json(
      {
        enabled: false,
        authenticated: false,
        expiresAt: null,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const session = await verifyLabRequest(req);
  return NextResponse.json(
    {
      enabled: true,
      authenticated: session !== null,
      expiresAt: session ? new Date(session.expiresAtMs).toISOString() : null,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
