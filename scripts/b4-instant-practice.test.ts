import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "../src/lib/http/paper-cache";
import { loadPaperById } from "../src/lib/papers/loader";
import {
  createEmptyDraftSource,
  hasMeaningfulDraftContent,
  mergeDraftSources,
  mergeLateServerProgress,
} from "../src/lib/practice/late-hydrate";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function extractGetHandlerBody(src: string): string {
  const startIdx = src.indexOf("export async function GET");
  assert.ok(startIdx >= 0, "Expected export async function GET");
  const rest = src.slice(startIdx + "export async function GET".length);
  const nextExportIdx = rest.search(/\nexport\s+(?:async\s+)?function\s+/);
  return nextExportIdx >= 0
    ? src.slice(startIdx, startIdx + "export async function GET".length + nextExportIdx)
    : src.slice(startIdx);
}

function extractCookiePair(res: Response, name: string): string {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] })
    .getSetCookie;
  const allCookies = getSetCookie
    ? getSetCookie.call(res.headers)
    : [res.headers.get("set-cookie") ?? ""];
  for (const header of allCookies) {
    const firstPart = header.split(";")[0]?.trim() ?? "";
    if (firstPart.startsWith(`${name}=`) && firstPart.length > `${name}=`.length) {
      return firstPart;
    }
  }
  return "";
}

async function withIsolatedDb<T>(
  dbFilePath: string,
  fn: () => Promise<T>
): Promise<T> {
  const prevDbPath = process.env.CET4_DB_PATH;
  const g = globalThis as Record<string, unknown>;
  const prevClient = g.__cet4Client;
  const prevDb = g.__cet4Db;
  const prevReady = g.__cet4ReadyPromise;

  try {
    process.env.CET4_DB_PATH = dbFilePath;
    delete g.__cet4Client;
    delete g.__cet4Db;
    delete g.__cet4ReadyPromise;
    return await fn();
  } finally {
    if (prevDbPath === undefined) {
      delete process.env.CET4_DB_PATH;
    } else {
      process.env.CET4_DB_PATH = prevDbPath;
    }
    g.__cet4Client = prevClient;
    g.__cet4Db = prevDb;
    g.__cet4ReadyPromise = prevReady;
  }
}

describe("1. Anonymous read-only GETs: zero DB, zero Set-Cookie, empty shape, private no-store", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cet4-b4-anon-"));

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("all read-only GET routes return empty anonymous payloads without creating DB or minting cookies", async () => {
    const nonexistentDb = path.join(tmpDir, "must-not-exist.db");

    await withIsolatedDb(nonexistentDb, async () => {
      const [
        { GET: getMePaper },
        { GET: getPapers },
        { GET: getAuthMe },
        { GET: getMeOverview },
        { GET: getPaperState },
        { GET: getReviewVocab },
        { GET: getReviewWrong },
        { GET: getAttempts },
        { GET: getStats },
        { GET: getGradeSubjective },
        { GET: getExportMarkdown },
      ] = await Promise.all([
        import("../src/app/api/me/paper/route"),
        import("../src/app/api/papers/route"),
        import("../src/app/api/auth/me/route"),
        import("../src/app/api/me/overview/route"),
        import("../src/app/api/me/paper-state/route"),
        import("../src/app/api/review/vocab/route"),
        import("../src/app/api/review/wrong/route"),
        import("../src/app/api/attempts/route"),
        import("../src/app/api/stats/route"),
        import("../src/app/api/grade/subjective/route"),
        import("../src/app/api/export/markdown/route"),
      ]);

      // /api/me/paper: valid, missing paperId (400), unknown paperId (404)
      const mePaperRes = await getMePaper(
        new Request("https://cet4.local/api/me/paper?paperId=sample-cet4")
      );
      assert.equal(mePaperRes.status, 200);
      assert.equal(mePaperRes.headers.get("set-cookie"), null);
      assert.equal(
        mePaperRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      assert.deepEqual(await mePaperRes.json(), {
        userId: null,
        attempts: [],
        wrongQuestionIds: [],
        paperWrongs: [],
        draft: null,
      });

      const mePaper400 = await getMePaper(
        new Request("https://cet4.local/api/me/paper")
      );
      assert.equal(mePaper400.status, 400);
      assert.equal(mePaper400.headers.get("set-cookie"), null);

      const mePaper404 = await getMePaper(
        new Request("https://cet4.local/api/me/paper?paperId=does-not-exist-404")
      );
      assert.equal(mePaper404.status, 404);
      assert.equal(mePaper404.headers.get("set-cookie"), null);

      // /api/papers
      const papersRes = await getPapers(
        new Request("https://cet4.local/api/papers")
      );
      assert.equal(papersRes.status, 200);
      assert.equal(papersRes.headers.get("set-cookie"), null);
      assert.equal(
        papersRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      const papersJson = (await papersRes.json()) as {
        papers: Array<{ stats: { attemptCount: number; unresolvedWrong: number } }>;
      };
      assert.ok(papersJson.papers.length > 0);
      assert.ok(
        papersJson.papers.every(
          (p) => p.stats.attemptCount === 0 && p.stats.unresolvedWrong === 0
        )
      );

      // /api/auth/me
      const authMeRes = await getAuthMe(
        new Request("https://cet4.local/api/auth/me")
      );
      assert.equal(authMeRes.status, 200);
      assert.equal(authMeRes.headers.get("set-cookie"), null);
      assert.equal(
        authMeRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      assert.deepEqual(await authMeRes.json(), { user: null });

      // /api/me/overview
      const overviewRes = await getMeOverview(
        new Request("https://cet4.local/api/me/overview")
      );
      assert.equal(overviewRes.status, 200);
      assert.equal(overviewRes.headers.get("set-cookie"), null);
      assert.equal(
        overviewRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      const overviewJson = (await overviewRes.json()) as {
        profile: { targetExamDate: string | null; displayName: string | null };
        stats: {
          totalAttempts: number;
          totalUnresolvedWrongs: number;
          totalVocab: number;
          masteredVocab: number;
          practicedPapersCount: number;
        };
        streakDays: number;
        todayActive: boolean;
        recentActivityDates: string[];
        weakestCategory: unknown;
        recommendedPracticeHref: string;
        recommendedPracticeLabel: string;
        continue: unknown;
        dueWrong: number;
        dueVocab: number;
        recent: unknown[];
      };
      assert.deepEqual(overviewJson.profile, {
        targetExamDate: null,
        displayName: null,
      });
      assert.deepEqual(overviewJson.stats, {
        totalAttempts: 0,
        totalUnresolvedWrongs: 0,
        totalVocab: 0,
        masteredVocab: 0,
        practicedPapersCount: 0,
      });
      assert.equal(overviewJson.streakDays, 0);
      assert.equal(overviewJson.todayActive, false);
      assert.deepEqual(overviewJson.recentActivityDates, []);
      assert.equal(overviewJson.weakestCategory, null);
      assert.equal(overviewJson.continue, null);
      assert.equal(overviewJson.dueWrong, 0);
      assert.equal(overviewJson.dueVocab, 0);
      assert.deepEqual(overviewJson.recent, []);
      assert.ok(overviewJson.recommendedPracticeHref.length > 0);
      assert.ok(overviewJson.recommendedPracticeLabel.length > 0);

      // /api/me/paper-state (valid + invalid 400)
      const stateRes = await getPaperState(
        new Request("https://cet4.local/api/me/paper-state?paperId=sample-cet4")
      );
      assert.equal(stateRes.status, 200);
      assert.equal(stateRes.headers.get("set-cookie"), null);
      assert.equal(
        stateRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      assert.deepEqual(await stateRes.json(), {
        highlights: {},
        notes: {},
        updatedAt: null,
      });

      const state400 = await getPaperState(
        new Request("https://cet4.local/api/me/paper-state?paperId=BAD_ID!")
      );
      assert.equal(state400.status, 400);
      assert.equal(state400.headers.get("set-cookie"), null);

      // /api/review/vocab
      const vocabRes = await getReviewVocab(
        new Request("https://cet4.local/api/review/vocab")
      );
      assert.equal(vocabRes.status, 200);
      assert.equal(vocabRes.headers.get("set-cookie"), null);
      assert.equal(
        vocabRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      assert.deepEqual(await vocabRes.json(), { items: [] });

      // /api/review/wrong
      const wrongRes = await getReviewWrong(
        new Request("https://cet4.local/api/review/wrong")
      );
      assert.equal(wrongRes.status, 200);
      assert.equal(wrongRes.headers.get("set-cookie"), null);
      assert.equal(
        wrongRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      assert.deepEqual(await wrongRes.json(), { items: [] });

      // /api/attempts
      const attemptsRes = await getAttempts(
        new Request("https://cet4.local/api/attempts?paperId=sample-cet4")
      );
      assert.equal(attemptsRes.status, 200);
      assert.equal(attemptsRes.headers.get("set-cookie"), null);
      assert.equal(
        attemptsRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      assert.deepEqual(await attemptsRes.json(), { attempts: [] });

      // /api/stats
      const statsRes = await getStats(
        new Request("https://cet4.local/api/stats")
      );
      assert.equal(statsRes.status, 200);
      assert.equal(statsRes.headers.get("set-cookie"), null);
      assert.equal(
        statsRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      const statsJson = (await statsRes.json()) as {
        stats: { totalAttempts: number; totalVocab: number; totalUnresolvedWrongs: number };
      };
      assert.equal(statsJson.stats.totalAttempts, 0);
      assert.equal(statsJson.stats.totalVocab, 0);
      assert.equal(statsJson.stats.totalUnresolvedWrongs, 0);

      // /api/grade/subjective
      const gradeRes = await getGradeSubjective(
        new Request(
          "https://cet4.local/api/grade/subjective?paperId=sample-cet4&kind=writing"
        )
      );
      assert.equal(gradeRes.status, 200);
      assert.equal(gradeRes.headers.get("set-cookie"), null);
      assert.equal(
        gradeRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      const gradeJson = (await gradeRes.json()) as {
        serverAiConfigured: boolean;
        latest: null;
      };
      assert.equal(typeof gradeJson.serverAiConfigured, "boolean");
      assert.equal(gradeJson.latest, null);

      // /api/export/markdown
      const mdRes = await getExportMarkdown(
        new Request("https://cet4.local/api/export/markdown")
      );
      assert.equal(mdRes.status, 200);
      assert.equal(mdRes.headers.get("set-cookie"), null);
      assert.equal(
        mdRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      const mdText = await mdRes.text();
      assert.ok(mdText.includes("暂无错题记录"));
      assert.ok(mdText.includes("暂无生词记录"));

      // Proof: DB file was never created and ensureDbReady was never invoked
      assert.equal(
        fs.existsSync(nonexistentDb),
        false,
        "Anonymous read-only GETs must never initialize or create the SQLite DB file"
      );
      const g = globalThis as Record<string, unknown>;
      assert.equal(g.__cet4Client, undefined);
      assert.equal(g.__cet4ReadyPromise, undefined);
    });
  });
});

describe("2 & 3. Authenticated/guest writes mint cookie, GETs read real data, and register merges guest", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cet4-b4-write-"));

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("anonymous POST /api/attempts creates guest + cookie, subsequent GETs return records without Set-Cookie, and register merges progress", async () => {
    const dbFile = path.join(tmpDir, "write-and-merge.db");
    const samplePaper = await loadPaperById("sample-cet4");
    assert.ok(samplePaper, "sample-cet4 must load");
    const firstReadingUnit = samplePaper.parts.reading?.units[0];
    assert.ok(firstReadingUnit && firstReadingUnit.questions.length > 0);
    const firstQ = firstReadingUnit.questions[0];
    const wrongChoice = firstQ.answer.toUpperCase() === "A" ? "B" : "A";

    await withIsolatedDb(dbFile, async () => {
      const [
        { POST: postAttempts, GET: getAttempts },
        { GET: getMePaper },
        { GET: getMeOverview },
        { GET: getStats },
        { POST: postVocab, GET: getVocab },
        { GET: getWrong },
        { PATCH: patchPaperState, GET: getPaperState },
        { GET: getExportMarkdown },
        { POST: postRegister },
        { getClient },
      ] = await Promise.all([
        import("../src/app/api/attempts/route"),
        import("../src/app/api/me/paper/route"),
        import("../src/app/api/me/overview/route"),
        import("../src/app/api/stats/route"),
        import("../src/app/api/review/vocab/route"),
        import("../src/app/api/review/wrong/route"),
        import("../src/app/api/me/paper-state/route"),
        import("../src/app/api/export/markdown/route"),
        import("../src/app/api/auth/register/route"),
        import("../src/lib/db/index"),
      ]);

      // 1. Anonymous POST /api/attempts -> creates guest user & mints cet4_guest cookie
      const submitRes = await postAttempts(
        new Request("https://cet4.local/api/attempts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://cet4.local",
            "x-forwarded-host": "cet4.local",
          },
          body: JSON.stringify({
            paperId: "sample-cet4",
            scope: firstReadingUnit.id,
            mode: "practice",
            answers: { [firstQ.id]: wrongChoice },
            eliminated: {},
            durationSec: 45,
          }),
        })
      );
      assert.equal(submitRes.status, 200);
      const guestCookie = extractCookiePair(submitRes, "cet4_guest");
      assert.ok(
        guestCookie.startsWith("cet4_guest="),
        `Expected cet4_guest Set-Cookie, got ${submitRes.headers.get("set-cookie")}`
      );

      // Verify exactly 1 guest user row and 1 attempt row exist
      const client = getClient();
      const userCountRes = await client.execute(
        "SELECT COUNT(*) AS cnt FROM users WHERE kind = 'guest';"
      );
      assert.equal(Number(userCountRes.rows[0].cnt), 1);
      const attemptCountRes = await client.execute("SELECT COUNT(*) AS cnt FROM attempts;");
      assert.equal(Number(attemptCountRes.rows[0].cnt), 1);

      // Save vocab & highlights under the same guest cookie
      const vocabPostRes = await postVocab(
        new Request("https://cet4.local/api/review/vocab", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://cet4.local",
            "x-forwarded-host": "cet4.local",
            cookie: guestCookie,
          },
          body: JSON.stringify({
            word: "resilient",
            meaning: "有韧性的",
            contextSentence: "A resilient student keeps practicing.",
            paperId: "sample-cet4",
          }),
        })
      );
      assert.equal(vocabPostRes.status, 201);

      const statePatchRes = await patchPaperState(
        new Request("https://cet4.local/api/me/paper-state", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://cet4.local",
            "x-forwarded-host": "cet4.local",
            cookie: guestCookie,
          },
          body: JSON.stringify({
            paperId: "sample-cet4",
            highlights: { [firstReadingUnit.id]: ["sent:s1"] },
          }),
        })
      );
      assert.equal(statePatchRes.status, 200);

      // 2. All read-only GETs with the guest cookie see real records and emit ZERO Set-Cookie
      const mePaperRes = await getMePaper(
        new Request("https://cet4.local/api/me/paper?paperId=sample-cet4", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(mePaperRes.status, 200);
      assert.equal(mePaperRes.headers.get("set-cookie"), null);
      assert.equal(
        mePaperRes.headers.get("cache-control"),
        PRIVATE_NO_STORE_CACHE_CONTROL
      );
      const mePaperJson = (await mePaperRes.json()) as {
        userId: string | null;
        attempts: unknown[];
        wrongQuestionIds: string[];
        paperWrongs: unknown[];
      };
      assert.ok(typeof mePaperJson.userId === "string" && mePaperJson.userId.length > 0);
      assert.equal(mePaperJson.attempts.length, 1);
      assert.ok(mePaperJson.wrongQuestionIds.includes(firstQ.id));

      const attemptsRes = await getAttempts(
        new Request("https://cet4.local/api/attempts?paperId=sample-cet4", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(attemptsRes.status, 200);
      assert.equal(attemptsRes.headers.get("set-cookie"), null);
      const attemptsJson = (await attemptsRes.json()) as { attempts: unknown[] };
      assert.equal(attemptsJson.attempts.length, 1);

      const vocabGetRes = await getVocab(
        new Request("https://cet4.local/api/review/vocab", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(vocabGetRes.status, 200);
      assert.equal(vocabGetRes.headers.get("set-cookie"), null);
      const vocabJson = (await vocabGetRes.json()) as { items: Array<{ word: string }> };
      assert.equal(vocabJson.items.length, 1);
      assert.equal(vocabJson.items[0].word, "resilient");

      const wrongGetRes = await getWrong(
        new Request("https://cet4.local/api/review/wrong?paperId=sample-cet4", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(wrongGetRes.status, 200);
      assert.equal(wrongGetRes.headers.get("set-cookie"), null);
      const wrongJson = (await wrongGetRes.json()) as { items: unknown[] };
      assert.equal(wrongJson.items.length, 1);

      const stateGetRes = await getPaperState(
        new Request("https://cet4.local/api/me/paper-state?paperId=sample-cet4", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(stateGetRes.status, 200);
      assert.equal(stateGetRes.headers.get("set-cookie"), null);
      const stateJson = (await stateGetRes.json()) as {
        highlights: Record<string, string[]>;
      };
      assert.deepEqual(stateJson.highlights[firstReadingUnit.id], ["sent:s1"]);

      const overviewRes = await getMeOverview(
        new Request("https://cet4.local/api/me/overview", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(overviewRes.status, 200);
      assert.equal(overviewRes.headers.get("set-cookie"), null);
      const overviewJson = (await overviewRes.json()) as {
        stats: { totalAttempts: number; totalVocab: number; totalUnresolvedWrongs: number };
      };
      assert.equal(overviewJson.stats.totalAttempts, 1);
      assert.equal(overviewJson.stats.totalVocab, 1);
      assert.equal(overviewJson.stats.totalUnresolvedWrongs, 1);

      const statsRes = await getStats(
        new Request("https://cet4.local/api/stats", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(statsRes.status, 200);
      assert.equal(statsRes.headers.get("set-cookie"), null);
      const statsJson = (await statsRes.json()) as {
        stats: { totalAttempts: number; totalVocab: number };
      };
      assert.equal(statsJson.stats.totalAttempts, 1);
      assert.equal(statsJson.stats.totalVocab, 1);

      const mdRes = await getExportMarkdown(
        new Request("https://cet4.local/api/export/markdown", {
          headers: { cookie: guestCookie },
        })
      );
      assert.equal(mdRes.status, 200);
      assert.equal(mdRes.headers.get("set-cookie"), null);
      const mdText = await mdRes.text();
      assert.ok(mdText.includes("resilient"));

      // 3. Register with the guest cookie -> merges guest progress into the new account
      const regRes = await postRegister(
        new Request("https://cet4.local/api/auth/register", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://cet4.local",
            "x-forwarded-host": "cet4.local",
            cookie: guestCookie,
          },
          body: JSON.stringify({
            email: "b4-learner@example.com",
            password: "strong-password-123",
            displayName: "B4 Learner",
          }),
        })
      );
      assert.equal(regRes.status, 201);
      const sessionCookie = extractCookiePair(regRes, "cet4_session");
      assert.ok(sessionCookie.startsWith("cet4_session="));
      const regBody = (await regRes.json()) as { user: { id: string } };
      assert.notEqual(regBody.user.id, mePaperJson.userId);

      // Account session sees the merged attempt & vocab seamlessly
      const accountPaperRes = await getMePaper(
        new Request("https://cet4.local/api/me/paper?paperId=sample-cet4", {
          headers: { cookie: sessionCookie },
        })
      );
      assert.equal(accountPaperRes.status, 200);
      assert.equal(accountPaperRes.headers.get("set-cookie"), null);
      const accountPaperJson = (await accountPaperRes.json()) as {
        userId: string;
        attempts: unknown[];
        wrongQuestionIds: string[];
      };
      assert.equal(accountPaperJson.userId, regBody.user.id);
      assert.equal(accountPaperJson.attempts.length, 1);
      assert.ok(accountPaperJson.wrongQuestionIds.includes(firstQ.id));
    });
  });
});

describe("4. Pure late-hydrate merge logic", () => {
  it("mergeDraftSources merges field-by-field with non-empty primary priority and never lets an empty draft wipe user data", () => {
    const emptyPending = {
      ...createEmptyDraftSource(),
      elapsedSec: 3,
    };
    const userScoped = {
      answers: { q1: "B", q2: "C" },
      eliminated: { q1: ["D"] },
      flaggedQuestionIds: ["q2"],
      readingHighlights: { u1: ["tok:s1:0"] },
      writingText: "Saved essay draft.",
      translationText: "Saved translation draft.",
      elapsedSec: 180,
      listeningTimes: { l1: 42.5 },
    };

    assert.equal(hasMeaningfulDraftContent(emptyPending), false);
    assert.equal(hasMeaningfulDraftContent(userScoped), true);

    const preserved = mergeDraftSources(emptyPending, userScoped);
    assert.deepEqual(preserved.answers, { q1: "B", q2: "C" });
    assert.deepEqual(preserved.eliminated, { q1: ["D"] });
    assert.deepEqual(preserved.flaggedQuestionIds, ["q2"]);
    assert.deepEqual(preserved.readingHighlights, { u1: ["tok:s1:0"] });
    assert.equal(preserved.writingText, "Saved essay draft.");
    assert.equal(preserved.translationText, "Saved translation draft.");
    assert.equal(preserved.elapsedSec, 180);
    assert.deepEqual(preserved.listeningTimes, { l1: 42.5 });

    // Non-empty primary wins on conflicting fields while secondary fills empty slots
    const activePrimary = {
      answers: { q1: "A", q3: "   " },
      eliminated: { q1: ["A"], q2: ["B"] },
      flaggedQuestionIds: ["q1", "q2"],
      readingHighlights: { u1: ["tok:s1:1", "tok:s1:0"], u2: ["sent:s2"] },
      writingText: "Freshly typed essay.",
      translationText: "",
      elapsedSec: 20,
      listeningTimes: { l1: 12, l2: 30 },
    };
    const merged = mergeDraftSources(activePrimary, userScoped);
    assert.deepEqual(merged.answers, { q1: "A", q2: "C" });
    assert.deepEqual(merged.eliminated, { q1: ["A", "D"], q2: ["B"] });
    assert.deepEqual(merged.flaggedQuestionIds, ["q1", "q2"]);
    assert.deepEqual(merged.readingHighlights, {
      u1: ["tok:s1:1", "tok:s1:0"],
      u2: ["sent:s2"],
    });
    assert.equal(merged.writingText, "Freshly typed essay.");
    assert.equal(merged.translationText, "Saved translation draft.");
    assert.equal(merged.elapsedSec, 180);
    assert.deepEqual(merged.listeningTimes, { l1: 42.5, l2: 30 });
  });

  it("mergeLateServerProgress protects user edits since mount and refuses to enter review mode after interaction", async () => {
    const paper = await loadPaperById("sample-cet4");
    assert.ok(paper);
    const readingQuestions = paper.parts.reading?.units[0]?.questions ?? [];
    assert.ok(readingQuestions.length >= 2);
    const q1 = readingQuestions[0].id;
    const q2 = readingQuestions[1].id;

    const fullAttempt = {
      id: "att-1",
      scope: "full",
      mode: "practice",
      answersJson: JSON.stringify({
        objective: { [q1]: "B", [q2]: "C" },
        subjective: {
          writingText: "Older server essay",
          translationText: "Server translation",
        },
      }),
      eliminatedJson: JSON.stringify({ [q2]: ["D"] }),
      objectiveCorrect: 1,
      objectiveTotal: 2,
      estimatedScore: 420,
      submittedAt: "2026-04-01T10:00:00.000Z",
    };

    // Case A: User selected q1=A and typed writing before server arrived -> keep user edits, fill q2=C, NO review snapshot
    const editedRes = mergeLateServerProgress(
      {
        answers: { [q1]: "A" },
        eliminated: {},
        flaggedQuestionIds: [q1],
        writingText: "My fresh essay",
        translationText: "",
        elapsedSec: 12,
        paperAttempts: [],
        paperWrongs: [],
        unresolvedWrongs: [],
        hasSubmissionSnapshot: false,
        hasUserEditedSinceMount: true,
      },
      {
        attempts: [fullAttempt],
        latestAttempt: fullAttempt,
        paperWrongs: [
          {
            id: 1,
            questionId: q2,
            unitId: paper.parts.reading!.units[0].id,
            status: "unresolved",
            errorTags: [],
          },
        ],
        wrongQuestionIds: [q2],
      },
      { paper }
    );

    assert.equal(editedRes.answers[q1], "A");
    assert.equal(editedRes.answers[q2], "C");
    assert.equal(editedRes.writingText, "My fresh essay");
    assert.equal(editedRes.translationText, "Server translation");
    assert.equal(editedRes.shouldApplySnapshot, false);
    assert.equal(editedRes.snapshot, null);
    assert.equal(editedRes.paperAttempts.length, 1);
    assert.equal(editedRes.unresolvedWrongs.length, 1);

    // Case B: User has NOT edited since mount and has no local snapshot -> enters review mode just like legacy behavior
    const untouchedRes = mergeLateServerProgress(
      {
        answers: {},
        eliminated: {},
        flaggedQuestionIds: [],
        writingText: "",
        translationText: "",
        elapsedSec: 2,
        paperAttempts: [],
        paperWrongs: [],
        unresolvedWrongs: [],
        hasSubmissionSnapshot: false,
        hasUserEditedSinceMount: false,
      },
      {
        attempts: [fullAttempt],
        latestAttempt: fullAttempt,
        paperWrongs: [],
        wrongQuestionIds: [],
      },
      { paper }
    );

    assert.equal(untouchedRes.answers[q1], "B");
    assert.equal(untouchedRes.answers[q2], "C");
    assert.equal(untouchedRes.writingText, "Older server essay");
    assert.equal(untouchedRes.shouldApplySnapshot, true);
    assert.ok(untouchedRes.snapshot);
    assert.equal(untouchedRes.snapshot.meta.scope, "full");
    assert.equal(untouchedRes.snapshot.submittedAt, fullAttempt.submittedAt);
    assert.ok(untouchedRes.snapshot.report.objectiveTotal > 0);
  });
});

describe("5. Source & regression guards", () => {
  it("none of the read-only GET handlers call resolveIdentity", () => {
    const readOnlyGetRoutes = [
      "src/app/api/me/paper/route.ts",
      "src/app/api/papers/route.ts",
      "src/app/api/auth/me/route.ts",
      "src/app/api/me/overview/route.ts",
      "src/app/api/me/paper-state/route.ts",
      "src/app/api/review/vocab/route.ts",
      "src/app/api/review/wrong/route.ts",
      "src/app/api/attempts/route.ts",
      "src/app/api/stats/route.ts",
      "src/app/api/grade/subjective/route.ts",
      "src/app/api/export/markdown/route.ts",
    ];

    for (const rel of readOnlyGetRoutes) {
      const src = readSrc(rel);
      const getBody = extractGetHandlerBody(src);
      assert.equal(
        getBody.includes("resolveIdentity("),
        false,
        `${rel} GET handler must not call resolveIdentity(`
      );
      assert.ok(
        getBody.includes("peekIdentity("),
        `${rel} GET handler must use peekIdentity(`
      );
      assert.ok(
        src.includes("PRIVATE_NO_STORE_CACHE_CONTROL"),
        `${rel} must use PRIVATE_NO_STORE_CACHE_CONTROL`
      );
    }

    const mePaperSrc = readSrc("src/app/api/me/paper/route.ts");
    assert.ok(mePaperSrc.includes("peekIdentity"));
    assert.ok(mePaperSrc.includes("getManifestEntryById"));
    assert.ok(mePaperSrc.includes("PRIVATE_NO_STORE_CACHE_CONTROL"));

    const authMeSrc = readSrc("src/app/api/auth/me/route.ts");
    assert.ok(authMeSrc.includes("PRIVATE_NO_STORE_CACHE_CONTROL"));

    // Register & login still use peekIdentity for guest merge
    const registerSrc = readSrc("src/app/api/auth/register/route.ts");
    const loginSrc = readSrc("src/app/api/auth/login/route.ts");
    assert.ok(registerSrc.includes("peekIdentity"));
    assert.ok(registerSrc.includes("mergeGuestIntoAccount"));
    assert.ok(loginSrc.includes("peekIdentity"));
    assert.ok(loginSrc.includes("mergeGuestIntoAccount"));
  });

  it("PracticePaperClient decouples paper fetch from me fetch and uses a stable PracticeWorkspace key", () => {
    const src = readSrc("src/components/practice/PracticePaperClient.tsx");
    assert.equal(
      /Promise\.all\([\s\S]*fetchMePaper/.test(src),
      false,
      "PracticePaperClient must not block paper rendering on fetchMePaper via Promise.all"
    );

    const paperEffectIdx = src.indexOf("setPaperPayload(paperData)");
    const meCallIdx = src.indexOf("fetchMePaper(paperId)");
    assert.ok(paperEffectIdx > 0, "setPaperPayload(paperData) must exist");
    assert.ok(meCallIdx > 0, "fetchMePaper(paperId) must exist");
    assert.ok(
      paperEffectIdx < meCallIdx,
      "setPaperPayload must run in the independent paper fetch effect before/outside fetchMePaper"
    );

    const workspaceTagIdx = src.indexOf("<PracticeWorkspace");
    assert.ok(workspaceTagIdx > 0);
    const workspaceTagSlice = src.slice(workspaceTagIdx, workspaceTagIdx + 400);
    const keyMatch = workspaceTagSlice.match(/key=\{([^}]+)\}/);
    assert.ok(keyMatch, "<PracticeWorkspace> must have a key prop");
    assert.equal(
      keyMatch[1].includes("mePayload?.userId"),
      false,
      "<PracticeWorkspace key> must not include mePayload?.userId"
    );

    // Preserve B2 notice guards
    assert.ok(src.includes("getPracticeNotice"));
    assert.ok(src.includes("<aside"));
    assert.ok(src.includes('role="status"'));
  });

  it("PracticeWorkspace preserves all B3 resilience & anti-native-popup guards", () => {
    const src = readSrc("src/components/practice/PracticeWorkspace.tsx");
    for (const marker of [
      "visibilitychange",
      'document.visibilityState === "hidden"',
      "pagehide",
      "beforeunload",
      "saveDraftNow",
      "parseDraftPayload",
      "shouldFlushOnVisibility",
      "hasRestoredSubjectiveDraft",
      "submitLockRef",
      "wrongSubmitLockRef",
      "你的作答已保存在本机",
    ]) {
      assert.ok(src.includes(marker), `PracticeWorkspace missing marker: ${marker}`);
    }

    const execIdx = src.indexOf("const executeSubmit = async");
    assert.ok(execIdx >= 0);
    const execSlice = src.slice(execIdx, execIdx + 1200);
    const saveIdx = execSlice.indexOf("saveDraftNow()");
    const fetchIdx = execSlice.indexOf('fetch("/api/attempts"');
    assert.ok(saveIdx > 0 && fetchIdx > 0 && saveIdx < fetchIdx);

    assert.equal(src.includes("window.confirm("), false);
    assert.equal(src.includes("window.alert("), false);
    assert.equal(src.includes("window.prompt("), false);
  });

  it("keeps exact 9 runtime dependencies and registers b1 + b2 + b3 + b4 in scripts.test", () => {
    const pkg = JSON.parse(readSrc("package.json")) as {
      dependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    const depNames = Object.keys(pkg.dependencies).sort();
    assert.equal(depNames.length, 9);
    assert.ok(pkg.scripts.test.includes("scripts/b1-cache-clarity.test.ts"));
    assert.ok(pkg.scripts.test.includes("scripts/b2-observability.test.ts"));
    assert.ok(pkg.scripts.test.includes("scripts/b3-practice-resilience.test.ts"));
    assert.ok(pkg.scripts.test.includes("scripts/b4-instant-practice.test.ts"));
  });
});
