import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function makeSameOriginRequest(
  url: string,
  init: {
    method?: string;
    body?: unknown;
    cookie?: string;
    ip?: string;
    origin?: string | null;
  } = {}
): Request {
  const headers = new Headers();
  headers.set("host", "localhost:3000");
  if (init.origin !== null) {
    headers.set("origin", init.origin ?? "http://localhost:3000");
  }
  if (init.cookie) {
    headers.set("cookie", init.cookie);
  }
  if (init.ip) {
    headers.set("cf-connecting-ip", init.ip);
  }
  if (init.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cet4-lab-check-"));
  const tmpDbPath = path.join(tmpDir, "lab-test.db");

  // Ephemeral synthetic test credentials (never real production secrets)
  const testAuthSecret = crypto.randomBytes(24).toString("hex");
  const testLabCode = `ephemeral-${crypto.randomBytes(12).toString("hex")}`;
  const rotatedLabCode = `rotated-${crypto.randomBytes(12).toString("hex")}`;

  const prevDbPath = process.env.CET4_DB_PATH;
  const prevAuthSecret = process.env.AUTH_SECRET;
  const prevLabCode = process.env.COMPOUND_LAB_CODE;

  process.env.CET4_DB_PATH = tmpDbPath;
  process.env.AUTH_SECRET = testAuthSecret;
  delete process.env.COMPOUND_LAB_CODE;

  try {
    const labAuth = await import("../src/lib/lab/auth");
    const fsrs = await import("../src/lib/lab/fsrs");
    const compoundos = await import("../src/lib/lab/compoundos");
    const labContent = await import("../src/lib/lab/content");
    const { createSessionCookieValue } = await import("../src/lib/auth/session");
    const statusRoute = await import("../src/app/api/lab/status/route");
    const authRoute = await import("../src/app/api/lab/auth/route");
    const logoutRoute = await import("../src/app/api/lab/logout/route");
    const cardsRoute = await import("../src/app/api/lab/cards/route");
    const sessionRoute = await import("../src/app/api/lab/session/route");
    const readingRoute = await import(
      "../src/app/api/lab/reading-sentences/route"
    );

    // =========================================================================
    // 1. Fail-closed checks when COMPOUND_LAB_CODE is unset or whitespace
    // =========================================================================
    assert.equal(labAuth.isLabEnabled(), false);
    assert.equal(labAuth.verifyLabCode("anything"), false);
    assert.equal(labAuth.verifyLabCode(""), false);

    process.env.COMPOUND_LAB_CODE = "    ";
    assert.equal(labAuth.isLabEnabled(), false);
    assert.equal(labAuth.verifyLabCode("    "), false);
    delete process.env.COMPOUND_LAB_CODE;

    const disabledStatusRes = await statusRoute.GET(
      makeSameOriginRequest("http://localhost:3000/api/lab/status")
    );
    assert.equal(disabledStatusRes.status, 200);
    const disabledStatusBody = (await disabledStatusRes.json()) as {
      enabled: boolean;
      authenticated: boolean;
    };
    assert.deepEqual(disabledStatusBody, {
      enabled: false,
      authenticated: false,
      expiresAt: null,
    });

    const disabledAuthRes = await authRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/auth", {
        method: "POST",
        body: { code: testLabCode },
        ip: "198.51.100.1",
      })
    );
    assert.equal(disabledAuthRes.status, 503);

    for (const handler of [sessionRoute.GET, cardsRoute.GET, readingRoute.GET]) {
      const res = await handler(
        makeSameOriginRequest("http://localhost:3000/api/lab/cards")
      );
      assert.equal(res.status, 401);
    }

    // =========================================================================
    // 2. Enabled auth gate: constant-time code check, domain-separated HMAC,
    //    tampering rejection, rotation invalidation, rate limiting, logout
    // =========================================================================
    process.env.COMPOUND_LAB_CODE = testLabCode;
    labAuth.resetLabAuthLimiterForTests();

    assert.equal(labAuth.isLabEnabled(), true);
    assert.equal(labAuth.verifyLabCode(testLabCode), true);
    assert.equal(labAuth.verifyLabCode(`  ${testLabCode}  `), true);
    assert.equal(labAuth.verifyLabCode("short"), false);
    assert.equal(labAuth.verifyLabCode(`${testLabCode}x`), false);
    assert.equal(labAuth.verifyLabCode(""), false);

    // Cross-origin POST blocked
    const crossOriginRes = await authRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/auth", {
        method: "POST",
        body: { code: testLabCode },
        origin: "https://evil.example",
        ip: "198.51.100.2",
      })
    );
    assert.equal(crossOriginRes.status, 403);

    // Wrong code rejected + progressive rate limiting after 5 failures
    for (let i = 0; i < 5; i += 1) {
      const wrongRes = await authRoute.POST(
        makeSameOriginRequest("http://localhost:3000/api/lab/auth", {
          method: "POST",
          body: { code: `wrong-code-${i}` },
          ip: "198.51.100.3",
        })
      );
      assert.equal(wrongRes.status, 401);
    }
    const rateLimitedRes = await authRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/auth", {
        method: "POST",
        body: { code: testLabCode },
        ip: "198.51.100.3",
      })
    );
    assert.equal(rateLimitedRes.status, 429);
    assert.ok(Number(rateLimitedRes.headers.get("retry-after")) >= 1);

    // Valid code from fresh IP issues signed HttpOnly cookie
    const okAuthRes = await authRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/auth", {
        method: "POST",
        body: { code: testLabCode },
        ip: "198.51.100.4",
      })
    );
    assert.equal(okAuthRes.status, 200);
    const setCookieHeader = okAuthRes.headers.get("set-cookie") ?? "";
    assert.ok(setCookieHeader.includes(`${labAuth.LAB_COOKIE_NAME}=`));
    assert.ok(/httponly/i.test(setCookieHeader));
    assert.ok(/samesite=lax/i.test(setCookieHeader));

    const matchCookie = setCookieHeader.match(
      new RegExp(`${labAuth.LAB_COOKIE_NAME}=([^;]+)`)
    );
    assert.ok(matchCookie && matchCookie[1]);
    const validCookieToken = decodeURIComponent(matchCookie[1]);
    const cookieHeader = `${labAuth.LAB_COOKIE_NAME}=${validCookieToken}`;

    // Verify valid token & reject tampered / expired / wrong-domain tokens
    const nowMs = Date.now();
    assert.ok(labAuth.verifyLabSessionCookieValue(validCookieToken, nowMs));

    // Flip one hex character in signature -> MUST fail
    const lastChar = validCookieToken.slice(-1);
    const tamperedSig =
      validCookieToken.slice(0, -1) + (lastChar === "0" ? "1" : "0");
    assert.equal(labAuth.verifyLabSessionCookieValue(tamperedSig, nowMs), null);

    // Tamper expiry payload -> MUST fail
    const parts = validCookieToken.split(".");
    const tamperedExpiry = [
      parts[0],
      parts[1],
      String(Number(parts[2]) + 1000),
      parts[3],
      parts[4],
    ].join(".");
    assert.equal(
      labAuth.verifyLabSessionCookieValue(tamperedExpiry, nowMs),
      null
    );

    // Expired token -> MUST fail
    assert.equal(
      labAuth.verifyLabSessionCookieValue(
        validCookieToken,
        nowMs + labAuth.LAB_SESSION_MAX_AGE_SEC * 1000 + 5000
      ),
      null
    );

    // Regular account session cookie must NEVER pass lab verification (domain separation)
    const normalSessionCookie = createSessionCookieValue(crypto.randomUUID());
    assert.equal(
      labAuth.verifyLabSessionCookieValue(normalSessionCookie, nowMs),
      null
    );

    // Rotating COMPOUND_LAB_CODE immediately invalidates existing lab cookies
    process.env.COMPOUND_LAB_CODE = rotatedLabCode;
    assert.equal(
      labAuth.verifyLabSessionCookieValue(validCookieToken, nowMs),
      null
    );
    process.env.COMPOUND_LAB_CODE = testLabCode;
    assert.ok(labAuth.verifyLabSessionCookieValue(validCookieToken, nowMs));

    // Authenticated status returns enabled:true, authenticated:true
    const authedStatusRes = await statusRoute.GET(
      makeSameOriginRequest("http://localhost:3000/api/lab/status", {
        cookie: cookieHeader,
      })
    );
    const authedStatus = (await authedStatusRes.json()) as {
      enabled: boolean;
      authenticated: boolean;
      expiresAt: string | null;
    };
    assert.equal(authedStatus.enabled, true);
    assert.equal(authedStatus.authenticated, true);
    assert.ok(authedStatus.expiresAt);

    // Unauthenticated data endpoints stay 401 even when enabled
    const unauthedCards = await cardsRoute.GET(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards")
    );
    assert.equal(unauthedCards.status, 401);

    const tamperedCards = await cardsRoute.GET(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        cookie: `${labAuth.LAB_COOKIE_NAME}=${tamperedSig}`,
      })
    );
    assert.equal(tamperedCards.status, 401);

    // Logout clears cookie
    const logoutRes = await logoutRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/logout", {
        method: "POST",
        cookie: cookieHeader,
      })
    );
    assert.equal(logoutRes.status, 200);
    assert.ok(/max-age=0/i.test(logoutRes.headers.get("set-cookie") ?? ""));

    // =========================================================================
    // 3. FSRS-4.5-inspired Spaced Repetition Engine assertions
    // =========================================================================
    assert.equal(fsrs.computeRetrievability(10, 10), 0.9);
    assert.equal(fsrs.computeRetrievability(0, 10), 1);

    const t0 = new Date("2026-12-26T00:00:00.000Z");
    const freshPreview = fsrs.previewFsrsIntervals({}, t0);
    assert.equal(freshPreview.again.scheduledDays, 0);
    assert.ok(
      freshPreview.again.scheduledDays < freshPreview.hard.scheduledDays &&
        freshPreview.hard.scheduledDays < freshPreview.good.scheduledDays &&
        freshPreview.good.scheduledDays < freshPreview.easy.scheduledDays,
      `Expected strict monotonicity on new card: ${JSON.stringify(freshPreview)}`
    );

    const afterGood1 = fsrs.computeNextFsrs({}, "good", t0);
    assert.equal(afterGood1.state, "review");
    assert.equal(afterGood1.reps, 1);
    assert.equal(afterGood1.lapses, 0);
    assert.equal(fsrs.isLabCardDue(afterGood1, t0), false);

    const t1 = new Date(t0.getTime() + afterGood1.scheduledDays * 86_400_000);
    assert.equal(fsrs.isLabCardDue(afterGood1, t1), true);

    const reviewPreview = fsrs.previewFsrsIntervals(afterGood1, t1);
    assert.equal(reviewPreview.again.scheduledDays, 0);
    assert.ok(
      reviewPreview.hard.scheduledDays < reviewPreview.good.scheduledDays &&
        reviewPreview.good.scheduledDays < reviewPreview.easy.scheduledDays,
      `Expected strict monotonicity on review card: ${JSON.stringify(reviewPreview)}`
    );

    const afterGood2 = fsrs.computeNextFsrs(afterGood1, "good", t1);
    assert.ok(afterGood2.stability > afterGood1.stability);
    assert.ok(afterGood2.scheduledDays > afterGood1.scheduledDays);

    const t2 = new Date(t1.getTime() + afterGood2.scheduledDays * 86_400_000);
    const afterLapse = fsrs.computeNextFsrs(afterGood2, "again", t2);
    assert.equal(afterLapse.state, "relearning");
    assert.equal(afterLapse.scheduledDays, 0);
    assert.equal(afterLapse.lapses, 1);
    assert.ok(afterLapse.stability < afterGood2.stability);
    assert.ok(afterLapse.difficulty > afterGood2.difficulty);
    assert.equal(fsrs.isLabCardDue(afterLapse, t2), true);

    // =========================================================================
    // 4. CompoundOS Export JSON, Prompt Builder, Cloze Eval & URL Guard
    // =========================================================================
    const sampleCards = [
      {
        deck: "CET-4 Lab",
        expression: "reunited",
        phonetic: "/ˌriːjuːˈnaɪtɪd/",
        meaning: "v. 重聚；团圆",
        sentenceEn:
          "Following a rescue by UK charity Cats Protection, the four-year-old cat was later reunited with its owner.",
        sentenceZh: "经英国动物慈善组织救援后，这只四岁的猫与主人重聚。",
        paperId: "cet4-2025-12-1",
        sentenceId: "l-sec-a-1-s7",
        startMs: 88650,
        endMs: 100150,
        stability: 3.0,
        difficulty: 5.0,
        reps: 1,
        lapses: 0,
        state: "review",
        nextReviewAt: "2026-12-29T00:00:00.000Z",
        note: "be reunited with sb",
      },
    ];

    const exported = compoundos.buildCompoundOsImportPayload(sampleCards, {
      deck: "CET-4 Lab",
      exportedAt: "2026-12-26T12:00:00.000Z",
    });
    assert.equal(exported.schema, "compoundos.vocab.import.v1");
    assert.equal(exported.source, "cet4-studio-lab");
    assert.equal(exported.deck, "CET-4 Lab");
    assert.equal(exported.cards.length, 1);
    assert.equal(exported.cards[0].deck, "CET-4 Lab");
    assert.equal(exported.cards[0].word, "reunited");
    assert.equal(exported.cards[0].phonetic, "/ˌriːjuːˈnaɪtɪd/");
    assert.equal(exported.cards[0].meaning, "v. 重聚；团圆");
    assert.ok(exported.cards[0].example.includes("reunited with its owner"));
    assert.deepEqual(exported.cards[0].audioTimestampMs, {
      startMs: 88650,
      endMs: 100150,
    });

    const compact = compoundos.buildCompoundOsCompactCards(sampleCards);
    assert.deepEqual(Object.keys(compact[0]).sort(), [
      "deck",
      "example",
      "meaning",
      "phonetic",
      "word",
    ]);

    const mdTable = compoundos.buildCompoundOsMarkdownTable([
      ...sampleCards,
      {
        deck: "CET-4 Lab",
        expression: "trade-off",
        meaning: "n. 权衡 | 取舍",
        sentenceEn: "There is always a trade-off between speed and accuracy.",
        paperId: "cet4-2025-12-1",
      },
    ]);
    assert.ok(mdTable.startsWith("| word | meaning | example |\n| --- | --- | --- |\n"));
    assert.ok(mdTable.includes("| reunited | /ˌriːjuːˈnaɪtɪd/ v. 重聚；团圆 | Following a rescue"));
    assert.ok(mdTable.includes("n. 权衡 \\| 取舍"), "Pipe inside cell should be escaped");

    const prompt = compoundos.buildAntiFluencyPrompt(sampleCards, {
      date: "2026-12-26",
      deck: "CET-4 Lab",
    });
    for (const phrase of [
      "严禁全文翻译",
      "严禁在发问时提前展示或剧透",
      "中文语境拆解",
      "真实场景造句",
      "硬伤诊断",
      "地道替换",
      "变体追问",
      "/api/checkout",
      "reunited",
      "v. 重聚；团圆",
      "Cats Protection",
    ]) {
      assert.ok(
        prompt.includes(phrase),
        `Prompt missing expected clause: ${phrase}`
      );
    }

    // Verify embedded CompoundOS /api/checkout JSON parses cleanly & matches parser.ts contract
    const jsonBlockMatch = prompt.match(/```json\n([\s\S]*?)\n```/);
    assert.ok(jsonBlockMatch && jsonBlockMatch[1], "Prompt must include a ```json block");
    const parsedContract = JSON.parse(jsonBlockMatch[1]) as Record<string, unknown>;
    assert.equal(parsedContract.pillar, "english");
    assert.equal(parsedContract.source_type, "english");
    assert.equal(typeof parsedContract.title, "string");
    assert.ok((parsedContract.title as string).length >= 10);
    assert.equal(typeof parsedContract.loot_summary, "string");
    assert.ok(
      Array.isArray(parsedContract.takeaways) && parsedContract.takeaways.length >= 3
    );
    assert.equal(typeof parsedContract.action_scenario, "string");
    assert.equal(typeof parsedContract.review_question, "string");
    assert.ok(Array.isArray(parsedContract.tags) && parsedContract.tags.length >= 2);
    assert.equal(typeof parsedContract.duration_minutes, "number");
    assert.equal(typeof parsedContract.source_name, "string");
    assert.equal(typeof parsedContract.chapter, "string");
    assert.equal(typeof parsedContract.full_notes, "string");
    assert.ok((parsedContract.full_notes as string).includes("\n"));

    const md = compoundos.buildLabMarkdownExport(sampleCards);
    assert.ok(md.includes("## 1. reunited"));
    assert.ok(md.includes("cet4-2025-12-1"));

    assert.equal(
      compoundos.normalizeCompoundOsUrl("https://compoundos.suobai.dpdns.org/"),
      "https://compoundos.suobai.dpdns.org"
    );
    assert.equal(compoundos.normalizeCompoundOsUrl("javascript:alert(1)"), null);
    assert.equal(compoundos.normalizeCompoundOsUrl("data:text/html,hi"), null);

    assert.equal(
      compoundos.evaluateClozeAttempt("   ", "reunited").status,
      "empty"
    );
    assert.equal(
      compoundos.evaluateClozeAttempt("  Reunited! ", "reunited").status,
      "exact"
    );
    assert.equal(
      compoundos.evaluateClozeAttempt("reunitd", "reunited").status,
      "close"
    );
    assert.equal(
      compoundos.evaluateClozeAttempt("banana", "reunited").status,
      "miss"
    );

    // Bridge smart auto-fill vs. manual customization
    const pool = ["card:1", "warmup:1", "warmup:2", "warmup:3"];
    assert.deepEqual(
      compoundos.resolveBridgeSelectedKeys({
        poolKeys: pool,
        manualKeys: new Set(["card:1"]),
        customized: false,
      }),
      ["card:1", "warmup:1", "warmup:2"]
    );
    assert.deepEqual(
      compoundos.resolveBridgeSelectedKeys({
        poolKeys: pool,
        manualKeys: new Set(["card:1"]),
        customized: true,
      }),
      ["card:1"]
    );
    assert.deepEqual(
      compoundos.resolveBridgeSelectedKeys({
        poolKeys: ["card:1", "card:2", "card:3", "card:4", "warmup:1"],
        manualKeys: new Set(["card:1", "card:2", "card:3", "card:4"]),
        customized: false,
      }),
      ["card:1", "card:2", "card:3", "card:4"]
    );
    assert.deepEqual(
      compoundos.resolveBridgeSelectedKeys({
        poolKeys: ["warmup:1", "warmup:2", "warmup:3"],
        manualKeys: new Set(),
        customized: false,
      }),
      ["warmup:1", "warmup:2", "warmup:3"]
    );

    // =========================================================================
    // 5. Real Route Handlers: Warm-Up Session, Reading Sentences, Cards CRUD
    // =========================================================================
    const warmup = await labContent.getLabWarmupSession({
      dateKey: "2026-12-26",
      seed: 0,
      count: 3,
    });
    assert.equal(warmup.items.length, 3);
    assert.ok(warmup.audioPapers.length >= 25, "Expected >= 25 real CET-4 audio papers");
    assert.ok(
      warmup.items.every((item) => item.paperId !== "sample-cet4"),
      "Expected real CET-4 listening papers instead of sample-cet4"
    );
    for (const item of warmup.items) {
      assert.ok(item.endMs > item.startMs);
      assert.ok(item.targetWord.length >= 4);
      assert.ok(item.cloze.answer.length >= 4);
      assert.ok(item.audioUrl && item.audioStatus === "ok");
    }

    const reading = await labContent.getLabReadingLongSentences({
      paperId: "cet4-2025-12-1",
      seed: 0,
      count: 5,
    });
    assert.ok(reading.items.length >= 3);
    assert.ok(reading.items.some((s) => s.zh.trim().length > 0));

    // Create -> List -> FSRS Rate -> Delete via /api/lab/cards
    const createRes = await cardsRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "POST",
        cookie: cookieHeader,
        body: {
          expression: warmup.items[0].targetWord,
          meaning: warmup.items[0].targetMeaning || "测试释义",
          sentenceEn: warmup.items[0].en,
          sentenceZh: warmup.items[0].zh,
          sourceKind: "listening",
          paperId: warmup.items[0].paperId,
          paperTitle: warmup.items[0].paperTitle,
          unitId: warmup.items[0].unitId,
          sentenceId: warmup.items[0].sentenceId,
          startMs: warmup.items[0].startMs,
          endMs: warmup.items[0].endMs,
          note: "test note",
        },
      })
    );
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      item: { id: number; expression: string; reps: number };
    };
    assert.ok(created.item.id > 0);
    assert.equal(created.item.reps, 0);

    const rateRes = await cardsRoute.PATCH(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "PATCH",
        cookie: cookieHeader,
        body: { id: created.item.id, rating: "good" },
      })
    );
    assert.equal(rateRes.status, 200);
    const rated = (await rateRes.json()) as {
      item: { id: number; reps: number; state: string; scheduledDays: number };
    };
    assert.equal(rated.item.reps, 1);
    assert.equal(rated.item.state, "review");
    assert.ok(rated.item.scheduledDays >= 2);

    const listRes = await cardsRoute.GET(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        cookie: cookieHeader,
      })
    );
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as {
      items: Array<{ id: number }>;
      summary: { total: number };
    };
    assert.equal(listed.summary.total, 1);
    assert.equal(listed.items[0].id, created.item.id);

    const delRes = await cardsRoute.DELETE(
      makeSameOriginRequest(
        `http://localhost:3000/api/lab/cards?id=${created.item.id}`,
        {
          method: "DELETE",
          cookie: cookieHeader,
        }
      )
    );
    assert.equal(delRes.status, 200);

    console.log(
      "check-lab: OK (fail-closed gate, timing-safe SHA-256 + domain-separated HMAC, backoff, FSRS monotonicity/lapse, CompoundOS export/prompt, real content curation & DB CRUD)"
    );
  } finally {
    if (prevDbPath === undefined) delete process.env.CET4_DB_PATH;
    else process.env.CET4_DB_PATH = prevDbPath;
    if (prevAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevAuthSecret;
    if (prevLabCode === undefined) delete process.env.COMPOUND_LAB_CODE;
    else process.env.COMPOUND_LAB_CODE = prevLabCode;

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("check-lab FAILED:", err);
  process.exit(1);
});
