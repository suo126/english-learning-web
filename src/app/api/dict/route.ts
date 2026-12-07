import { NextResponse } from "next/server";
import { lookupWord } from "@/lib/dict/service";

export const dynamic = "force-dynamic";

const MAX_QUERY_LENGTH = 64;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("word") ?? "";
  if (!raw.trim()) {
    return NextResponse.json({ error: "Missing word query" }, { status: 400 });
  }
  if (raw.length > MAX_QUERY_LENGTH) {
    return NextResponse.json({ error: "Word query is too long" }, { status: 400 });
  }

  let result: Awaited<ReturnType<typeof lookupWord>>;
  try {
    result = await lookupWord(raw);
  } catch (err) {
    console.error("[dict] lookup failed:", err);
    return NextResponse.json(
      {
        error: {
          code: "DICT_UNAVAILABLE",
          message: "查词服务暂时不可用，请稍后重试。",
        },
      },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!result) {
    return NextResponse.json({ error: "Invalid word" }, { status: 400 });
  }

  if (result.status === "upstream-error") {
    return NextResponse.json(
      {
        ...result,
        error: {
          code: "DICT_UPSTREAM_UNAVAILABLE",
          message: "在线词典与翻译源暂时不可用，请检查网络后重试。",
        },
      },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
