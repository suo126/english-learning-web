import { NextResponse } from "next/server";
import { requireLabSession } from "@/lib/lab/auth";
import { getLabReadingLongSentences } from "@/lib/lab/content";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await requireLabSession(req);
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId");
  const dateKey = url.searchParams.get("date") ?? undefined;
  const seedRaw = url.searchParams.get("seed");
  const seed = seedRaw ? Number.parseInt(seedRaw, 10) : 0;

  try {
    const data = await getLabReadingLongSentences({
      paperId,
      dateKey,
      seed: Number.isFinite(seed) ? seed : 0,
      count: 5,
    });
    return NextResponse.json(data, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[lab/reading-sentences] failed:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "加载阅读长难句失败，请稍后重试" } },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
