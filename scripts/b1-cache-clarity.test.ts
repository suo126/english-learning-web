import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { putEdgeCache } from "../src/lib/http/edge-cache";
import {
  buildPaperCacheHeaders,
  buildVersionedPaperCacheUrl,
  CATALOG_CACHE_CONTROL,
  IMMUTABLE_CACHE_CONTROL,
  isCurrentPaperVersion,
  matchesIfNoneMatch,
  paperEtag,
  SHORT_CACHE_CONTROL,
} from "../src/lib/http/paper-cache";
import {
  getCompletenessToggleState,
  getPaperCompletenessBadge,
  getPracticeNotice,
  sortPapersForLibrary,
} from "../src/lib/papers/library-clarity";
import {
  getManifestEntryById,
  listVisibleManifestEntries,
} from "../src/lib/papers/manifest";
import {
  computePaperVersion,
  PAPER_VERSION_RE,
  toShortVersion,
} from "../src/lib/papers/version";
import { GET as getPapersList } from "../src/app/api/papers/route";
import { GET as getPapersCatalog } from "../src/app/api/papers/catalog/route";
import { GET as getPaperDetail } from "../src/app/api/papers/[paperId]/route";

describe("paper version pure functions", () => {
  it("produces deterministic 12-char lowercase hex versions", () => {
    const v1 = computePaperVersion({
      contentHash: "0123456789abcdef",
      translationRaw: '{"version":1}',
    });
    const v2 = computePaperVersion({
      contentHash: "0123456789abcdef",
      translationRaw: '{"version":1}',
    });
    assert.equal(v1, v2);
    assert.match(v1, PAPER_VERSION_RE);
    assert.equal(v1.length, 12);
  });

  it("changes version when translationRaw or contentHash changes", () => {
    const withoutTrans = computePaperVersion({
      contentHash: "aaaa1111bbbb2222",
      translationRaw: "",
    });
    const withTransA = computePaperVersion({
      contentHash: "aaaa1111bbbb2222",
      translationRaw: '{"sentences":{"s1":"你好"}}',
    });
    const withTransB = computePaperVersion({
      contentHash: "aaaa1111bbbb2222",
      translationRaw: '{"sentences":{"s1":"您好"}}',
    });
    const otherHash = computePaperVersion({
      contentHash: "cccc3333dddd4444",
      translationRaw: '{"sentences":{"s1":"你好"}}',
    });

    assert.notEqual(withoutTrans, withTransA);
    assert.notEqual(withTransA, withTransB);
    assert.notEqual(withTransA, otherHash);
  });

  it("normalizes hashes via toShortVersion", () => {
    assert.equal(toShortVersion("  ABCDEF0123456789  "), "abcdef012345");
  });
});

describe("paper-cache pure functions", () => {
  it("validates current version strictly", () => {
    const current = "a1b2c3d4e5f6";
    assert.equal(isCurrentPaperVersion(current, current), true);
    assert.equal(isCurrentPaperVersion("000000000000", current), false);
    assert.equal(isCurrentPaperVersion(null, current), false);
    assert.equal(isCurrentPaperVersion(undefined, current), false);
    assert.equal(isCurrentPaperVersion("", current), false);
    assert.equal(isCurrentPaperVersion("A1B2C3D4E5F6", current), false);
    assert.equal(isCurrentPaperVersion("not-a-hex-ver", "not-a-hex-ver"), false);
  });

  it("builds immutable and short cache headers properly", () => {
    const imm = buildPaperCacheHeaders("a1b2c3d4e5f6", { immutable: true });
    assert.equal(imm["Cache-Control"], IMMUTABLE_CACHE_CONTROL);
    assert.equal(imm.ETag, '"a1b2c3d4e5f6"');

    const short = buildPaperCacheHeaders("a1b2c3d4e5f6", { immutable: false });
    assert.equal(short["Cache-Control"], SHORT_CACHE_CONTROL);
    assert.equal(short.ETag, '"a1b2c3d4e5f6"');
  });

  it("matches If-None-Match with strong, weak, comma-list, wildcard, and rejects mismatches", () => {
    const etag = paperEtag("a1b2c3d4e5f6");
    assert.equal(matchesIfNoneMatch('"a1b2c3d4e5f6"', etag), true);
    assert.equal(matchesIfNoneMatch('W/"a1b2c3d4e5f6"', etag), true);
    assert.equal(
      matchesIfNoneMatch('"000000000000", W/"a1b2c3d4e5f6", "ffffff000000"', etag),
      true
    );
    assert.equal(matchesIfNoneMatch("*", etag), true);
    assert.equal(matchesIfNoneMatch('"000000000000"', etag), false);
    assert.equal(matchesIfNoneMatch("a1b2c3d4e5f6", etag), false);
    assert.equal(matchesIfNoneMatch("", etag), false);
    assert.equal(matchesIfNoneMatch("   ", etag), false);
    assert.equal(matchesIfNoneMatch(null, etag), false);
    assert.equal(matchesIfNoneMatch(undefined, etag), false);
  });

  it("builds normalized versioned cache URL", () => {
    const url = buildVersionedPaperCacheUrl(
      "https://cet4.example.com",
      "sample-cet4",
      "a1b2c3d4e5f6"
    );
    assert.equal(
      url,
      "https://cet4.example.com/api/papers/sample-cet4?v=a1b2c3d4e5f6"
    );
  });
});

describe("API route handlers integration", () => {
  it("GET /api/papers/sample-cet4 handles bare, 304, versioned immutable, stale v, and 404", async () => {
    const entry = getManifestEntryById("sample-cet4");
    assert.ok(entry, "sample-cet4 manifest entry must exist");
    assert.match(entry.version, PAPER_VERSION_RE);

    // 1. Bare request -> 200 + short cache + ETag
    const bareRes = await getPaperDetail(
      new Request("https://cet4.local/api/papers/sample-cet4"),
      { params: Promise.resolve({ paperId: "sample-cet4" }) }
    );
    assert.equal(bareRes.status, 200);
    assert.equal(bareRes.headers.get("cache-control"), SHORT_CACHE_CONTROL);
    const etag = bareRes.headers.get("etag");
    assert.equal(etag, paperEtag(entry.version));
    const bareJson = (await bareRes.json()) as {
      paper: { id: string };
      translations: { status: string };
      audio: { status: string };
    };
    assert.equal(bareJson.paper.id, "sample-cet4");
    assert.ok(typeof bareJson.translations.status === "string");
    assert.ok(typeof bareJson.audio.status === "string");

    // 2. Bare request with matching If-None-Match -> 304 empty body + ETag
    const notModRes = await getPaperDetail(
      new Request("https://cet4.local/api/papers/sample-cet4", {
        headers: { "If-None-Match": etag! },
      }),
      { params: Promise.resolve({ paperId: "sample-cet4" }) }
    );
    assert.equal(notModRes.status, 304);
    assert.equal(await notModRes.text(), "");
    assert.equal(notModRes.headers.get("etag"), etag);
    assert.equal(notModRes.headers.get("cache-control"), SHORT_CACHE_CONTROL);

    // 3. Versioned request with current v -> 200 + immutable
    const immRes = await getPaperDetail(
      new Request(
        `https://cet4.local/api/papers/sample-cet4?v=${entry.version}`
      ),
      { params: Promise.resolve({ paperId: "sample-cet4" }) }
    );
    assert.equal(immRes.status, 200);
    assert.equal(immRes.headers.get("cache-control"), IMMUTABLE_CACHE_CONTROL);
    assert.equal(immRes.headers.get("etag"), etag);

    // 4. Stale / fake v -> 200 + short cache (never immutable)
    const staleRes = await getPaperDetail(
      new Request("https://cet4.local/api/papers/sample-cet4?v=000000000000"),
      { params: Promise.resolve({ paperId: "sample-cet4" }) }
    );
    assert.equal(staleRes.status, 200);
    assert.equal(staleRes.headers.get("cache-control"), SHORT_CACHE_CONTROL);
    assert.notEqual(
      staleRes.headers.get("cache-control"),
      IMMUTABLE_CACHE_CONTROL
    );

    // 5. Missing paper -> 404
    const notFoundRes = await getPaperDetail(
      new Request("https://cet4.local/api/papers/nonexistent-paper-xyz"),
      { params: Promise.resolve({ paperId: "nonexistent-paper-xyz" }) }
    );
    assert.equal(notFoundRes.status, 404);
  });

  it("GET /api/papers/[paperId] integrates cleanly with Cloudflare caches.default and tolerates absent caches", async () => {
    const entry = getManifestEntryById("sample-cet4");
    assert.ok(entry);

    const store = new Map<string, Response>();
    let matchCalls = 0;
    let putCalls = 0;
    const putKeys: string[] = [];
    const putResponses: Response[] = [];

    const originalCaches = (globalThis as Record<string, unknown>).caches;
    try {
      (globalThis as Record<string, unknown>).caches = {
        default: {
          async match(req: Request | string) {
            matchCalls += 1;
            const key = typeof req === "string" ? req : req.url;
            const hit = store.get(key);
            return hit ? hit.clone() : undefined;
          },
          async put(req: Request | string, res: Response) {
            putCalls += 1;
            const key = typeof req === "string" ? req : req.url;
            putKeys.push(key);
            putResponses.push(res.clone());
            store.set(key, res.clone());
          },
        },
      };

      const url = `https://cet4.local/api/papers/sample-cet4?v=${entry.version}`;

      // First call: cache miss -> puts response keyed by URL containing ?v=
      const first = await getPaperDetail(new Request(url), {
        params: Promise.resolve({ paperId: "sample-cet4" }),
      });
      assert.equal(first.status, 200);
      assert.equal(first.headers.get("cache-control"), IMMUTABLE_CACHE_CONTROL);
      assert.equal(matchCalls, 1);
      assert.equal(putCalls, 1);
      assert.equal(putKeys.length, 1);
      assert.ok(
        putKeys[0].includes(`?v=${entry.version}`),
        `Expected cache key to include ?v=${entry.version}, got ${putKeys[0]}`
      );
      const cachedVary = putResponses[0].headers.get("vary");
      assert.equal(
        cachedVary,
        null,
        `Expected cached response Vary to be stripped, got ${cachedVary}`
      );

      // Second call: cache hit -> returns cached response without putting again
      const second = await getPaperDetail(new Request(url), {
        params: Promise.resolve({ paperId: "sample-cet4" }),
      });
      assert.equal(second.status, 200);
      assert.equal(
        second.headers.get("cache-control"),
        IMMUTABLE_CACHE_CONTROL
      );
      assert.equal(matchCalls, 2);
      assert.equal(putCalls, 1);
      const secondJson = (await second.json()) as { paper: { id: string } };
      assert.equal(secondJson.paper.id, "sample-cet4");

      // Without globalThis.caches -> should not throw
      delete (globalThis as Record<string, unknown>).caches;
      const noCacheRes = await getPaperDetail(new Request(url), {
        params: Promise.resolve({ paperId: "sample-cet4" }),
      });
      assert.equal(noCacheRes.status, 200);
      assert.equal(
        noCacheRes.headers.get("cache-control"),
        IMMUTABLE_CACHE_CONTROL
      );
    } finally {
      if (originalCaches === undefined) {
        delete (globalThis as Record<string, unknown>).caches;
      } else {
        (globalThis as Record<string, unknown>).caches = originalCaches;
      }
    }
  });

  it("putEdgeCache strips Next.js RSC Vary from the cached copy without mutating the caller response", async () => {
    const rscVary =
      "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch";
    let storedResponse: Response | null = null;
    const originalCaches = (globalThis as Record<string, unknown>).caches;
    try {
      (globalThis as Record<string, unknown>).caches = {
        default: {
          async match() {
            return undefined;
          },
          async put(_req: Request | string, res: Response) {
            storedResponse = res;
          },
        },
      };

      const callerRes = new Response(JSON.stringify({ ok: true, id: "sample-cet4" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": IMMUTABLE_CACHE_CONTROL,
          ETag: '"a1b2c3d4e5f6"',
          Vary: rscVary,
        },
      });

      await putEdgeCache(
        "https://cet4.local/api/papers/sample-cet4?v=a1b2c3d4e5f6",
        callerRes
      );

      // Caller response keeps its original Vary and readable body untouched
      assert.equal(callerRes.headers.get("vary"), rscVary);
      assert.equal(
        await callerRes.text(),
        JSON.stringify({ ok: true, id: "sample-cet4" })
      );

      // Cached copy strips Vary while preserving Cache-Control, ETag, Content-Type, and body
      assert.ok(storedResponse, "Expected fake cache put to receive a response");
      const cached = storedResponse as Response;
      assert.equal(cached.status, 200);
      assert.equal(cached.headers.get("vary"), null);
      assert.equal(cached.headers.get("cache-control"), IMMUTABLE_CACHE_CONTROL);
      assert.equal(cached.headers.get("etag"), '"a1b2c3d4e5f6"');
      assert.equal(cached.headers.get("content-type"), "application/json");
      assert.equal(
        await cached.text(),
        JSON.stringify({ ok: true, id: "sample-cet4" })
      );
    } finally {
      if (originalCaches === undefined) {
        delete (globalThis as Record<string, unknown>).caches;
      } else {
        (globalThis as Record<string, unknown>).caches = originalCaches;
      }
    }
  });

  it("GET /api/papers remains private no-store and returns stats + v per paper", async () => {
    const res = await getPapersList(new Request("https://cet4.local/api/papers"));
    assert.equal(res.status, 200);
    const cc = res.headers.get("cache-control") ?? "";
    assert.ok(cc.includes("private"), `Expected private in ${cc}`);
    assert.ok(cc.includes("no-store"), `Expected no-store in ${cc}`);

    const body = (await res.json()) as {
      papers: Array<{ id: string; v: string; stats: { attemptCount: number } }>;
    };
    assert.equal(body.papers.length, 38);
    for (const p of body.papers) {
      assert.match(p.v, PAPER_VERSION_RE);
      assert.ok(p.stats && typeof p.stats.attemptCount === "number");
    }
  });

  it("GET /api/papers/catalog is publicly cacheable, has 38 papers with v/version, and zero stats", async () => {
    const res = await getPapersCatalog(
      new Request("https://cet4.local/api/papers/catalog")
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), CATALOG_CACHE_CONTROL);
    assert.equal(res.headers.get("set-cookie"), null);
    const etag = res.headers.get("etag");
    assert.ok(etag && etag.startsWith('"') && etag.endsWith('"'));

    const rawText = await res.text();
    assert.equal(
      rawText.includes('"stats"'),
      false,
      "Catalog response must never include user stats"
    );

    const body = JSON.parse(rawText) as {
      generatedAt: string;
      papers: Array<{ id: string; v: string; version: string }>;
    };
    assert.ok(typeof body.generatedAt === "string");
    assert.equal(body.papers.length, 38);
    for (const p of body.papers) {
      assert.match(p.v, PAPER_VERSION_RE);
      assert.equal(p.v, p.version);
    }

    // Supports 304 via If-None-Match
    const res304 = await getPapersCatalog(
      new Request("https://cet4.local/api/papers/catalog", {
        headers: { "If-None-Match": etag },
      })
    );
    assert.equal(res304.status, 304);
    assert.equal(await res304.text(), "");
  });
});

describe("library-clarity pure functions", () => {
  it("sorts sample-cet4 first, then full papers newest-first, then incomplete papers newest-first", () => {
    const synthetic = [
      { id: "cet4-2025-12-1", completeness: "no_writing" as const, year: 2025, month: 12, setNumber: 1 },
      { id: "cet4-2023-06-2", completeness: "full" as const, year: 2023, month: 6, setNumber: 2 },
      { id: "cet4-2024-12-1", completeness: "full" as const, year: 2024, month: 12, setNumber: 1 },
      { id: "cet4-2023-06-1", completeness: "full" as const, year: 2023, month: 6, setNumber: 1 },
      { id: "cet4-2021-06-1", completeness: "reading_only" as const, year: 2021, month: 6, setNumber: 1 },
      { id: "sample-cet4", completeness: "full" as const, year: 2025, month: 1, setNumber: 1 },
    ];
    const snapshot = synthetic.map((p) => p.id);
    const sorted = sortPapersForLibrary(synthetic);

    assert.deepEqual(
      sorted.map((p) => p.id),
      [
        "sample-cet4",
        "cet4-2024-12-1",
        "cet4-2023-06-1",
        "cet4-2023-06-2",
        "cet4-2025-12-1",
        "cet4-2021-06-1",
      ]
    );
    // Input array is not mutated
    assert.deepEqual(
      synthetic.map((p) => p.id),
      snapshot
    );

    // Real manifest check: sample first, then all 12 other full papers, then 25 incomplete papers
    const realEntries = listVisibleManifestEntries();
    const sortedReal = sortPapersForLibrary(realEntries);
    assert.equal(sortedReal.length, 38);
    assert.equal(sortedReal[0].id, "sample-cet4");
    const fullCount = sortedReal.filter((p) => p.completeness === "full").length;
    assert.equal(fullCount, 13);
    assert.ok(
      sortedReal.slice(0, fullCount).every((p) => p.completeness === "full")
    );
    assert.ok(
      sortedReal.slice(fullCount).every((p) => p.completeness !== "full")
    );
  });

  it("maps completeness badges accurately including 缺听力·写译", () => {
    assert.equal(
      getPaperCompletenessBadge({ completeness: "full", missingParts: [] }).label,
      "全卷齐"
    );
    assert.equal(
      getPaperCompletenessBadge({
        completeness: "no_writing",
        missingParts: ["writing", "translation"],
      }).label,
      "缺写译"
    );
    assert.equal(
      getPaperCompletenessBadge({
        completeness: "reading_only",
        missingParts: ["listening"],
      }).label,
      "缺听力"
    );
    assert.equal(
      getPaperCompletenessBadge({
        completeness: "reading_only",
        missingParts: ["listening", "writing", "translation"],
      }).label,
      "缺听力·写译"
    );
    assert.equal(
      getPaperCompletenessBadge({
        completeness: "partial_audio",
        missingParts: [],
        missingAudioUnits: 2,
      }).label,
      "部分音频"
    );
    assert.equal(
      getPaperCompletenessBadge({
        completeness: "no_audio",
        missingParts: ["audio"],
      }).label,
      "缺音频"
    );
    assert.equal(
      getPaperCompletenessBadge({
        completeness: "skeleton",
        missingParts: ["listening", "writing", "translation"],
      }).label,
      "待补"
    );
  });

  it("generates all four practice notices and returns null for full papers", () => {
    assert.equal(
      getPracticeNotice({ completeness: "full", missingParts: [] }),
      null
    );
    assert.equal(
      getPracticeNotice({
        completeness: "no_writing",
        missingParts: ["writing", "translation"],
      }),
      "本套暂缺写作与翻译，听力和阅读可正常练习。"
    );
    assert.equal(
      getPracticeNotice({
        completeness: "reading_only",
        missingParts: ["listening", "writing", "translation"],
      }),
      "本套暂无听力和写作翻译，阅读可正常练习。"
    );
    assert.equal(
      getPracticeNotice({
        completeness: "reading_only",
        missingParts: ["listening"],
      }),
      "本套暂无听力音频，阅读、写作与翻译可正常练习。"
    );
    assert.equal(
      getPracticeNotice({
        completeness: "partial_audio",
        missingParts: [],
        missingAudioUnits: 3,
      }),
      "本套听力有 3 篇暂无音频，其余部分可正常练习。"
    );
  });

  it("highlights segmented toggle only for full/all and clears both on sub-type filters", () => {
    assert.deepEqual(getCompletenessToggleState("full"), {
      fullActive: true,
      allActive: false,
    });
    assert.deepEqual(getCompletenessToggleState("all"), {
      fullActive: false,
      allActive: true,
    });
    assert.deepEqual(getCompletenessToggleState("missing_subjective"), {
      fullActive: false,
      allActive: false,
    });
    assert.deepEqual(getCompletenessToggleState("reading_only"), {
      fullActive: false,
      allActive: false,
    });
    assert.deepEqual(getCompletenessToggleState("other_incomplete"), {
      fullActive: false,
      allActive: false,
    });
  });
});
