import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { attempts } from "@/lib/db/schema";
import { loadPaperById } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  const paper = loadPaperById(paperId);
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const db = await ensureDbReady();
  const recentAttempts = await db
    .select()
    .from(attempts)
    .where(eq(attempts.paperId, paperId))
    .orderBy(desc(attempts.submittedAt))
    .limit(5);

  return NextResponse.json({ paper, recentAttempts });
}
