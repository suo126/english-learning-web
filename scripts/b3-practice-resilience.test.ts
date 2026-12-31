import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  buildDraftPayload,
  DRAFT_SAVED_AT_MAX_LEN,
  hasRestoredSubjectiveDraft,
  parseDraftPayload,
  shouldFlushOnVisibility,
} from "../src/lib/practice/draft-persist";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  assert.equal(clean.length, 6, `Expected 6-digit hex color, got ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("A. draft-persist pure functions", () => {
  it("buildDraftPayload attaches savedAt and merges sanitized listeningTimes", () => {
    const payload = buildDraftPayload({
      answers: { q1: "A", q2: "C" },
      eliminated: { q1: ["B", "D"] },
      flaggedQuestionIds: ["q2"],
      readingHighlights: { u1: ["tok:s1:0"] },
      writingText: "Education plays a pivotal role.",
      translationText: "Chinese tea has a long history.",
      elapsedSec: 128,
      listeningTimes: { "listening-sec-a-1": 42.5 },
    });

    assert.equal(typeof payload.savedAt, "string");
    assert.ok(payload.savedAt.length > 0);
    assert.ok(payload.savedAt.length <= DRAFT_SAVED_AT_MAX_LEN);
    assert.ok(!Number.isNaN(Date.parse(payload.savedAt)));
    assert.deepEqual(payload.listeningTimes, { "listening-sec-a-1": 42.5 });
    assert.deepEqual(payload.answers, { q1: "A", q2: "C" });
    assert.equal(payload.elapsedSec, 128);

    const customTimestamp = "2026-04-01T12:34:56.789Z" + "x".repeat(50);
    const trimmed = buildDraftPayload({
      answers: {},
      eliminated: {},
      flaggedQuestionIds: [],
      readingHighlights: {},
      writingText: "",
      translationText: "",
      elapsedSec: -10,
      savedAt: customTimestamp,
    });
    assert.equal(trimmed.savedAt.length, DRAFT_SAVED_AT_MAX_LEN);
    assert.equal(trimmed.elapsedSec, 0);
    assert.deepEqual(trimmed.listeningTimes, {});
  });

  it("parseDraftPayload handles null, empty, invalid JSON, non-objects, and malformed fields without throwing", () => {
    assert.equal(parseDraftPayload(null), null);
    assert.equal(parseDraftPayload(""), null);
    assert.equal(parseDraftPayload("   "), null);
    assert.equal(parseDraftPayload("{broken json"), null);
    assert.equal(parseDraftPayload("[]"), null);
    assert.equal(parseDraftPayload("123"), null);
    assert.equal(parseDraftPayload('"hello"'), null);
    assert.equal(parseDraftPayload("null"), null);

    const noisy = parseDraftPayload(
      JSON.stringify({
        answers: { q1: "A", q2: 42, q3: null },
        eliminated: { q1: ["B", 99], q2: "not-array" },
        flaggedQuestionIds: ["q1", 123, null],
        readingHighlights: { u1: ["sent:s1", false] },
        writingText: 12345,
        translationText: null,
        elapsedSec: -5,
        listeningTimes: { u1: 12.5, u2: -3, u3: "bad", u4: null },
        savedAt: 999,
      })
    );
    assert.ok(noisy);
    assert.deepEqual(noisy.answers, { q1: "A" });
    assert.deepEqual(noisy.eliminated, { q1: ["B"] });
    assert.deepEqual(noisy.flaggedQuestionIds, ["q1"]);
    assert.deepEqual(noisy.readingHighlights, { u1: ["sent:s1"] });
    assert.equal(noisy.writingText, "");
    assert.equal(noisy.translationText, "");
    assert.equal(noisy.elapsedSec, 0);
    assert.deepEqual(noisy.listeningTimes, { u1: 12.5 });
    assert.equal(noisy.savedAt, null);
  });

  it("parseDraftPayload parses complete valid drafts including legacy drafts without savedAt", () => {
    const raw = JSON.stringify({
      answers: { q26: "B", q27: "D" },
      eliminated: { q26: ["A"] },
      flaggedQuestionIds: ["q27"],
      readingHighlights: { "reading-sec-a": ["tok:s1:2"] },
      writingText: "My essay paragraph.",
      translationText: "My translation paragraph.",
      elapsedSec: 320,
      listeningTimes: { "listening-1": 65.2 },
    });
    const parsed = parseDraftPayload(raw);
    assert.ok(parsed);
    assert.deepEqual(parsed.answers, { q26: "B", q27: "D" });
    assert.deepEqual(parsed.eliminated, { q26: ["A"] });
    assert.deepEqual(parsed.flaggedQuestionIds, ["q27"]);
    assert.deepEqual(parsed.readingHighlights, {
      "reading-sec-a": ["tok:s1:2"],
    });
    assert.equal(parsed.writingText, "My essay paragraph.");
    assert.equal(parsed.translationText, "My translation paragraph.");
    assert.equal(parsed.elapsedSec, 320);
    assert.deepEqual(parsed.listeningTimes, { "listening-1": 65.2 });
    assert.equal(parsed.savedAt, null);
  });

  it("shouldFlushOnVisibility returns true only for hidden", () => {
    assert.equal(shouldFlushOnVisibility("hidden"), true);
    assert.equal(shouldFlushOnVisibility("visible"), false);
    assert.equal(shouldFlushOnVisibility("prerender"), false);
    assert.equal(shouldFlushOnVisibility(""), false);
  });

  it("hasRestoredSubjectiveDraft reports writing and translation independently", () => {
    assert.deepEqual(hasRestoredSubjectiveDraft(null), {
      writing: false,
      translation: false,
    });

    const answersOnly = parseDraftPayload(
      JSON.stringify({ answers: { q1: "A" }, writingText: "   ", translationText: "" })
    );
    assert.deepEqual(hasRestoredSubjectiveDraft(answersOnly), {
      writing: false,
      translation: false,
    });

    const writingOnly = parseDraftPayload(
      JSON.stringify({ writingText: "Draft essay" })
    );
    assert.deepEqual(hasRestoredSubjectiveDraft(writingOnly), {
      writing: true,
      translation: false,
    });

    const translationOnly = parseDraftPayload(
      JSON.stringify({ translationText: "Draft translation" })
    );
    assert.deepEqual(hasRestoredSubjectiveDraft(translationOnly), {
      writing: false,
      translation: true,
    });

    const both = parseDraftPayload(
      JSON.stringify({ writingText: "Essay", translationText: "Trans" })
    );
    assert.deepEqual(hasRestoredSubjectiveDraft(both), {
      writing: true,
      translation: true,
    });
  });
});

describe("B. PracticeWorkspace / WritingView / TranslationView resilience guards", () => {
  it("flushes drafts on visibilitychange (hidden), pagehide, and beforeunload", () => {
    const src = readSrc("src/components/practice/PracticeWorkspace.tsx");
    assert.ok(src.includes("visibilitychange"));
    assert.ok(src.includes('document.visibilityState === "hidden"'));
    assert.ok(src.includes("pagehide"));
    assert.ok(src.includes("beforeunload"));
    assert.ok(src.includes("saveDraftNow"));
    assert.ok(src.includes("parseDraftPayload"));
    assert.ok(src.includes("shouldFlushOnVisibility"));
    assert.ok(src.includes("hasRestoredSubjectiveDraft"));
  });

  it("guards submit with synchronous ref lock and flushes draft before fetch('/api/attempts')", () => {
    const src = readSrc("src/components/practice/PracticeWorkspace.tsx");
    assert.ok(src.includes("submitLockRef"));
    assert.ok(src.includes("wrongSubmitLockRef"));
    assert.ok(src.includes("你的作答已保存在本机"));

    const execIdx = src.indexOf("const executeSubmit = async");
    assert.ok(execIdx >= 0, "executeSubmit must exist");
    const execSlice = src.slice(execIdx, execIdx + 1200);
    const saveIdx = execSlice.indexOf("saveDraftNow()");
    const fetchIdx = execSlice.indexOf('fetch("/api/attempts"');
    assert.ok(saveIdx > 0, "executeSubmit must call saveDraftNow()");
    assert.ok(fetchIdx > 0, 'executeSubmit must call fetch("/api/attempts")');
    assert.ok(
      saveIdx < fetchIdx,
      "saveDraftNow() must run before fetch('/api/attempts') in executeSubmit"
    );
  });

  it("shows subtle restored draft indicator in WritingView and TranslationView and never uses native popups", () => {
    const workspaceSrc = readSrc("src/components/practice/PracticeWorkspace.tsx");
    const writingSrc = readSrc("src/components/practice/WritingView.tsx");
    const translationSrc = readSrc("src/components/practice/TranslationView.tsx");

    assert.ok(writingSrc.includes("已恢复草稿"));
    assert.ok(translationSrc.includes("已恢复草稿"));
    assert.equal(workspaceSrc.includes("window.confirm("), false);
    assert.equal(workspaceSrc.includes("window.alert("), false);
    assert.equal(workspaceSrc.includes("window.prompt("), false);
    assert.equal(/(?<![\w.])(confirm|alert|prompt)\s*\(/.test(workspaceSrc), false);
  });
});

describe("C. Cold start DB batching & /api/me/paper manifest lookup", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cet4-b3-db-test-"));

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("/api/me/paper uses getManifestEntryById instead of loadPaperById and preserves private no-store + lazy peekIdentity", () => {
    const routeSrc = readSrc("src/app/api/me/paper/route.ts");
    assert.equal(routeSrc.includes("loadPaperById"), false);
    assert.ok(routeSrc.includes("getManifestEntryById"));
    assert.ok(
      routeSrc.includes("PRIVATE_NO_STORE_CACHE_CONTROL") ||
        routeSrc.includes("private, no-store")
    );
    assert.ok(routeSrc.includes("peekIdentity"));
    assert.equal(routeSrc.includes("resolveIdentity"), false);
    assert.ok(routeSrc.includes("getUserPaperProgress"));
  });

  it("src/lib/db/index.ts batches init statements and probes schema in parallel", () => {
    const dbSrc = readSrc("src/lib/db/index.ts");
    assert.ok(dbSrc.includes("client.batch("));
    assert.ok(dbSrc.includes("Promise.all("));
    assert.equal(dbSrc.includes("for (const sql of INIT_STATEMENTS)"), false);
  });

  it("ensureDbReady initializes a fresh SQLite DB cleanly and /api/me/paper responds 200 & 404", async () => {
    const prevDbPath = process.env.CET4_DB_PATH;
    const g = globalThis as Record<string, unknown>;
    const prevClient = g.__cet4Client;
    const prevDb = g.__cet4Db;
    const prevReady = g.__cet4ReadyPromise;

    try {
      process.env.CET4_DB_PATH = path.join(tmpDir, "b3-test.db");
      delete g.__cet4Client;
      delete g.__cet4Db;
      delete g.__cet4ReadyPromise;

      const { ensureDbReady, getClient } = await import("../src/lib/db/index");
      await ensureDbReady();
      const client = getClient();
      const tablesRes = await client.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;"
      );
      const tableNames = tablesRes.rows.map((r) => String(r.name));
      for (const expected of [
        "users",
        "attempts",
        "wrong_questions",
        "vocab_entries",
        "dict_cache",
        "subjective_grades",
        "user_paper_state",
        "lab_context_cards",
      ]) {
        assert.ok(
          tableNames.includes(expected),
          `Expected table ${expected} in ${tableNames.join(", ")}`
        );
      }

      const { GET: getMePaper } = await import("../src/app/api/me/paper/route");
      const okRes = await getMePaper(
        new Request("https://cet4.local/api/me/paper?paperId=sample-cet4")
      );
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get("cache-control"), "private, no-store");
      assert.equal(okRes.headers.get("set-cookie"), null);
      const okBody = (await okRes.json()) as {
        userId: string | null;
        attempts: unknown[];
        wrongQuestionIds: unknown[];
        paperWrongs: unknown[];
        draft: null;
      };
      assert.equal(okBody.userId, null);
      assert.deepEqual(okBody.attempts, []);
      assert.deepEqual(okBody.wrongQuestionIds, []);
      assert.deepEqual(okBody.paperWrongs, []);
      assert.equal(okBody.draft, null);

      // Returning guest cookie resolves same userId without minting a new cookie
      const { resolveIdentity } = await import("../src/lib/auth/session");
      const mintedGuest = await resolveIdentity(
        new Request("https://cet4.local/api/attempts")
      );
      assert.ok(mintedGuest.guestCookieToSet);
      const guestCookiePair = `cet4_guest=${encodeURIComponent(mintedGuest.guestCookieToSet)}`;
      const returningRes = await getMePaper(
        new Request("https://cet4.local/api/me/paper?paperId=sample-cet4", {
          headers: { cookie: guestCookiePair },
        })
      );
      assert.equal(returningRes.status, 200);
      assert.equal(returningRes.headers.get("cache-control"), "private, no-store");
      assert.equal(returningRes.headers.get("set-cookie"), null);
      const returningBody = (await returningRes.json()) as { userId: string };
      assert.equal(returningBody.userId, mintedGuest.userId);

      // Missing paper -> 404
      const notFoundRes = await getMePaper(
        new Request("https://cet4.local/api/me/paper?paperId=nonexistent-paper-xyz")
      );
      assert.equal(notFoundRes.status, 404);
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
  });
});

describe("D. Light/Dark contrast & truncation guards", () => {
  it("sets :root --accent to #b84f17 with >= 4.5 WCAG AA contrast against white, --accent-soft, and --paper-bg", () => {
    const css = readSrc("src/app/globals.css");
    assert.ok(css.includes("--accent: #b84f17;"));

    const accent = "#b84f17";
    const onWhite = contrastRatio(accent, "#ffffff");
    const onAccentSoft = contrastRatio(accent, "#fdf1e6");
    const onPaperBg = contrastRatio(accent, "#faf8f3");

    assert.ok(onWhite >= 4.5, `Expected >= 4.5 on white, got ${onWhite.toFixed(2)}`);
    assert.ok(
      onAccentSoft >= 4.5,
      `Expected >= 4.5 on --accent-soft, got ${onAccentSoft.toFixed(2)}`
    );
    assert.ok(
      onPaperBg >= 4.5,
      `Expected >= 4.5 on --paper-bg, got ${onPaperBg.toFixed(2)}`
    );
  });

  it("renders TokenizedText blank placeholder at full opacity for >= 4.5 contrast", () => {
    const src = readSrc("src/components/practice/TokenizedText.tsx");
    assert.equal(src.includes('opacity-70">____'), false);
    assert.equal(src.includes('opacity-90">____'), false);
    assert.ok(src.includes('className="whitespace-nowrap">____'));
  });

  it("uses line-clamp-2 with title tooltip and full-contrast 开刷 CTA in DrillClient", () => {
    const src = readSrc("src/components/drill/DrillClient.tsx");
    assert.equal(src.includes("line-clamp-1"), false);
    assert.ok(src.includes("line-clamp-2"));
    assert.ok(src.includes("title={unit.label}"));
    assert.equal(src.includes("text-[var(--accent)] opacity-80"), false);
  });
});

describe("E. Mobile touch target guards (>= 44px)", () => {
  it("removes sub-44px 40px/32px control classes from PracticeWorkspace, TokenReader, and AuthForm", () => {
    const workspaceSrc = readSrc("src/components/practice/PracticeWorkspace.tsx");
    const readerSrc = readSrc("src/components/practice/TokenReader.tsx");
    const authSrc = readSrc("src/components/auth/AuthForm.tsx");
    const reviewSrc = readSrc("src/components/review/ReviewClient.tsx");

    assert.equal(workspaceSrc.includes("min-h-[40px]"), false);
    assert.equal(workspaceSrc.includes("min-h-10"), false);
    assert.ok(workspaceSrc.includes("min-h-[44px]"));
    assert.ok(workspaceSrc.includes("min-h-11"));

    assert.equal(readerSrc.includes("min-h-[40px]"), false);
    assert.ok(readerSrc.includes("min-h-[44px]"));

    assert.equal(authSrc.includes("h-8 w-8"), false);
    assert.ok(authSrc.includes("h-11 w-11"));
    assert.ok(authSrc.includes("min-h-[44px]"));

    assert.ok(
      reviewSrc.includes('min-h-[44px] items-center px-1 text-[var(--accent)] underline')
    );
  });
});

describe("F. Regression & redline guards", () => {
  it("keeps exact 9 runtime dependencies and registers b1 + b2 + b3 in scripts.test", () => {
    const pkg = JSON.parse(readSrc("package.json")) as {
      dependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    const depNames = Object.keys(pkg.dependencies).sort();
    assert.deepEqual(depNames, [
      "@libsql/client",
      "@sentry/browser",
      "@sentry/cloudflare",
      "drizzle-orm",
      "lucide-react",
      "next",
      "react",
      "react-dom",
      "zod",
    ]);
    assert.equal(depNames.length, 9);

    assert.ok(pkg.scripts.test.includes("scripts/b1-cache-clarity.test.ts"));
    assert.ok(pkg.scripts.test.includes("scripts/b2-observability.test.ts"));
    assert.ok(pkg.scripts.test.includes("scripts/b3-practice-resilience.test.ts"));
  });

  it("preserves worker.mjs, wrangler.jsonc, and public/_headers key markers", () => {
    const workerSrc = readSrc("worker.mjs");
    const wranglerSrc = readSrc("wrangler.jsonc");
    const headersSrc = readSrc("public/_headers");

    assert.ok(workerSrc.includes("Sentry.withSentry("));
    assert.ok(wranglerSrc.includes("worker.mjs"));
    assert.ok(headersSrc.includes("immutable"));
  });
});
