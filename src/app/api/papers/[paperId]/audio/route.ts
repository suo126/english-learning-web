import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { isAudioEnabled } from "@/lib/papers/audio";
import { resolvePaperAudioPath } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  if (!isAudioEnabled()) {
    return NextResponse.json(
      { error: "Audio service is disabled" },
      { status: 503 }
    );
  }

  const { paperId } = await context.params;
  const url = new URL(req.url);
  const fileParam = url.searchParams.get("file");

  const resolved = await resolvePaperAudioPath(paperId, fileParam);
  if (!resolved) {
    return NextResponse.json({ error: "Audio file not found" }, { status: 404 });
  }

  const stat = fs.statSync(resolved.filePath);
  const fileSize = stat.size;
  const range = req.headers.get("range");

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${fileSize}` },
      });
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2]
      ? Math.min(Number.parseInt(match[2], 10), fileSize - 1)
      : fileSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${fileSize}` },
      });
    }

    const chunkSize = end - start + 1;
    const nodeStream = fs.createReadStream(resolved.filePath, { start, end });
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    return new NextResponse(webStream, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(chunkSize),
        "Content-Type": resolved.contentType,
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  const nodeStream = fs.createReadStream(resolved.filePath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Length": String(fileSize),
      "Accept-Ranges": "bytes",
      "Content-Type": resolved.contentType,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
