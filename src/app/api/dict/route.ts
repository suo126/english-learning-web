import { NextResponse } from "next/server";
import { lookupWord } from "@/lib/dict/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("word") ?? "";
  if (!raw.trim()) {
    return NextResponse.json({ error: "Missing word query" }, { status: 400 });
  }

  const result = await lookupWord(raw);
  if (!result) {
    return NextResponse.json({ error: "Invalid word" }, { status: 400 });
  }

  return NextResponse.json(result);
}
