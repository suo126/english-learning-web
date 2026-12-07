/**
 * Regression check for the word lookup pipeline.
 *
 * Reproduces the production failure mode: the English dictionary has no entry
 * for a possessive token (`student’s`), the online Chinese gloss source is
 * unreachable, and the old code returned an empty result. Verifies that the
 * popover now resolves inflections, falls back to the online Chinese source,
 * uses the bundled glossary when every network source is down, distinguishes
 * "not found" from "upstream unavailable", and caches positive results.
 *
 * Run: pnpm check:dict
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

type MockRoute = (url: string) => Response | Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function installFetch(handler: MockRoute) {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push(url);
    return handler(url);
  }) as typeof fetch;
  return calls;
}

const DICT_ENTRY = [
  {
    word: "student",
    phonetic: "/ˈstjuːdənt/",
    phonetics: [{ text: "/ˈstjuːdənt/" }],
    meanings: [
      {
        partOfSpeech: "noun",
        definitions: [{ definition: "A person who studies at a school." }],
      },
    ],
  },
];

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cet4-dict-"));
  process.env.CET4_DB_PATH = path.join(tmpDir, "test.db");

  try {
    const { lookupWord, normalizeWord, wordCandidates } = await import(
      "../src/lib/dict/service"
    );

    // 1) Token normalization folds typographic apostrophes.
    assert.equal(normalizeWord("Student’s"), "student's");
    assert.equal(normalizeWord("“Hello!”"), "hello");
    assert.equal(normalizeWord("don’t"), "don't");
    assert.equal(normalizeWord("—well—"), "well");
    assert.ok(wordCandidates("student's").includes("student"));
    assert.ok(wordCandidates("studies").includes("study"));
    assert.ok(wordCandidates("stopped").includes("stop"));
    assert.ok(wordCandidates("running").includes("run"));
    assert.ok(wordCandidates("students'").includes("student"));

    // 2) Possessive resolves to its base form when the exact token is missing.
    installFetch((url) => {
      const parsed = new URL(url);
      if (parsed.hostname === "api.dictionaryapi.dev") {
        const target = decodeURIComponent(parsed.pathname.split("/").pop() ?? "");
        if (target === "student's") return jsonResponse({ title: "Not found" }, 404);
        if (target === "student") return jsonResponse(DICT_ENTRY);
        return jsonResponse({ title: "Not found" }, 404);
      }
      if (parsed.hostname === "dict.youdao.com") {
        const target = parsed.searchParams.get("q") ?? "";
        const entries =
          target === "student"
            ? [{ entry: "student", explain: "n. 学生；学者" }]
            : [];
        return jsonResponse({ data: { entries } });
      }
      if (parsed.hostname === "api.mymemory.translated.net") {
        return jsonResponse({ responseData: { translatedText: "" } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const possessive = await lookupWord("Student’s");
    assert.ok(possessive, "lookup should return a result");
    assert.equal(possessive.word, "student's");
    assert.equal(possessive.status, "ok");
    assert.equal(possessive.matchedWord, "student");
    assert.equal(possessive.meanings.length, 1);
    assert.match(possessive.zhSummary, /学生/);
    assert.equal(possessive.fromCache, false);

    // 3) Positive results are cached; a second click works with no network.
    const cachedCalls = installFetch(() => {
      throw new Error("network should not be used for a cached word");
    });
    const cached = await lookupWord("student’s");
    assert.ok(cached);
    assert.equal(cached.fromCache, true);
    assert.equal(cached.status, "ok");
    assert.match(cached.zhSummary, /学生/);
    assert.equal(cachedCalls.length, 0);

    // 4) Total network outage falls back to the bundled offline glossary.
    installFetch(() => {
      throw new Error("offline");
    });
    const offline = await lookupWord("student");
    assert.ok(offline);
    assert.equal(offline.status, "ok");
    assert.equal(offline.offlineFallback, true);
    assert.match(offline.zhSummary, /学生/);
    assert.match(offline.source, /offline-glossary/);

    // 5) "Not found" is distinct from "upstream unavailable" and is not cached.
    installFetch((url) => {
      const parsed = new URL(url);
      if (parsed.hostname === "api.dictionaryapi.dev") {
        return jsonResponse({ title: "Not found" }, 404);
      }
      if (parsed.hostname === "dict.youdao.com") {
        return jsonResponse({ data: { entries: [] } });
      }
      return jsonResponse({ responseData: { translatedText: "" } });
    });
    const missing = await lookupWord("zzzqx");
    assert.ok(missing);
    assert.equal(missing.status, "not-found");
    assert.equal(missing.meanings.length, 0);
    assert.equal(missing.zhSummary, "");

    // A later outage for the same word must be reported as an outage, proving
    // the miss was not cached as a permanent empty result.
    installFetch(() => {
      throw new Error("offline");
    });
    const missingAgain = await lookupWord("zzzqx");
    assert.ok(missingAgain);
    assert.equal(missingAgain.status, "upstream-error");

    console.log("dict lookup regression check passed");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
