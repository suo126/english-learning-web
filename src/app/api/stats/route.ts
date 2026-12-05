import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { applyGuestCookie, resolveGuestSession } from "@/lib/auth/guest";
import { ensureDbReady } from "@/lib/db";
import { attempts, vocabEntries, wrongQuestions } from "@/lib/db/schema";
import { getDefaultPaperId } from "@/lib/papers/manifest";
import { computeStudyStats } from "@/lib/scoring/stats";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await resolveGuestSession(req);
  const db = await ensureDbReady();
  const [userAttempts, userWrongs, userVocab] = await Promise.all([
    db
      .select()
      .from(attempts)
      .where(eq(attempts.userId, session.userId))
      .orderBy(desc(attempts.submittedAt)),
    db
      .select()
      .from(wrongQuestions)
      .where(eq(wrongQuestions.userId, session.userId)),
    db
      .select()
      .from(vocabEntries)
      .where(eq(vocabEntries.userId, session.userId)),
  ]);

  const defaultPaperId = getDefaultPaperId();
  const stats = computeStudyStats(
    userAttempts,
    userWrongs,
    userVocab,
    defaultPaperId
  );

  return applyGuestCookie(NextResponse.json({ stats }), session);
}
