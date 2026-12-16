import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cet4-auth-merge-"));
  const tmpDbPath = path.join(tmpDir, "test.db");
  process.env.CET4_DB_PATH = tmpDbPath;

  try {
    const { ensureDbReady } = await import("../src/lib/db");
    const { attempts, users, vocabEntries, wrongQuestions } = await import(
      "../src/lib/db/schema"
    );
    const {
      hashPassword,
      isValidEmail,
      isValidPassword,
      normalizeEmail,
      verifyPassword,
    } = await import("../src/lib/auth/password");
    const { mergeGuestIntoAccount } = await import(
      "../src/lib/auth/merge-guest"
    );

    // 1. Password & validation checks
    assert.equal(normalizeEmail("  User@Example.COM "), "user@example.com");
    assert.equal(isValidEmail("user@example.com"), true);
    assert.equal(isValidEmail("bad-email"), false);
    assert.equal(isValidPassword("1234567"), false);
    assert.equal(isValidPassword("        "), false);
    assert.equal(isValidPassword("Pass1234!"), true);

    const hashed = await hashPassword("Pass1234!");
    assert.ok(hashed.startsWith("pbkdf2$100000$"));
    assert.equal(await verifyPassword("Pass1234!", hashed), true);
    assert.equal(await verifyPassword("WrongPass!", hashed), false);

    // Backward-compatibility check for legacy scrypt hashes
    const legacySalt = crypto.randomBytes(16);
    const legacyDerived = crypto.scryptSync("Legacy123!", legacySalt, 32, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const legacyHash = `scrypt$16384$8$1$${legacySalt.toString("base64")}$${legacyDerived.toString("base64")}`;
    assert.equal(await verifyPassword("Legacy123!", legacyHash), true);
    assert.equal(await verifyPassword("WrongPass!", legacyHash), false);

    // 2. Seed guest & account data
    const db = await ensureDbReady();
    const guestId = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    const now = new Date().toISOString();

    await db.insert(users).values([
      {
        id: guestId,
        kind: "guest",
        guestTokenHash: "guest-token-hash-test",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: accountId,
        kind: "account",
        email: "learner@example.com",
        passwordHash: hashed,
        displayName: "Learner",
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const tEarlier = "2026-12-05T08:00:00.000Z";
    const tLater = "2026-12-06T09:00:00.000Z";
    const reviewEarly = "2026-12-06T00:00:00.000Z";
    const reviewLate = "2026-12-10T00:00:00.000Z";

    // Overlapping wrong question: account=resolved (streak 2), guest=unresolved (streak 0, earlier review)
    // Plus a both-resolved overlapping wrong question to verify MIN(streak) & NULL next_review_at
    await db.insert(wrongQuestions).values([
      {
        userId: accountId,
        paperId: "sample-cet4",
        paperTitle: "Sample Paper",
        unitId: "r-sec-c-1",
        unitTitle: "Careful Reading 1",
        partType: "reading",
        questionId: "q-46",
        questionNumber: 46,
        promptSnapshot: "Question 46",
        userAnswer: "A",
        correctAnswer: "B",
        wrongCount: 3,
        correctStreak: 2,
        status: "resolved",
        nextReviewAt: reviewLate,
        lastAnsweredAt: tEarlier,
        note: "account note",
        errorTags: '["detail"]',
        updatedAt: tEarlier,
      },
      {
        userId: guestId,
        paperId: "sample-cet4",
        paperTitle: "Sample Paper",
        unitId: "r-sec-c-1",
        unitTitle: "Careful Reading 1",
        partType: "reading",
        questionId: "q-46",
        questionNumber: 46,
        promptSnapshot: "Question 46",
        userAnswer: "C",
        correctAnswer: "B",
        wrongCount: 2,
        correctStreak: 0,
        status: "unresolved",
        nextReviewAt: reviewEarly,
        lastAnsweredAt: tLater,
        note: "guest note",
        errorTags: "[]",
        updatedAt: tLater,
      },
      {
        userId: accountId,
        paperId: "sample-cet4",
        paperTitle: "Sample Paper",
        unitId: "r-sec-c-1",
        unitTitle: "Careful Reading 1",
        partType: "reading",
        questionId: "q-47",
        questionNumber: 47,
        promptSnapshot: "Question 47",
        userAnswer: "D",
        correctAnswer: "A",
        wrongCount: 1,
        correctStreak: 3,
        status: "resolved",
        nextReviewAt: null,
        lastAnsweredAt: tEarlier,
        note: "",
        errorTags: "[]",
        updatedAt: tEarlier,
      },
      {
        userId: guestId,
        paperId: "sample-cet4",
        paperTitle: "Sample Paper",
        unitId: "r-sec-c-1",
        unitTitle: "Careful Reading 1",
        partType: "reading",
        questionId: "q-47",
        questionNumber: 47,
        promptSnapshot: "Question 47",
        userAnswer: "B",
        correctAnswer: "A",
        wrongCount: 1,
        correctStreak: 1,
        status: "resolved",
        nextReviewAt: null,
        lastAnsweredAt: tLater,
        note: "guest q47 note",
        errorTags: "[]",
        updatedAt: tLater,
      },
    ]);

    // Vocab:
    // 1) "resilient": account mastered=1 (interval 14), guest mastered=0 -> result mastered=0, interval=1, nextReviewAt=tomorrow
    // 2) "mitigate": both mastered=1 (account interval 14, guest interval 21) -> result mastered=1, interval=21, nextReviewAt=null
    await db.insert(vocabEntries).values([
      {
        userId: accountId,
        word: "resilient",
        phonetic: "/rɪˈzɪliənt/",
        meaning: "有弹性的；能复原的",
        contextSentence: "",
        paperId: null,
        unitId: null,
        sentenceId: null,
        note: "acc vocab",
        mastered: 1,
        reviewCount: 4,
        easeFactor: 2.5,
        intervalDays: 14,
        nextReviewAt: null,
        createdAt: tLater,
        updatedAt: tLater,
      },
      {
        userId: guestId,
        word: "resilient",
        phonetic: "",
        meaning: "有韧性的",
        contextSentence: "Resilient communities recover faster.",
        paperId: "sample-cet4",
        unitId: "r-sec-c-1",
        sentenceId: "s-1",
        note: "guest vocab",
        mastered: 0,
        reviewCount: 2,
        easeFactor: 2.7,
        intervalDays: 3,
        nextReviewAt: reviewEarly,
        createdAt: tEarlier,
        updatedAt: tLater,
      },
      {
        userId: accountId,
        word: "mitigate",
        phonetic: "/ˈmɪtɪɡeɪt/",
        meaning: "缓解",
        contextSentence: "",
        paperId: "sample-cet4",
        unitId: "r-sec-c-1",
        sentenceId: "s-2",
        note: "",
        mastered: 1,
        reviewCount: 3,
        easeFactor: 2.4,
        intervalDays: 14,
        nextReviewAt: null,
        createdAt: tEarlier,
        updatedAt: tEarlier,
      },
      {
        userId: guestId,
        word: "mitigate",
        phonetic: "",
        meaning: "减轻",
        contextSentence: "",
        paperId: "sample-cet4",
        unitId: "r-sec-c-1",
        sentenceId: "s-2",
        note: "",
        mastered: 1,
        reviewCount: 5,
        easeFactor: 2.8,
        intervalDays: 21,
        nextReviewAt: null,
        createdAt: tLater,
        updatedAt: tLater,
      },
    ]);

    const guestAttemptId = crypto.randomUUID();
    await db.insert(attempts).values({
      id: guestAttemptId,
      userId: guestId,
      paperId: "sample-cet4",
      scope: "full",
      mode: "practice",
      answersJson: '{"objective":{"q-46":"C"}}',
      eliminatedJson: "{}",
      objectiveCorrect: 0,
      objectiveTotal: 1,
      estimatedScore: 420,
      durationSec: 120,
      submittedAt: tLater,
    });

    // 3. Run first merge
    const beforeMergeMs = Date.now();
    await mergeGuestIntoAccount(guestId, accountId);
    const afterMergeMs = Date.now();

    // Check wrong_questions merge
    const mergedQ46 = (
      await db
        .select()
        .from(wrongQuestions)
        .where(
          and(
            eq(wrongQuestions.userId, accountId),
            eq(wrongQuestions.questionId, "q-46")
          )
        )
    )[0];
    assert.ok(mergedQ46);
    assert.equal(mergedQ46.wrongCount, 5);
    assert.equal(mergedQ46.status, "unresolved");
    assert.equal(mergedQ46.correctStreak, 0);
    assert.equal(mergedQ46.nextReviewAt, reviewEarly);
    assert.equal(mergedQ46.lastAnsweredAt, tLater);
    assert.equal(mergedQ46.userAnswer, "C");
    assert.equal(mergedQ46.note, "account note\nguest note");

    const mergedQ47 = (
      await db
        .select()
        .from(wrongQuestions)
        .where(
          and(
            eq(wrongQuestions.userId, accountId),
            eq(wrongQuestions.questionId, "q-47")
          )
        )
    )[0];
    assert.ok(mergedQ47);
    assert.equal(mergedQ47.wrongCount, 2);
    assert.equal(mergedQ47.status, "resolved");
    assert.equal(mergedQ47.correctStreak, 1);
    assert.equal(mergedQ47.nextReviewAt, null);
    assert.equal(mergedQ47.note, "guest q47 note");

    const leftoverGuestWrongs = await db
      .select()
      .from(wrongQuestions)
      .where(eq(wrongQuestions.userId, guestId));
    assert.equal(leftoverGuestWrongs.length, 0);

    // Check vocab_entries merge
    const mergedResilient = (
      await db
        .select()
        .from(vocabEntries)
        .where(
          and(
            eq(vocabEntries.userId, accountId),
            eq(vocabEntries.word, "resilient")
          )
        )
    )[0];
    assert.ok(mergedResilient);
    assert.equal(mergedResilient.mastered, 0);
    assert.equal(mergedResilient.intervalDays, 1);
    assert.equal(mergedResilient.reviewCount, 6);
    assert.equal(mergedResilient.easeFactor, 2.7);
    assert.equal(mergedResilient.note, "acc vocab\nguest vocab");
    assert.equal(
      mergedResilient.contextSentence,
      "Resilient communities recover faster."
    );
    assert.equal(mergedResilient.paperId, "sample-cet4");
    assert.equal(mergedResilient.unitId, "r-sec-c-1");
    assert.equal(mergedResilient.sentenceId, "s-1");
    assert.equal(mergedResilient.createdAt, tEarlier);
    assert.ok(mergedResilient.nextReviewAt);
    const nextRevMs = Date.parse(mergedResilient.nextReviewAt);
    const oneDayMs = 24 * 60 * 60 * 1000;
    assert.ok(
      nextRevMs >= beforeMergeMs + oneDayMs - 1000 &&
        nextRevMs <= afterMergeMs + oneDayMs + 1000,
      `Expected nextReviewAt ~24h from merge, got ${mergedResilient.nextReviewAt}`
    );

    const mergedMitigate = (
      await db
        .select()
        .from(vocabEntries)
        .where(
          and(
            eq(vocabEntries.userId, accountId),
            eq(vocabEntries.word, "mitigate")
          )
        )
    )[0];
    assert.ok(mergedMitigate);
    assert.equal(mergedMitigate.mastered, 1);
    assert.equal(mergedMitigate.intervalDays, 21);
    assert.equal(mergedMitigate.nextReviewAt, null);
    assert.equal(mergedMitigate.reviewCount, 8);
    assert.equal(mergedMitigate.easeFactor, 2.8);

    const leftoverGuestVocab = await db
      .select()
      .from(vocabEntries)
      .where(eq(vocabEntries.userId, guestId));
    assert.equal(leftoverGuestVocab.length, 0);

    // Check attempts ownership transfer
    const movedAttempts = await db
      .select()
      .from(attempts)
      .where(eq(attempts.userId, accountId));
    assert.equal(movedAttempts.length, 1);
    assert.equal(movedAttempts[0].id, guestAttemptId);

    // Check guest user preserved with merged_into
    const guestRow = (
      await db.select().from(users).where(eq(users.id, guestId))
    )[0];
    assert.ok(guestRow);
    assert.equal(guestRow.mergedInto, accountId);

    // 4. Second merge must be a complete no-op (SQL & guard verification)
    await mergeGuestIntoAccount(guestId, accountId);
    await mergeGuestIntoAccount(accountId, accountId);

    const q46After = (
      await db
        .select()
        .from(wrongQuestions)
        .where(
          and(
            eq(wrongQuestions.userId, accountId),
            eq(wrongQuestions.questionId, "q-46")
          )
        )
    )[0];
    assert.equal(q46After.wrongCount, 5);

    const resilientAfter = (
      await db
        .select()
        .from(vocabEntries)
        .where(
          and(
            eq(vocabEntries.userId, accountId),
            eq(vocabEntries.word, "resilient")
          )
        )
    )[0];
    assert.equal(resilientAfter.reviewCount, 6);

    console.log("[check-auth-merge] All assertions passed.");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[check-auth-merge] Failed:", err);
  process.exit(1);
});
