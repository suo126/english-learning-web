import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { applyGuestCookie, resolveGuestSession } from "@/lib/auth/guest";
import { ensureDbReady } from "@/lib/db";
import { attempts, wrongQuestions } from "@/lib/db/schema";
import { resolvePaperAudio } from "@/lib/papers/audio";
import { loadPaperById } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ paperId: string }> }
) {
  const { paperId } = await context.params;
  const paper = loadPaperById(paperId);
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const session = await resolveGuestSession(req);
  const db = await ensureDbReady();
  const [recentAttempts, paperWrongs] = await Promise.all([
    db
      .select()
      .from(attempts)
      .where(
        and(
          eq(attempts.userId, session.userId),
          eq(attempts.paperId, paperId)
        )
      )
      .orderBy(desc(attempts.submittedAt))
      .limit(20),
    db
      .select({
        id: wrongQuestions.id,
        questionId: wrongQuestions.questionId,
        unitId: wrongQuestions.unitId,
        status: wrongQuestions.status,
        errorTags: wrongQuestions.errorTags,
      })
      .from(wrongQuestions)
      .where(
        and(
          eq(wrongQuestions.userId, session.userId),
          eq(wrongQuestions.paperId, paperId)
        )
      ),
  ]);

  const resolvedAudio = resolvePaperAudio(paperId);

  return applyGuestCookie(
    NextResponse.json({
      paper,
      audio: {
        status: resolvedAudio.status,
        audioUrl: resolvedAudio.audioUrl,
        durationSec: resolvedAudio.durationSec,
      },
      recentAttempts,
      unresolvedWrongs: paperWrongs.filter((w) => w.status === "unresolved"),
      paperWrongs,
    }),
    session
  );
}
