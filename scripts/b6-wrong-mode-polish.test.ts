import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { loadPaperById } from "../src/lib/papers/loader";
import { mergeLateServerProgress } from "../src/lib/practice/late-hydrate";
import {
  resolveDeferredWrongMode,
  shouldSuppressReviewSnapshot,
} from "../src/lib/practice/wrong-mode-gate";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("1. shouldSuppressReviewSnapshot pure gate", () => {
  it("suppresses when studyMode is already wrong regardless of URL or userChangedMode", () => {
    assert.equal(
      shouldSuppressReviewSnapshot({
        studyMode: "wrong",
        urlMode: null,
        meSettled: false,
        userChangedMode: true,
        unresolvedWrongCount: 0,
      }),
      true
    );
  });

  it("suppresses when studyMode is study and settled ?mode=wrong has unresolved wrongs", () => {
    assert.equal(
      shouldSuppressReviewSnapshot({
        studyMode: "study",
        urlMode: "wrong",
        meSettled: true,
        userChangedMode: false,
        unresolvedWrongCount: 2,
      }),
      true
    );
  });

  it("does not suppress when settled ?mode=wrong has zero unresolved wrongs (fallback to study)", () => {
    assert.equal(
      shouldSuppressReviewSnapshot({
        studyMode: "study",
        urlMode: "wrong",
        meSettled: true,
        userChangedMode: false,
        unresolvedWrongCount: 0,
      }),
      false
    );
  });

  it("does not suppress when user manually changed mode", () => {
    assert.equal(
      shouldSuppressReviewSnapshot({
        studyMode: "study",
        urlMode: "wrong",
        meSettled: true,
        userChangedMode: true,
        unresolvedWrongCount: 2,
      }),
      false
    );
  });

  it("does not suppress when urlMode is null or non-wrong", () => {
    assert.equal(
      shouldSuppressReviewSnapshot({
        studyMode: "study",
        urlMode: null,
        meSettled: true,
        userChangedMode: false,
        unresolvedWrongCount: 2,
      }),
      false
    );
    assert.equal(
      shouldSuppressReviewSnapshot({
        studyMode: "study",
        urlMode: "exam",
        meSettled: true,
        userChangedMode: false,
        unresolvedWrongCount: 2,
      }),
      false
    );
  });

  it("does not suppress while meSettled is false (wait decision)", () => {
    assert.equal(
      shouldSuppressReviewSnapshot({
        studyMode: "study",
        urlMode: "wrong",
        meSettled: false,
        userChangedMode: false,
        unresolvedWrongCount: 2,
      }),
      false
    );
    assert.equal(
      resolveDeferredWrongMode({
        urlMode: "wrong",
        meSettled: false,
        userChangedMode: false,
        unresolvedWrongCount: 2,
      }).action,
      "wait"
    );
  });
});

describe("2. PracticeWorkspace wrong-mode snapshot suppression & restoration guards", () => {
  it("suppresses review snapshots in both mount hydration and late-merge, stashes them, restores on exit/fallback, and clears on reset/submit", () => {
    const src = readSrc("src/components/practice/PracticeWorkspace.tsx");

    // Imported and called in both mount hydration and late-merge
    const gateCallMatches = src.match(/shouldSuppressReviewSnapshot\(/g) ?? [];
    assert.ok(
      gateCallMatches.length >= 2,
      `Expected shouldSuppressReviewSnapshot( in mount hydration and late-merge, found ${gateCallMatches.length}`
    );
    assert.ok(src.includes("suppressedReviewSnapshotRef"));

    // Mount hydration checks gate & stashes full snapshot
    const hydrateIdx = src.indexOf("// Initial mount-only hydration:");
    const lateMergeIdx = src.indexOf("// Late-arrival merge effect:");
    assert.ok(hydrateIdx > 0 && lateMergeIdx > hydrateIdx);
    const hydrateSlice = src.slice(hydrateIdx, lateMergeIdx);
    assert.ok(hydrateSlice.includes("shouldSuppressReviewSnapshot("));
    assert.ok(hydrateSlice.includes("suppressInitialReviewSnapshot"));
    assert.ok(hydrateSlice.includes("suppressedReviewSnapshotRef.current ="));

    // Late-merge computes unresolvedWrongCount from merged.unresolvedWrongs and stashes without calling applySnapshot when suppressed
    const lateMergeEndIdx = src.indexOf("// Persist draft locally only AFTER hydration completes");
    assert.ok(lateMergeEndIdx > lateMergeIdx);
    const lateMergeSlice = src.slice(lateMergeIdx, lateMergeEndIdx);
    assert.ok(lateMergeSlice.includes("mergeLateServerProgress("));
    assert.ok(lateMergeSlice.includes("merged.unresolvedWrongs"));
    assert.ok(lateMergeSlice.includes("shouldSuppressReviewSnapshot("));
    assert.ok(lateMergeSlice.includes("suppressLateSnapshot"));
    assert.ok(lateMergeSlice.includes("suppressedReviewSnapshotRef.current = localSnapshot"));
    assert.ok(lateMergeSlice.includes("suppressedReviewSnapshotRef.current = merged.snapshot"));

    // Deferred wrong-mode effect restores stashed snapshot on fallback_study
    const deferredIdx = src.indexOf("// B5: Defer `?mode=wrong`");
    const urlFixIdx = src.indexOf("// Issue #41-3:", deferredIdx);
    assert.ok(deferredIdx > 0 && urlFixIdx > deferredIdx);
    const deferredSlice = src.slice(deferredIdx, urlFixIdx);
    assert.ok(deferredSlice.includes("resolveDeferredWrongMode"));
    assert.ok(deferredSlice.includes("suppressedReviewSnapshotRef.current"));
    assert.ok(deferredSlice.includes("applySnapshot(suppressed)"));

    // applyModeChange restores stash and clears ref when leaving wrong mode
    const applyModeIdx = src.indexOf("const applyModeChange = useCallback(");
    const performModeIdx = src.indexOf("const performModeChange =");
    assert.ok(applyModeIdx > 0 && performModeIdx > applyModeIdx);
    const applyModeSlice = src.slice(applyModeIdx, performModeIdx);
    assert.ok(applyModeSlice.includes('studyMode === "wrong"'));
    assert.ok(applyModeSlice.includes('nextMode !== "wrong"'));
    assert.ok(applyModeSlice.includes("suppressedReviewSnapshotRef.current = null"));
    assert.ok(applyModeSlice.includes("applySnapshot(suppressed)"));

    // performSwitchUnitOrPart & handleReadListeningTranscript restore stash on leaving wrong mode
    const switchUnitIdx = src.indexOf("const performSwitchUnitOrPart =");
    const switchPartIdx = src.indexOf("const switchUnitOrPart =");
    assert.ok(switchUnitIdx > 0 && switchPartIdx > switchUnitIdx);
    const switchUnitSlice = src.slice(switchUnitIdx, switchPartIdx);
    assert.ok(switchUnitSlice.includes("suppressedReviewSnapshotRef.current"));
    assert.ok(switchUnitSlice.includes("applySnapshot(suppressed)"));

    const transcriptIdx = src.indexOf("const handleReadListeningTranscript =");
    const skipExamIdx = src.indexOf("const handleSkipListeningExam =");
    assert.ok(transcriptIdx > 0 && skipExamIdx > transcriptIdx);
    const transcriptSlice = src.slice(transcriptIdx, skipExamIdx);
    assert.ok(transcriptSlice.includes("suppressedReviewSnapshotRef.current"));
    assert.ok(transcriptSlice.includes("applySnapshot(suppressed)"));

    // performReset, executeSubmit, and performWrongSubmit clear stash
    const resetIdx = src.indexOf("const performReset = () =>");
    assert.ok(resetIdx > 0);
    const resetSlice = src.slice(resetIdx, resetIdx + 600);
    assert.ok(resetSlice.includes("suppressedReviewSnapshotRef.current = null"));

    const execSubmitIdx = src.indexOf("const executeSubmit = async");
    const wrongSubmitIdx = src.indexOf("const performWrongSubmit = async");
    assert.ok(execSubmitIdx > 0 && wrongSubmitIdx > execSubmitIdx);
    const execSubmitSlice = src.slice(execSubmitIdx, wrongSubmitIdx);
    assert.ok(execSubmitSlice.includes("suppressedReviewSnapshotRef.current = null"));
    const wrongSubmitSlice = src.slice(wrongSubmitIdx, resetIdx);
    assert.ok(wrongSubmitSlice.includes("suppressedReviewSnapshotRef.current = null"));

    // Preserve B5 guards & anti-native-popup rules
    for (const marker of [
      "resolveDeferredWrongMode",
      "pendingUrlModeRef",
      "userChangedModeRef",
      "getResetMarkerKey",
      "isAttemptBeforeReset",
      "readResetMarker",
    ]) {
      assert.ok(src.includes(marker), `Missing preserved guard: ${marker}`);
    }
    assert.equal(src.includes("window.confirm("), false);
    assert.equal(src.includes("window.alert("), false);
    assert.equal(src.includes("window.prompt("), false);
  });
});

describe("3. late-hydrate.ts contract preservation", () => {
  it("still exports mergeLateServerProgress and returns shouldApplySnapshot: true for an untouched full attempt", async () => {
    const paper = await loadPaperById("sample-cet4");
    assert.ok(paper);
    const firstQ = paper.parts.reading?.units[0]?.questions[0];
    assert.ok(firstQ);

    const fullAttempt = {
      id: "b6-att-full",
      scope: "full",
      mode: "practice",
      answersJson: JSON.stringify({
        objective: { [firstQ.id]: "A" },
        subjective: { writingText: "Sample essay", translationText: "Sample translation" },
      }),
      eliminatedJson: "{}",
      objectiveCorrect: 1,
      objectiveTotal: 1,
      estimatedScore: 425,
      submittedAt: "2026-12-31T08:00:00.000Z",
    };

    const res = mergeLateServerProgress(
      {
        answers: {},
        eliminated: {},
        flaggedQuestionIds: [],
        writingText: "",
        translationText: "",
        elapsedSec: 0,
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

    assert.equal(res.shouldApplySnapshot, true);
    assert.ok(res.snapshot);
    assert.equal(res.snapshot.meta.scope, "full");
    assert.equal(res.answers[firstQ.id], "A");
  });
});

describe("4. ReviewClient empty export & print polish guards", () => {
  it("guards print and markdown export behind hasExportableContent with gentle Chinese toasts", () => {
    const src = readSrc("src/components/review/ReviewClient.tsx");

    assert.ok(src.includes("hasExportableContent"));
    assert.ok(src.includes("wrongs.length > 0 || vocabs.length > 0"));

    const headerStart = src.indexOf("{/* Header + One-Click Markdown Export */}");
    const tabsStart = src.indexOf("{/* Main Switch Tabs */}");
    assert.ok(headerStart > 0 && tabsStart > headerStart);
    const headerSlice = src.slice(headerStart, tabsStart);

    assert.ok(headerSlice.includes("no-print"));
    assert.ok(headerSlice.includes("min-h-[44px]"));
    assert.ok(headerSlice.includes("window.print()"));
    assert.ok(headerSlice.includes('href="/api/export/markdown"'));
    assert.ok(headerSlice.includes("e.preventDefault()"));
    assert.ok(headerSlice.includes("showToast("));

    // Extract toast messages in headerSlice and verify Chinese-only gentle wording
    const toastMatches = Array.from(
      headerSlice.matchAll(/message:\s*\n?\s*"([^"]+)"/g),
      (m) => m[1]
    );
    assert.equal(
      toastMatches.length,
      2,
      `Expected 2 empty-state toast messages for print and export, got ${toastMatches.length}`
    );
    for (const msg of toastMatches) {
      assert.ok(msg.includes("还没有"), `Expected '还没有' in toast: ${msg}`);
      assert.ok(msg.includes("真题"), `Expected '真题' in toast: ${msg}`);
      assert.equal(/[A-Za-z]/.test(msg), false, `Toast must not contain English: ${msg}`);
    }

    // Preserve B5 empty states and no native popups
    assert.ok(src.includes("无需先注册"));
    assert.ok(src.includes("去练一套完整卷"));
    assert.equal(src.includes("window.alert("), false);
    assert.equal(src.includes("window.confirm("), false);
    assert.equal(src.includes("window.prompt("), false);
  });
});

describe("5. AuthForm usability & Chinese error fallback guards", () => {
  it("includes mobile email attributes, aria-pressed, Cmd/Ctrl+Enter submit, Chinese error filter, and preserves 44px + autoComplete", () => {
    const src = readSrc("src/components/auth/AuthForm.tsx");

    assert.ok(src.includes('inputMode="email"'));
    assert.ok(src.includes('autoCapitalize="none"'));
    assert.ok(src.includes("spellCheck={false}"));
    assert.ok(src.includes("aria-pressed={showPassword}"));
    assert.ok(src.includes("e.metaKey || e.ctrlKey"));
    assert.ok(src.includes("requestSubmit()"));
    assert.ok(src.includes("[\\u4e00-\\u9fff]"));
    assert.ok(src.includes("网络请求失败，请稍后重试"));

    // Preserve existing accessibility & sizing
    assert.ok(src.includes('autoComplete="email"'));
    assert.ok(src.includes('autoComplete={mode === "register" ? "new-password" : "current-password"}'));
    assert.ok(src.includes('autoComplete="nickname"'));
    assert.ok(src.includes("min-h-[44px]"));
    assert.ok(src.includes('showPassword ? "隐藏密码" : "显示密码"'));
    assert.equal(src.includes("window.alert("), false);
    assert.equal(src.includes("window.confirm("), false);
    assert.equal(src.includes("window.prompt("), false);
  });
});

describe("6. Root error boundary Chinese copy guard", () => {
  it("keeps Chinese heading and retry button in src/app/error.tsx", () => {
    const src = readSrc("src/app/error.tsx");
    assert.ok(src.includes("页面暂时开小差了"));
    assert.ok(src.includes("重试加载"));
    assert.ok(src.includes("返回卷库"));
  });
});

describe("7. Version history ledger (docs/version-history.md)", () => {
  it("exists and records verified PR numbers, merge SHAs, speedup curve, and CI gzip sizes", () => {
    const docPath = path.join(ROOT, "docs/version-history.md");
    assert.equal(fs.existsSync(docPath), true, "docs/version-history.md must exist");
    const doc = readSrc("docs/version-history.md");

    for (const pr of ["#53", "#54", "#55", "#56", "#57", "#58"]) {
      assert.ok(doc.includes(pr), `version-history.md missing PR ${pr}`);
    }
    for (const sha of [
      "e318ee7be6b29ff15a505af1335748c7aa67e5d4",
      "1c755122165c89d81d449c29ad69898d4e9c97d7",
      "836bd05ab706c14558694d8e03125b1e441fb3b2",
      "69ffc03b3a37f2f22b6aeaa85c380f391aa5f0cd",
      "1f163ce60bb6cae0b339bf55a273bcc3b699f835",
    ]) {
      assert.ok(doc.includes(sha), `version-history.md missing merge SHA ${sha}`);
    }
    for (const timing of ["7.42", "5.245", "1.122", "0.365"]) {
      assert.ok(doc.includes(timing), `version-history.md missing speedup figure ${timing}`);
    }
    for (const gzip of ["1481.03", "1620.20", "1621.68", "1633.80", "1640.98"]) {
      assert.ok(doc.includes(gzip), `version-history.md missing gzip figure ${gzip}`);
    }
  });
});

describe("8. Dependencies, test registration, and redline guards", () => {
  it("keeps exact 9 runtime dependencies and registers b1–b6 in scripts.test", () => {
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
    ]) {
      assert.ok(
        pkg.scripts.test.includes(testFile),
        `package.json scripts.test missing ${testFile}`
      );
    }

    // Redline sanity checks
    assert.equal(readSrc("src/app/robots.ts").includes("/lab"), false);
    assert.equal(readSrc("src/app/sitemap.ts").includes("/lab"), false);
    assert.ok(
      readSrc("src/app/review/page.tsx").includes(
        "identity ? await ensureDbReady() : null"
      )
    );
  });
});
