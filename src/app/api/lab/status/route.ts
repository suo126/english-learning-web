import { NextResponse } from "next/server";
import {
  isLabEnabled,
  LAB_API_HEADERS,
  verifyLabRequest,
} from "@/lib/lab/auth";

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
        headers: LAB_API_HEADERS,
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
      headers: LAB_API_HEADERS,
    }
  );
}
