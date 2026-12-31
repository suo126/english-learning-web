import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildServer5xxInfo,
  buildServerSentryOptions,
  createObservedFetch,
  normalizeRoutePath,
  resolveServerSentryDsn,
  sanitizeServerSentryEvent,
  scrubSensitiveText,
  shouldCaptureServerStatus,
  stripUrlQueryAndHash,
  type Server5xxInfo,
  type ServerSentryEventLike,
} from "../src/lib/observability-server";
import {
  getAudioAvailabilityBanner,
  getPracticeNotice,
} from "../src/lib/papers/library-clarity";

const ROOT = process.cwd();

describe("A. resolveServerSentryDsn & no hardcoded DSN", () => {
  it("returns null for missing, empty, whitespace, or non-string SENTRY_DSN", () => {
    assert.equal(resolveServerSentryDsn(undefined), null);
    assert.equal(resolveServerSentryDsn(null), null);
    assert.equal(resolveServerSentryDsn({}), null);
    assert.equal(resolveServerSentryDsn({ SENTRY_DSN: "" }), null);
    assert.equal(resolveServerSentryDsn({ SENTRY_DSN: "   \t\n " }), null);
    assert.equal(resolveServerSentryDsn({ SENTRY_DSN: 12345 }), null);
    assert.equal(resolveServerSentryDsn({ SENTRY_DSN: true }), null);
  });

  it("trims and returns valid SENTRY_DSN", () => {
    assert.equal(
      resolveServerSentryDsn({
        SENTRY_DSN: "  https://public@o1.example.invalid/42  ",
      }),
      "https://public@o1.example.invalid/42",
    );
  });

  it("never falls back to NEXT_PUBLIC_SENTRY_DSN", () => {
    assert.equal(
      resolveServerSentryDsn({ NEXT_PUBLIC_SENTRY_DSN: "https://x@y/1" }),
      null,
    );
  });

  it("has no hardcoded Sentry ingest DSN in server observability source files", () => {
    const helperSrc = readFileSync(
      path.join(ROOT, "src/lib/observability-server.ts"),
      "utf8",
    );
    const workerSrc = readFileSync(path.join(ROOT, "worker.mjs"), "utf8");
    assert.equal(helperSrc.includes("ingest.us.sentry.io"), false);
    assert.equal(workerSrc.includes("ingest.us.sentry.io"), false);
  });
});

describe("B. buildServerSentryOptions", () => {
  it("disables SDK completely with tracesSampleRate 0 when DSN is missing", () => {
    const opts = buildServerSentryOptions({});
    assert.equal(opts.enabled, false);
    assert.equal(opts.dsn, undefined);
    assert.equal(opts.tracesSampleRate, 0);
    assert.equal(typeof opts.beforeSend, "function");
  });

  it("enables lightweight error-only options when DSN is set", () => {
    const dsn = "https://public@o1.example.invalid/42";
    const opts = buildServerSentryOptions({ SENTRY_DSN: dsn });
    assert.equal(opts.enabled, true);
    assert.equal(opts.dsn, dsn);
    assert.equal(opts.environment, "production");
    assert.equal(opts.tracesSampleRate, 0);
    assert.equal(opts.maxBreadcrumbs, 10);
    assert.equal(typeof opts.beforeSend, "function");
    assert.deepEqual(opts.dataCollection, {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
    assert.equal("replaysSessionSampleRate" in opts, false);
    assert.equal("replaysOnErrorSampleRate" in opts, false);
  });
});

describe("C. shouldCaptureServerStatus", () => {
  it("returns true only for integer 500-599 statuses", () => {
    for (const s of [500, 501, 502, 503, 504, 599]) {
      assert.equal(shouldCaptureServerStatus(s), true, `expected true for ${s}`);
    }
    for (const s of [200, 204, 301, 304, 400, 401, 403, 404, 429, 499, 600, 500.5, Number.NaN]) {
      assert.equal(shouldCaptureServerStatus(s), false, `expected false for ${s}`);
    }
  });
});

describe("D. sanitizeServerSentryEvent & text/URL scrubbing", () => {
  it("strips query and hash from URLs and free text", () => {
    assert.equal(
      stripUrlQueryAndHash(
        "https://cet4.suobai.dpdns.org/lab?invite=INV&code=C#invite=H",
      ),
      "https://cet4.suobai.dpdns.org/lab",
    );
    assert.equal(stripUrlQueryAndHash("/api/papers/x?v=1#frag"), "/api/papers/x");
    assert.equal(
      scrubSensitiveText("failed on /api/papers/x?token=MSG_SECRET#invite=MSG_HASH"),
      "failed on /api/papers/x",
    );
    assert.equal(
      scrubSensitiveText("dangling fragment #invite=RAW_INV and #token=RAW_TOK"),
      "dangling fragment  and ",
    );
  });

  it("scrubs all sensitive fields while preserving safe metadata", () => {
    const dirty: ServerSentryEventLike = {
      request: {
        method: "POST",
        url: "https://cet4.suobai.dpdns.org/lab?invite=INV_SECRET&code=CODE_SECRET&token=TOK_SECRET#invite=HASH_SECRET",
        headers: {
          cookie: "cet4_session=SESS_SECRET",
          "set-cookie": "a=b",
          authorization: "Bearer AUTH_SECRET",
          "x-compound-lab-code": "LABCODE_SECRET",
          "user-agent": "UA",
        },
        cookies: { cet4_session: "COOKIE_OBJ_SECRET" },
        data: JSON.stringify({ password: "PW_SECRET" }),
        query_string: "invite=INV_SECRET",
        fragment: "invite=HASH_SECRET",
        env: { SECRET_ENV: "ENV_SECRET" },
      },
      user: {
        id: "user-123",
        email: "USER_EMAIL_SECRET@example.com",
      },
      message: "failed on /api/papers/x?token=MSG_SECRET#invite=MSG_HASH",
      exception: {
        values: [
          {
            type: "Error",
            value: "crash at https://cet4.suobai.dpdns.org/lab?code=EXC_SECRET#code=EXC_HASH",
          },
        ],
      },
      breadcrumbs: [
        {
          message: "GET /lab?code=BC_SECRET",
          data: {
            url: "https://x/lab?invite=BC_INV",
            "url.query": "invite=BC_INV2",
            headers: { cookie: "BC_COOKIE" },
            ok: 1,
          },
        },
      ],
      extra: {
        keep: "fine",
        token: "EX_SECRET",
        nested: {
          invite: "EX_INV",
          note: "see /a?token=EX_TOK",
          keep: "fine",
        },
      },
      contexts: {
        runtime: {
          name: "cloudflare-workers",
          secret: "CTX_SECRET",
          note: "req /api/x?code=CTX_CODE",
        },
        lab: {
          pin: "LAB_PIN_SECRET",
        },
      },
    };

    const scrubbed = sanitizeServerSentryEvent(dirty);
    const serialized = JSON.stringify(scrubbed);

    const forbidden = [
      "INV_SECRET",
      "CODE_SECRET",
      "TOK_SECRET",
      "HASH_SECRET",
      "SESS_SECRET",
      "AUTH_SECRET",
      "LABCODE_SECRET",
      "COOKIE_OBJ_SECRET",
      "PW_SECRET",
      "ENV_SECRET",
      "USER_EMAIL_SECRET",
      "MSG_SECRET",
      "MSG_HASH",
      "EXC_SECRET",
      "EXC_HASH",
      "BC_SECRET",
      "BC_INV",
      "BC_INV2",
      "BC_COOKIE",
      "EX_SECRET",
      "EX_INV",
      "EX_TOK",
      "CTX_SECRET",
      "CTX_CODE",
      "LAB_PIN_SECRET",
      "x-compound-lab-code",
    ];
    for (const secret of forbidden) {
      assert.equal(
        serialized.includes(secret),
        false,
        `scrubbed event leaked sensitive string: ${secret}`,
      );
    }

    assert.equal(scrubbed.request?.url, "https://cet4.suobai.dpdns.org/lab");
    assert.equal(scrubbed.request?.method, "POST");
    assert.equal(scrubbed.request?.headers, undefined);
    assert.equal(scrubbed.request?.cookies, undefined);
    assert.equal(scrubbed.request?.data, undefined);
    assert.equal(scrubbed.request?.query_string, undefined);
    assert.equal(scrubbed.request?.fragment, undefined);
    assert.equal(scrubbed.request?.env, undefined);
    assert.equal(scrubbed.user, undefined);

    assert.equal(scrubbed.extra?.keep, "fine");
    assert.equal(
      (scrubbed.extra?.nested as Record<string, unknown>)?.keep,
      "fine",
    );
    assert.equal(
      (scrubbed.extra?.nested as Record<string, unknown>)?.note,
      "see /a",
    );
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.ok, 1);
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.url, "https://x/lab");
    assert.equal(
      (scrubbed.contexts?.runtime as Record<string, unknown>)?.name,
      "cloudflare-workers",
    );
  });

  it("safely handles empty events and events without request without throwing", () => {
    const empty = sanitizeServerSentryEvent({});
    assert.deepEqual(empty, {});
    const minimal = sanitizeServerSentryEvent({ message: "plain error" });
    assert.equal(minimal.message, "plain error");
  });
});

describe("E. buildServer5xxInfo & normalizeRoutePath", () => {
  it("returns null for 4xx/2xx/3xx statuses", () => {
    assert.equal(
      buildServer5xxInfo(401, "GET", "https://cet4.suobai.dpdns.org/lab"),
      null,
    );
    assert.equal(
      buildServer5xxInfo(404, "GET", "https://cet4.suobai.dpdns.org/nope"),
      null,
    );
    assert.equal(
      buildServer5xxInfo(200, "GET", "https://cet4.suobai.dpdns.org/"),
      null,
    );
  });

  it("normalizes dynamic segments and strips query strings for 5xx info", () => {
    assert.equal(
      normalizeRoutePath("/api/papers/cet4-2025-12-3"),
      "/api/papers/:id",
    );
    assert.equal(normalizeRoutePath("/practice/sample-cet4"), "/practice/:id");
    assert.equal(normalizeRoutePath("/api/items/98765"), "/api/items/:id");
    assert.equal(
      normalizeRoutePath("/api/hash/deadbeef0123"),
      "/api/hash/:id",
    );
    assert.equal(normalizeRoutePath("/api/papers/catalog"), "/api/papers/catalog");

    const infoA = buildServer5xxInfo(
      500,
      "get",
      "https://cet4.suobai.dpdns.org/api/papers/cet4-2025-12-3?invite=X",
    );
    const infoB = buildServer5xxInfo(
      500,
      "GET",
      "https://cet4.suobai.dpdns.org/api/papers/cet4-2024-06-1?token=Y",
    );

    assert.ok(infoA);
    assert.ok(infoB);
    assert.equal(infoA.path, "/api/papers/cet4-2025-12-3");
    assert.equal(infoA.route, "/api/papers/:id");
    assert.equal(infoA.message, "HTTP 500 on GET /api/papers/cet4-2025-12-3");
    assert.equal(infoA.message.includes("invite"), false);
    assert.deepEqual(infoA.tags, {
      http_status: "500",
      http_method: "GET",
      route: "/api/papers/:id",
    });
    assert.deepEqual(infoA.fingerprint, [
      "server-5xx",
      "500",
      "GET",
      "/api/papers/:id",
    ]);
    assert.deepEqual(infoA.fingerprint, infoB.fingerprint);
  });
});

describe("F. createObservedFetch", () => {
  it("ignores 2xx/3xx/4xx and reports 5xx once per response", async () => {
    const reported: Server5xxInfo[] = [];

    for (const status of [200, 301, 401, 404, 429]) {
      const wrapped = createObservedFetch(
        async () => new Response("ok", { status }),
        (info) => reported.push(info),
      );
      const res = await wrapped(
        new Request("https://cet4.suobai.dpdns.org/api/papers/catalog"),
        {},
        {},
      );
      assert.equal(res.status, status);
    }
    assert.equal(reported.length, 0);

    for (const status of [500, 503]) {
      const orig = new Response("err", { status });
      const wrapped = createObservedFetch(
        async () => orig,
        (info) => reported.push(info),
      );
      const res = await wrapped(
        new Request(
          "https://cet4.suobai.dpdns.org/api/papers/cet4-2025-12-3?token=SECRET",
        ),
        {},
        {},
      );
      assert.equal(res, orig);
    }
    assert.equal(reported.length, 2);
    assert.equal(reported[0].status, 500);
    assert.equal(reported[0].tags.http_status, "500");
    assert.equal(reported[0].message.includes("SECRET"), false);
    assert.equal(reported[1].status, 503);
    assert.equal(reported[1].tags.http_status, "503");
  });

  it("rethrows unhandled exceptions without calling report", async () => {
    let reportCalls = 0;
    const boom = new Error("unhandled worker crash");
    const wrapped = createObservedFetch(
      async () => {
        throw boom;
      },
      () => {
        reportCalls += 1;
      },
    );

    await assert.rejects(
      () => wrapped(new Request("https://cet4.suobai.dpdns.org/"), {}, {}),
      (err) => err === boom,
    );
    assert.equal(reportCalls, 0);
  });

  it("swallows report errors and still returns the original response", async () => {
    const orig = new Response("boom", { status: 502 });
    const wrapped = createObservedFetch(
      async () => orig,
      () => {
        throw new Error("sentry transport failed");
      },
    );

    const res = await wrapped(
      new Request("https://cet4.suobai.dpdns.org/api/papers/sample-cet4"),
      {},
      {},
    );
    assert.equal(res, orig);
  });

  it("does not report 5xx when isEnabled returns false", async () => {
    let reportCalls = 0;
    const wrapped = createObservedFetch(
      async () => new Response("err", { status: 500 }),
      () => {
        reportCalls += 1;
      },
      (env) => resolveServerSentryDsn(env) !== null,
    );

    const res = await wrapped(
      new Request("https://cet4.suobai.dpdns.org/api/papers/sample-cet4"),
      {},
      {},
    );
    assert.equal(res.status, 500);
    assert.equal(reportCalls, 0);
  });
});

describe("G. worker.mjs wiring & no-DSN zero-network guarantees", () => {
  it("gates 5xx reporting on resolveServerSentryDsn and preserves DO re-exports", () => {
    const workerSrc = readFileSync(path.join(ROOT, "worker.mjs"), "utf8");
    assert.ok(workerSrc.includes("resolveServerSentryDsn"));
    assert.ok(workerSrc.includes("Sentry.withSentry("));
    assert.ok(workerSrc.includes("DOQueueHandler"));
    assert.ok(workerSrc.includes("DOShardedTagCache"));
    assert.ok(workerSrc.includes("BucketCachePurge"));
    assert.equal(workerSrc.includes("ingest.us.sentry.io"), false);
  });
});

describe("H. no-listening notice deduplication & accurate copy", () => {
  it("returns accurate top practice notices for reading_only variants", () => {
    const noListeningOnly = getPracticeNotice({
      completeness: "reading_only",
      missingParts: ["listening"],
    });
    assert.ok(noListeningOnly);
    assert.ok(noListeningOnly.includes("阅读"));
    assert.ok(noListeningOnly.includes("写作"));
    assert.ok(noListeningOnly.includes("翻译"));
    assert.equal(noListeningOnly.includes("只能测阅读"), false);

    assert.equal(
      getPracticeNotice({
        completeness: "reading_only",
        missingParts: ["listening", "writing", "translation"],
      }),
      "本套暂无听力和写作翻译，阅读可正常练习。",
    );
  });

  it("controls workspace audio availability banner via getAudioAvailabilityBanner", () => {
    assert.equal(
      getAudioAvailabilityBanner({
        hasListeningUnits: false,
        resolvedAudioStatus: "missing",
      }),
      null,
    );
    assert.equal(
      getAudioAvailabilityBanner({
        hasListeningUnits: false,
        resolvedAudioStatus: "disabled",
      }),
      null,
    );
    assert.equal(
      getAudioAvailabilityBanner({
        hasListeningUnits: true,
        resolvedAudioStatus: "missing",
      }),
      "missing",
    );
    assert.equal(
      getAudioAvailabilityBanner({
        hasListeningUnits: true,
        resolvedAudioStatus: "disabled",
      }),
      "disabled",
    );
    assert.equal(
      getAudioAvailabilityBanner({
        hasListeningUnits: true,
        resolvedAudioStatus: "ok",
      }),
      null,
    );
  });

  it("removes duplicated/contradictory reading-only copy from PracticeWorkspace while keeping transcript button and PracticePaperClient aside", () => {
    const workspaceSrc = readFileSync(
      path.join(ROOT, "src/components/practice/PracticeWorkspace.tsx"),
      "utf8",
    );
    assert.equal(workspaceSrc.includes("本卷无听力，只能测阅读"), false);
    assert.equal(workspaceSrc.includes("只能测阅读（约 40 分钟）"), false);
    assert.equal(workspaceSrc.includes("确认进入只测阅读模式"), false);
    assert.ok(workspaceSrc.includes("查看听力原文"));

    const clientSrc = readFileSync(
      path.join(ROOT, "src/components/practice/PracticePaperClient.tsx"),
      "utf8",
    );
    assert.ok(clientSrc.includes("getPracticeNotice"));
    assert.ok(clientSrc.includes("<aside"));
    assert.ok(clientSrc.includes('role="status"'));
  });
});
