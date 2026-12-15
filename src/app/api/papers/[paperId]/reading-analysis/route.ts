import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/http/origin";
import { loadReadingUnitAnalysis } from "@/lib/papers/reading-analysis-store";

export const dynamic = "force-dynamic";

const SAFE_PAPER_ID_RE = /^[a-z0-9-]+$/;
const SAFE_UNIT_ID_RE = /^[a-zA-Z0-9_-]+$/;

export async function GET(
  req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  if (!SAFE_PAPER_ID_RE.test(paperId)) {
    return apiErrorResponse(400, "INVALID_INPUT", "Invalid paperId");
  }

  const url = new URL(req.url);
  const unitId = url.searchParams.get("unitId")?.trim() ?? "";
  if (!unitId || !SAFE_UNIT_ID_RE.test(unitId)) {
    return apiErrorResponse(400, "INVALID_INPUT", "Missing or invalid unitId");
  }

  const analysis = await loadReadingUnitAnalysis(paperId, unitId);
  return NextResponse.json(
    {
      available: Boolean(analysis),
      analysis,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    }
  );
}
