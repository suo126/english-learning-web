import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { peekIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { attempts, vocabEntries, wrongQuestions } from "@/lib/db/schema";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import { listPaperSummaries } from "@/lib/papers/loader";
import { computeStudyStats } from "@/lib/scoring/stats";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await peekIdentity(req);
  const papers = listPaperSummaries();
  const defaultPaperId = papers[0]?.id ?? "sample-cet4";

  if (!identity) {
    const stats = await computeStudyStats([], [], [], defaultPaperId);
    return NextResponse.json(
      { stats },
      { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
    );
  }

  const db = await ensureDbReady();
  const [userAttempts, userWrongs, userVocab] = await Promise.all([
    db
      .select()
      .from(attempts)
      .where(eq(attempts.userId, identity.userId))
      .orderBy(desc(attempts.submittedAt)),
    db
      .select()
      .from(wrongQuestions)
      .where(eq(wrongQuestions.userId, identity.userId)),
    db
      .select()
      .from(vocabEntries)
      .where(eq(vocabEntries.userId, identity.userId)),
  ]);

  const stats = await computeStudyStats(
    userAttempts,
    userWrongs,
    userVocab,
    defaultPaperId
  );

  return NextResponse.json(
    { stats },
    { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}
