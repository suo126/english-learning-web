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
    const labDate = await import("../src/lib/lab/date");
    const inviteUrl = await import("../src/lib/lab/invite-url");
    const rateLimit = await import("../src/lib/http/rate-limit");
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
    assert.equal(
      disabledStatusRes.headers.get("x-robots-tag"),
      "noindex, nofollow"
    );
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
    const disabledAuthJson = (await disabledAuthRes.json()) as {
      error?: { message?: string };
    };
    assert.ok(
      !disabledAuthJson.error?.message?.includes("COMPOUND_LAB_CODE"),
      "Disabled 503 message should not expose internal env var name"
    );

    for (const handler of [sessionRoute.GET, cardsRoute.GET, readingRoute.GET]) {
      const res = await handler(
        makeSameOriginRequest("http://localhost:3000/api/lab/cards")
      );
      assert.equal(res.status, 401);
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
      const body = (await res.json()) as { error?: { message?: string } };
      assert.ok(
        !body.error?.message?.includes("COMPOUND_LAB_CODE"),
        "Disabled 401 message should not expose internal env var name"
      );
    }

    // =========================================================================
    // 1b. Invite URL extraction & stripping (#invite= preferred over ?invite=)
    // =========================================================================
    const hashOnly = inviteUrl.extractAndStripInviteFromUrl(
      "?tab=deck",
      "#invite=secret-hash"
    );
    assert.equal(hashOnly.found, true);
    assert.equal(hashOnly.source, "hash");
    assert.equal(hashOnly.code, "secret-hash");
    assert.equal(hashOnly.cleanedSearch, "?tab=deck");
    assert.equal(hashOnly.cleanedHash, "");

    const bothPresent = inviteUrl.extractAndStripInviteFromUrl(
      "?tab=bridge&invite=query-code",
      "#foo=1&invite=hash-code&bar=2"
    );
    assert.equal(bothPresent.found, true);
    assert.equal(bothPresent.source, "hash");
    assert.equal(bothPresent.code, "hash-code");
    assert.equal(bothPresent.cleanedSearch, "?tab=bridge");
    assert.equal(bothPresent.cleanedHash, "#foo=1&bar=2");

    const queryLegacy = inviteUrl.extractAndStripInviteFromUrl(
      "?invite=legacy-code",
      ""
    );
    assert.equal(queryLegacy.found, true);
    assert.equal(queryLegacy.source, "query");
    assert.equal(queryLegacy.code, "legacy-code");
    assert.equal(queryLegacy.cleanedSearch, "");
    assert.equal(queryLegacy.cleanedHash, "");

    const noInvite = inviteUrl.extractAndStripInviteFromUrl("?tab=deck", "#sec");
    assert.equal(noInvite.found, false);
    assert.equal(noInvite.cleanedSearch, "?tab=deck");
    assert.equal(noInvite.cleanedHash, "#sec");

    // 1c. consumeAndStripWindowInvite(): initial direct load with #invite= AND same-document hashchange
    const prevWindowDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "window"
    );
    const replacedUrls: string[] = [];
    const mockLocation = {
      pathname: "/lab",
      search: "?tab=bridge",
      hash: "#invite=first-load-token",
    };
    const mockWindow = {
      location: mockLocation,
      history: {
        state: { idx: 0 },
        replaceState(_state: unknown, _title: string, nextUrl?: string | URL | null) {
          const urlStr = String(nextUrl ?? "");
          replacedUrls.push(urlStr);
          const parsedUrl = new URL(urlStr, "http://localhost:3000");
          mockLocation.pathname = parsedUrl.pathname;
          mockLocation.search = parsedUrl.search;
          mockLocation.hash = parsedUrl.hash;
        },
      },
    };
    Object.defineProperty(globalThis, "window", {
      value: mockWindow,
      configurable: true,
      writable: true,
    });
    try {
      // Path A: fresh tab directly loading /lab?tab=bridge#invite=first-load-token
      const initialConsumed = inviteUrl.consumeAndStripWindowInvite();
      assert.equal(initialConsumed.found, true);
      assert.equal(initialConsumed.source, "hash");
      assert.equal(initialConsumed.code, "first-load-token");
      assert.equal(replacedUrls[0], "/lab?tab=bridge");
      assert.equal(mockLocation.hash, "");
      assert.ok(!mockLocation.search.includes("invite"));

      // Re-running after strip is a no-op
      const afterStrip = inviteUrl.consumeAndStripWindowInvite();
      assert.equal(afterStrip.found, false);
      assert.equal(replacedUrls.length, 1);

      // Path B: same-document hashchange arriving on already-open /lab
      mockLocation.hash = "#invite=hashchange-token";
      const hashChangeConsumed = inviteUrl.consumeAndStripWindowInvite();
      assert.equal(hashChangeConsumed.found, true);
      assert.equal(hashChangeConsumed.source, "hash");
      assert.equal(hashChangeConsumed.code, "hashchange-token");
      assert.equal(replacedUrls[1], "/lab?tab=bridge");
      assert.equal(mockLocation.hash, "");
    } finally {
      if (prevWindowDescriptor) {
        Object.defineProperty(globalThis, "window", prevWindowDescriptor);
      } else {
        delete (globalThis as { window?: unknown }).window;
      }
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
    assert.equal(
      authedStatusRes.headers.get("x-robots-tag"),
      "noindex, nofollow"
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
    // 2b. Rate-limiter bounded FIFO eviction & client IP extraction priority
    // =========================================================================
    labAuth.resetLabAuthLimiterForTests();
    const burstNow = 1_800_000_000_000;
    const totalBurstIps = labAuth.LAB_MAX_TRACKED_IPS + 50;
    for (let i = 0; i < totalBurstIps; i += 1) {
      labAuth.recordLabAuthFailure(`203.0.113.${i}`, burstNow);
    }
    assert.ok(
      labAuth.getLabAuthLimiterSizeForTests() <= labAuth.LAB_MAX_TRACKED_IPS,
      `Expected bounded bucket map <= ${labAuth.LAB_MAX_TRACKED_IPS}, got ${labAuth.getLabAuthLimiterSizeForTests()}`
    );
    // Oldest IP (ip 0) should have been evicted FIFO (full 5 attempts remaining)
    const evictedCheck = labAuth.checkLabAuthAttemptAllowed("203.0.113.0", burstNow);
    assert.equal(evictedCheck.allowed, true);
    assert.equal(evictedCheck.remainingAttempts, 5);
    // Newest IP should still have 1 recorded failure (4 attempts remaining)
    const newestCheck = labAuth.checkLabAuthAttemptAllowed(
      `203.0.113.${totalBurstIps - 1}`,
      burstNow
    );
    assert.equal(newestCheck.allowed, true);
    assert.equal(newestCheck.remainingAttempts, 4);
    labAuth.resetLabAuthLimiterForTests();

    // cf-connecting-ip strictly wins over x-real-ip and x-forwarded-for
    const ipPriorityReq = new Request("http://localhost:3000/api/lab/auth", {
      headers: {
        "cf-connecting-ip": "198.51.100.77",
        "x-real-ip": "192.0.2.1",
        "x-forwarded-for": "192.0.2.2, 192.0.2.3",
      },
    });
    assert.equal(rateLimit.extractClientIp(ipPriorityReq), "198.51.100.77");
    const ipFallbackReq = new Request("http://localhost:3000/api/lab/auth", {
      headers: {
        "x-real-ip": "192.0.2.1",
        "x-forwarded-for": "192.0.2.2, 192.0.2.3",
      },
    });
    assert.equal(rateLimit.extractClientIp(ipFallbackReq), "192.0.2.1");

    // =========================================================================
    // 2c. Timezone & Date Key Helpers (Asia/Shanghai default + ?date= override)
    // =========================================================================
    // 2026-12-25T16:30:00Z is 2026-12-26 00:30 in Asia/Shanghai (UTC+8)
    const midnightCst = new Date("2026-12-25T16:30:00.000Z");
    assert.equal(
      labDate.formatDateKeyInTimeZone(midnightCst, "UTC"),
      "2026-12-25"
    );
    assert.equal(
      labDate.formatDateKeyInTimeZone(midnightCst, labDate.DEFAULT_LAB_TIMEZONE),
      "2026-12-26"
    );
    assert.equal(
      labDate.isIsoOnDateKey(
        "2026-12-25T16:30:00.000Z",
        "2026-12-26",
        labDate.DEFAULT_LAB_TIMEZONE
      ),
      true
    );
    assert.equal(
      labDate.resolveLabDateKey("2026-12-20", midnightCst),
      "2026-12-20"
    );
    assert.equal(
      labDate.resolveLabDateKey("2026-02-31", midnightCst),
      "2026-12-26"
    );
    assert.equal(
      labDate.resolveLabDateKey("invalid", midnightCst),
      "2026-12-26"
    );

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

    // P2(c): Non-finite reps/lapses guard & MAX_INTERVAL_DAYS clamp (never > 3650)
    const nanGuarded = fsrs.computeNextFsrs(
      { reps: Number.NaN, lapses: Number.POSITIVE_INFINITY, stability: 10 },
      "good",
      t0
    );
    assert.equal(Number.isFinite(nanGuarded.reps), true);
    assert.equal(Number.isFinite(nanGuarded.lapses), true);
    assert.equal(nanGuarded.reps, 1);
    assert.equal(nanGuarded.lapses, 0);

    const maxPreview = fsrs.previewFsrsIntervals(
      {
        state: "review",
        reps: 20,
        lapses: 0,
        stability: 3650,
        difficulty: 1.5,
        lastReviewAt: "2016-12-26T00:00:00.000Z",
      },
      t0
    );
    assert.ok(maxPreview.hard.scheduledDays <= 3650);
    assert.ok(maxPreview.good.scheduledDays <= 3650);
    assert.ok(maxPreview.easy.scheduledDays <= 3650);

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
        scheduledDays: 3,
        reps: 1,
        lapses: 0,
        state: "review",
        lastReviewAt: "2026-12-26T00:00:00.000Z",
        nextReviewAt: "2026-12-29T00:00:00.000Z",
        note: "be reunited with sb",
      },
    ];

    const exported = compoundos.buildCompoundOsImportPayload(sampleCards, {
      deck: "CET-4 高频精选",
      exportedAt: "2026-12-26T12:00:00.000Z",
    });
    assert.equal(exported.schema, "compoundos.vocab.import.v1");
    assert.equal(exported.source, "cet4-studio-lab");
    assert.equal(exported.deck, "CET-4 高频精选");
    assert.equal(exported.cards.length, 1);
    // P1 #6: explicit options.deck overrides item.deck
    assert.equal(exported.cards[0].deck, "CET-4 高频精选");
    assert.equal(exported.cards[0].word, "reunited");
    assert.equal(exported.cards[0].phonetic, "/ˌriːjuːˈnaɪtɪd/");
    assert.equal(exported.cards[0].meaning, "v. 重聚；团圆");
    assert.ok(exported.cards[0].example.includes("reunited with its owner"));
    assert.deepEqual(exported.cards[0].audioTimestampMs, {
      startMs: 88650,
      endMs: 100150,
    });
    // P2(c): fsrs export includes lastReviewAt & scheduledDays
    assert.equal(exported.cards[0].fsrs?.scheduledDays, 3);
    assert.equal(exported.cards[0].fsrs?.lastReviewAt, "2026-12-26T00:00:00.000Z");

    // When options.deck is omitted, item.deck is preserved
    const exportedDefault = compoundos.buildCompoundOsImportPayload(sampleCards);
    assert.equal(exportedDefault.cards[0].deck, "CET-4 Lab");

    const compact = compoundos.buildCompoundOsCompactCards(
      sampleCards,
      "CET-4 高频精选"
    );
    assert.equal(compact[0].deck, "CET-4 高频精选");
    assert.deepEqual(Object.keys(compact[0]).sort(), [
      "deck",
      "example",
      "meaning",
      "phonetic",
      "word",
    ]);
    const compactFallback = compoundos.buildCompoundOsCompactCards(sampleCards);
    assert.equal(compactFallback[0].deck, "CET-4 Lab");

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
      dateKey: "2026-12-26",
      seed: 0,
      count: 5,
    });
    assert.equal(reading.dateKey, "2026-12-26");
    assert.ok(reading.items.length >= 3);
    assert.ok(reading.items.some((s) => s.zh.trim().length > 0));

    // P2(b): Invalid paperId & out-of-range endMs rejected with 400
    const badPaperRes = await cardsRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "POST",
        cookie: cookieHeader,
        body: {
          expression: "testword",
          sentenceEn: "A test sentence.",
          paperId: "../etc/passwd",
        },
      })
    );
    assert.equal(badPaperRes.status, 400);

    const badMsRes = await cardsRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "POST",
        cookie: cookieHeader,
        body: {
          expression: "testword",
          sentenceEn: "A test sentence.",
          paperId: "cet4-2025-12-1",
          startMs: 0,
          endMs: 99_999_999,
        },
      })
    );
    assert.equal(badMsRes.status, 400);

    // Create -> Explicit empty-string upsert clear -> Patch validation & 409 conflict -> Rate -> Date list -> Delete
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
      item: { id: number; expression: string; reps: number; note: string; meaning: string };
    };
    assert.ok(created.item.id > 0);
    assert.equal(created.item.reps, 0);
    assert.equal(created.item.note, "test note");

    // P2(b): Upsert with explicit note: "" clears note, while omitted meaning preserves meaning
    const clearNoteRes = await cardsRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "POST",
        cookie: cookieHeader,
        body: {
          expression: warmup.items[0].targetWord,
          sentenceEn: warmup.items[0].en,
          paperId: warmup.items[0].paperId,
          sentenceId: warmup.items[0].sentenceId,
          note: "",
        },
      })
    );
    assert.equal(clearNoteRes.status, 201);
    const clearedNote = (await clearNoteRes.json()) as {
      item: { id: number; note: string; meaning: string };
    };
    assert.equal(clearedNote.item.id, created.item.id);
    assert.equal(clearedNote.item.note, "");
    assert.equal(clearedNote.item.meaning, created.item.meaning);

    // P2(b): Empty PATCH (only id) rejected with 400
    const emptyPatchRes = await cardsRoute.PATCH(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "PATCH",
        cookie: cookieHeader,
        body: { id: created.item.id },
      })
    );
    assert.equal(emptyPatchRes.status, 400);

    // P2(b): PATCH renaming expression to collide with existing card in same sentence returns 409
    const secondCardRes = await cardsRoute.POST(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "POST",
        cookie: cookieHeader,
        body: {
          expression: "altword",
          meaning: "备选词",
          sentenceEn: warmup.items[0].en,
          paperId: warmup.items[0].paperId,
          sentenceId: warmup.items[0].sentenceId,
        },
      })
    );
    assert.equal(secondCardRes.status, 201);
    const secondCard = (await secondCardRes.json()) as { item: { id: number } };

    const conflictPatchRes = await cardsRoute.PATCH(
      makeSameOriginRequest("http://localhost:3000/api/lab/cards", {
        method: "PATCH",
        cookie: cookieHeader,
        body: { id: secondCard.item.id, expression: warmup.items[0].targetWord },
      })
    );
    assert.equal(conflictPatchRes.status, 409);

    // Clean up secondCard
    await cardsRoute.DELETE(
      makeSameOriginRequest(
        `http://localhost:3000/api/lab/cards?id=${secondCard.item.id}`,
        { method: "DELETE", cookie: cookieHeader }
      )
    );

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
      makeSameOriginRequest("http://localhost:3000/api/lab/cards?date=2099-01-01", {
        cookie: cookieHeader,
      })
    );
    assert.equal(listRes.status, 200);
    assert.equal(listRes.headers.get("x-robots-tag"), "noindex, nofollow");
    const listed = (await listRes.json()) as {
      items: Array<{ id: number }>;
      summary: { total: number; todayCount: number; dateKey: string };
    };
    assert.equal(listed.summary.total, 1);
    assert.equal(listed.summary.dateKey, "2099-01-01");
    assert.equal(listed.summary.todayCount, 0);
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
