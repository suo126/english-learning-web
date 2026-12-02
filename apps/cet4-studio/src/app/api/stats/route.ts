import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { attempts, vocabEntries, wrongQuestions } from "@/lib/db/schema";
import { listPaperSummaries } from "@/lib/papers/loader";
import { computeStudyStats } from "@/lib/scoring/stats";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await ensureDbReady();
  const [allAttempts, allWrongs, allVocab] = await Promise.all([
    db.select().from(attempts).orderBy(desc(attempts.submittedAt)),
    db.select().from(wrongQuestions),
    db.select().from(vocabEntries),
  ]);

  const papers = listPaperSummaries();
  const defaultPaperId = papers[0]?.id ?? "sample-cet4";
  const stats = computeStudyStats(allAttempts, allWrongs, allVocab, defaultPaperId);

  return NextResponse.json({ stats });
}
