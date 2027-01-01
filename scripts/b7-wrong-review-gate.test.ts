import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  collectRewrongQuestionIds,
  isWrongRetestState,
  mergeAutoOpenRewrongIds,
  normalizeWrongAnswer,
  resolveWrongReviewGate,
} from "../src/lib/practice/wrong-review-gate";
import {
  ONE_LINE_WRONG_REASON_TAGS,
  clearWrongReason,
  getWrongReasonStorageKey,
  injectOneLineReasonsIntoMarkdown,
  normalizeWrongReasonText,
  readWrongReason,
  writeWrongReason,
  type WrongReasonStorageLike,
} from "../src/lib/practice/wrong-reason";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function createMemoryStorage(): WrongReasonStorageLike & {
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe("1. wrong-review-gate.ts pure retest logic", () => {
  it("normalizes answers and collects only answered-and-still-wrong question IDs", () => {
    assert.equal(normalizeWrongAnswer("  b \n"), "B");
    assert.equal(normalizeWrongAnswer(undefined), "");

    const questions = [
      { id: "q1", answer: "A" },
      { id: "q2", answer: "B" },
      { id: "q3", answer: "C" },
      { id: "q4", answer: "D" },
      { id: "q5", answer: "A" },
    ];

    const rewrong = collectRewrongQuestionIds(questions, {
      q1: " a ", // correct after normalization
      q2: "c", // still wrong
      q3: "   ", // unanswered (whitespace only) -> NOT re-wrong
      q4: undefined, // unanswered -> NOT re-wrong
      q5: " B ", // still wrong
    });

    assert.deepEqual(rewrong, ["q2", "q5"]);
  });

  it("merges auto-open IDs preserving existing order without duplicates", () => {
    assert.deepEqual(
      mergeAutoOpenRewrongIds(["q1", "q2", "q1"], ["q2", "q3", "q4", "q3"]),
      ["q1", "q2", "q3", "q4"]
    );
    assert.deepEqual(mergeAutoOpenRewrongIds([], ["q5", "q6"]), ["q5", "q6"]);
  });

  it("identifies wrong retest state strictly as wrong mode + submitted", () => {
    assert.equal(isWrongRetestState("wrong", true), true);
    assert.equal(isWrongRetestState("wrong", false), false);
    assert.equal(isWrongRetestState("study", true), false);
    assert.equal(isWrongRetestState("exam", true), false);
  });

  it("resolves gate across dismissed, empty, partial viewed, and all viewed branches", () => {
    assert.deepEqual(
      resolveWrongReviewGate({
        rewrongIds: ["q2", "q5"],
        viewedIds: [],
        dismissed: true,
      }),
      { allow: true, unviewedIds: [], firstUnviewedId: null }
    );

    assert.deepEqual(
      resolveWrongReviewGate({
        rewrongIds: [],
        viewedIds: [],
        dismissed: false,
      }),
      { allow: true, unviewedIds: [], firstUnviewedId: null }
    );

    assert.deepEqual(
      resolveWrongReviewGate({
        rewrongIds: ["q2", "q5", "q8"],
        viewedIds: ["q5"],
        dismissed: false,
      }),
      { allow: false, unviewedIds: ["q2", "q8"], firstUnviewedId: "q2" }
    );

    assert.deepEqual(
      resolveWrongReviewGate({
        rewrongIds: ["q2", "q5"],
        viewedIds: ["q5", "q2"],
        dismissed: false,
      }),
      { allow: true, unviewedIds: [], firstUnviewedId: null }
    );
  });
});

describe("2. wrong-reason.ts pure local storage & normalization logic", () => {
  it("exports exact 4 one-line tags and contains zero fetch() calls", () => {
    assert.deepEqual(ONE_LINE_WRONG_REASON_TAGS, [
      "生词没认出",
      "定位看偏",
      "长难句理解",
      "粗心/二选一",
    ]);

    const src = readSrc("src/lib/practice/wrong-reason.ts");
    assert.equal(src.includes("fetch("), false);
  });

  it("formats storage keys for logged-in users vs guest/null/undefined", () => {
    assert.equal(
      getWrongReasonStorageKey("u_123", "paper-1", "q10"),
      "cet4-wrong-reason:v1:u_123:paper-1:q10"
    );
    assert.equal(
      getWrongReasonStorageKey(null, "paper-1", "q10"),
      "cet4-wrong-reason:v1:guest:paper-1:q10"
    );
    assert.equal(
      getWrongReasonStorageKey(undefined, "paper-1", "q10"),
      "cet4-wrong-reason:v1:guest:paper-1:q10"
    );
    assert.equal(
      getWrongReasonStorageKey("", "paper-1", "q10"),
      "cet4-wrong-reason:v1:guest:paper-1:q10"
    );
  });

  it("normalizes whitespace/newlines and caps length at 60 characters", () => {
    assert.equal(
      normalizeWrongReasonText("  生词\n\t没认出   定位偏了  "),
      "生词 没认出 定位偏了"
    );
    const longInput = "a".repeat(80);
    assert.equal(normalizeWrongReasonText(longInput).length, 60);
    assert.equal(normalizeWrongReasonText("   \n\t  "), "");
  });

  it("handles read/write/clear roundtrip, invalid JSON, empty removal, and null SSR storage", () => {
    const store = createMemoryStorage();
    const key = getWrongReasonStorageKey("u1", "p1", "q1");

    assert.equal(readWrongReason("u1", "p1", "q1", store), null);

    const saved = writeWrongReason("u1", "p1", "q1", "  定位看偏\n细节漏读 ", store);
    assert.ok(saved);
    assert.equal(saved.text, "定位看偏 细节漏读");
    assert.ok(saved.updatedAt.length > 0);

    const loaded = readWrongReason("u1", "p1", "q1", store);
    assert.deepEqual(loaded, saved);

    // Invalid JSON -> null
    store.setItem(key, "{not-valid-json");
    assert.equal(readWrongReason("u1", "p1", "q1", store), null);

    // Empty write removes key and returns null
    writeWrongReason("u1", "p1", "q1", "生词没认出", store);
    assert.equal(store.map.has(key), true);
    assert.equal(writeWrongReason("u1", "p1", "q1", "   ", store), null);
    assert.equal(store.map.has(key), false);

    // Explicit clear removes key
    writeWrongReason("u1", "p1", "q1", "粗心/二选一", store);
    clearWrongReason("u1", "p1", "q1", store);
    assert.equal(store.map.has(key), false);

    // SSR / null storage safety
    assert.equal(readWrongReason("u1", "p1", "q1", null), null);
    assert.equal(writeWrongReason("u1", "p1", "q1", "定位看偏", null)?.text, "定位看偏");
    assert.doesNotThrow(() => clearWrongReason("u1", "p1", "q1", null));
  });
});

describe("3. injectOneLineReasonsIntoMarkdown pure client export enrichment", () => {
  const sampleMd = [
    "# CET-4 复盘导出",
    "",
    "## 一、错题复盘本",
    "",
    "### 2024年6月真题卷一 (cet4-2024-06-1)",
    "- **第 1 题** [❗ 待攻克] · Listening Section A",
    "  - 题干：What does the woman say?",
    "  - 作答对比：我的答案 `A` → 正确答案 `B`（累计错 2 次）",
    "  - 个人笔记：没听清转折",
    "- **第 2 题** [✅ 已改对] · Reading Passage 1",
    "  - 题干：What is the main idea?",
    "  - 作答对比：我的答案 `C` → 正确答案 `D`（累计错 1 次）",
    "",
    "### 2024年12月真题卷一 (cet4-2024-12-1)",
    "- **第 1 题** [❗ 待攻克] · Listening Section B",
    "  - 题干：Where are the speakers?",
    "  - 作答对比：我的答案 `B` → 正确答案 `A`（累计错 1 次）",
    "- **第 5 题** [❗ 待攻克] · Reading Passage 2",
    "  - 题干：Which statement is true?",
    "  - 作答对比：我的答案 `D` → 正确答案 `C`（累计错 3 次）",
    "",
    "## 二、生词本",
    "",
    "- **resilient** — 有韧性的",
  ].join("\n");

  it("inserts reasons right after 作答对比 across multiple papers, normalizes newlines, ignores unknown/empty, and is idempotent", () => {
    const items = [
      { paperId: "cet4-2024-06-1", questionNumber: 1, reason: "生词\n没认出" },
      { paperId: "cet4-2024-06-1", questionNumber: 2, reason: "   " },
      { paperId: "cet4-2024-12-1", questionNumber: 1, reason: "定位看偏" },
      { paperId: "cet4-2024-12-1", questionNumber: 5, reason: "长难句理解" },
      { paperId: "unknown-paper", questionNumber: 1, reason: "粗心/二选一" },
    ];

    const once = injectOneLineReasonsIntoMarkdown(sampleMd, items);
    const lines = once.split("\n");

    const p1q1Idx = lines.indexOf(
      "  - 作答对比：我的答案 `A` → 正确答案 `B`（累计错 2 次）"
    );
    assert.ok(p1q1Idx > 0);
    assert.equal(lines[p1q1Idx + 1], "  - 一句话错因：生词 没认出");
    assert.equal(lines[p1q1Idx + 2], "  - 个人笔记：没听清转折");

    const p1q2Idx = lines.indexOf(
      "  - 作答对比：我的答案 `C` → 正确答案 `D`（累计错 1 次）"
    );
    assert.ok(p1q2Idx > 0);
    assert.equal(lines[p1q2Idx + 1].startsWith("  - 一句话错因："), false);

    const p2q1Idx = lines.indexOf(
      "  - 作答对比：我的答案 `B` → 正确答案 `A`（累计错 1 次）"
    );
    assert.ok(p2q1Idx > 0);
    assert.equal(lines[p2q1Idx + 1], "  - 一句话错因：定位看偏");

    const p2q5Idx = lines.indexOf(
      "  - 作答对比：我的答案 `D` → 正确答案 `C`（累计错 3 次）"
    );
    assert.ok(p2q5Idx > 0);
    assert.equal(lines[p2q5Idx + 1], "  - 一句话错因：长难句理解");

    // Section 2 untouched byte-for-byte
    assert.ok(once.endsWith("## 二、生词本\n\n- **resilient** — 有韧性的"));

    // Idempotent on second run
    const twice = injectOneLineReasonsIntoMarkdown(once, items);
    assert.equal(twice, once);

    // Empty items list returns byte-identical markdown
    assert.equal(injectOneLineReasonsIntoMarkdown(sampleMd, []), sampleMd);
  });
});

describe("4. UI wiring, ledger, dependencies, and redline source guards", () => {
  it("AnswerReviewPanel renders wrongRetest highlight card, WrongReasonPicker, and preserves existing controls", () => {
    const src = readSrc("src/components/practice/AnswerReviewPanel.tsx");
    for (const marker of [
      "wrongRetest",
      "这次仍答错",
      "先看一眼解析",
      "WrongReasonPicker",
      "border-amber-300",
      "bg-amber-50",
      "高亮定位句",
      "回放答案句",
      "错因标签与笔记",
      "/api/me/paper-state",
    ]) {
      assert.ok(src.includes(marker), `AnswerReviewPanel missing: ${marker}`);
    }
  });

  it("TokenReader and ListeningPlayer wire wrong-review-gate helpers and pass wrongRetest", () => {
    for (const rel of [
      "src/components/practice/TokenReader.tsx",
      "src/components/practice/ListeningPlayer.tsx",
    ]) {
      const src = readSrc(rel);
      for (const marker of [
        "wrong-review-gate",
        "mergeAutoOpenRewrongIds",
        "isWrongRetestState",
        "wrongRetest={",
        "IntersectionObserver",
      ]) {
        assert.ok(src.includes(marker), `${rel} missing: ${marker}`);
      }
    }
  });

  it("PracticeWorkspace wires wrong-review-gate soft hint bar and preserves no-native-popup & 44px rules", () => {
    const src = readSrc("src/components/practice/PracticeWorkspace.tsx");
    for (const marker of [
      "wrong-review-gate",
      "collectRewrongQuestionIds",
      "resolveWrongReviewGate",
      "先看一眼解析",
      "去看解析",
      "知道了",
    ]) {
      assert.ok(src.includes(marker), `PracticeWorkspace missing: ${marker}`);
    }
    assert.equal(src.includes("min-h-[40px]"), false);
    assert.equal(src.includes("min-h-10"), false);
    assert.equal(
      /(?<![\w.])(confirm|alert|prompt)\s*\(/.test(src),
      false,
      "PracticeWorkspace must not call native confirm/alert/prompt"
    );
  });

  it("ReviewClient and /review page wire one-line wrong reasons and client-side Markdown enrichment", () => {
    const clientSrc = readSrc("src/components/review/ReviewClient.tsx");
    for (const marker of [
      "一句话错因",
      "WrongReasonPicker",
      "injectOneLineReasonsIntoMarkdown",
      'href="/api/export/markdown"',
      "download",
      "e.preventDefault()",
      "hasExportableContent",
      'fetch("/api/export/markdown"',
    ]) {
      assert.ok(clientSrc.includes(marker), `ReviewClient missing: ${marker}`);
    }

    const pageSrc = readSrc("src/app/review/page.tsx");
    assert.ok(pageSrc.includes("userId={identity?.userId ?? null}"));
    assert.ok(pageSrc.includes("identity ? await ensureDbReady() : null"));
  });

  it("records B7 in docs/version-history.md and keeps dependencies, scripts.test, and redlines intact", () => {
    const doc = readSrc("docs/version-history.md");
    for (const marker of [
      "#59",
      "feat/b7-wrong-review-gate-and-reason",
      "B7",
    ]) {
      assert.ok(doc.includes(marker), `docs/version-history.md missing: ${marker}`);
    }

    const pkg = JSON.parse(readSrc("package.json")) as {
      dependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    assert.equal(Object.keys(pkg.dependencies).length, 9);
    for (const testFile of [
      "scripts/b1-cache-clarity.test.ts",
      "scripts/b2-observability.test.ts",
      "scripts/b3-practice-resilience.test.ts",
      "scripts/b4-instant-practice.test.ts",
      "scripts/b5-listening-empty-state.test.ts",
      "scripts/b6-wrong-mode-polish.test.ts",
      "scripts/b7-wrong-review-gate.test.ts",
    ]) {
      assert.ok(
        pkg.scripts.test.includes(testFile),
        `package.json scripts.test missing ${testFile}`
      );
    }

    assert.ok(
      readSrc("src/app/api/export/markdown/route.ts").includes("peekIdentity")
    );
    assert.equal(readSrc("src/app/robots.ts").includes("/lab"), false);
    assert.equal(readSrc("src/app/sitemap.ts").includes("/lab"), false);
  });
});
