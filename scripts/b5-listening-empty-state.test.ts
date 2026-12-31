import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { loadPaperById } from "../src/lib/papers/loader";
import {
  AUDIO_STALL_TIMEOUT_MESSAGE,
  buildRetryAudioSrc,
  describeAudioFailure,
} from "../src/lib/practice/audio-feedback";
import { mergeLateServerProgress } from "../src/lib/practice/late-hydrate";
import {
  getResetMarkerKey,
  isAttemptBeforeReset,
  pickLatestResetMarker,
  RESET_MARKER_PREFIX,
} from "../src/lib/practice/reset-marker";
import {
  EMPTY_WRONG_MODE_TOAST,
  resolveDeferredWrongMode,
} from "../src/lib/practice/wrong-mode-gate";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("1. audio-feedback pure helpers", () => {
  it("describeAudioFailure returns actionable Chinese messages per MediaError code without filenames", () => {
    const netMsg = describeAudioFailure(2);
    const decodeMsg = describeAudioFailure(3);
    const unsupportedMsg = describeAudioFailure(4);
    const unknownMsg = describeAudioFailure(null);
    const undefMsg = describeAudioFailure(undefined);

    assert.equal(decodeMsg, unsupportedMsg);
    assert.equal(unknownMsg, undefMsg);
    assert.notEqual(netMsg, decodeMsg);
    assert.notEqual(netMsg, unknownMsg);
    assert.notEqual(decodeMsg, unknownMsg);

    for (const msg of [netMsg, decodeMsg, unknownMsg, AUDIO_STALL_TIMEOUT_MESSAGE]) {
      assert.ok(/[\u4e00-\u9fff]/.test(msg), `Expected Chinese message: ${msg}`);
      assert.ok(
        msg.includes("重试") || msg.includes("原文"),
        `Expected retry or transcript guidance: ${msg}`
      );
      assert.ok(
        msg.includes("你的作答不会丢"),
        `Expected reassurance about draft safety: ${msg}`
      );
      assert.equal(/\.mp3|\.wav|audio\.mp3/i.test(msg), false);
    }
  });

  it("buildRetryAudioSrc preserves original URL on nonce<=0, appends _r properly, and keeps #hash", () => {
    assert.equal(
      buildRetryAudioSrc("https://a.example/b.mp3", 0),
      "https://a.example/b.mp3"
    );
    assert.equal(
      buildRetryAudioSrc("https://a.example/b.mp3", -3),
      "https://a.example/b.mp3"
    );
    assert.equal(
      buildRetryAudioSrc("https://a.example/b.mp3", 1),
      "https://a.example/b.mp3?_r=1"
    );
    assert.equal(
      buildRetryAudioSrc("/api/papers/cet4-2025-12-1/audio?file=audio.mp3", 2),
      "/api/papers/cet4-2025-12-1/audio?file=audio.mp3&_r=2"
    );
    assert.equal(
      buildRetryAudioSrc("https://a.example/b.mp3#t=10", 3),
      "https://a.example/b.mp3?_r=3#t=10"
    );
    assert.equal(
      buildRetryAudioSrc("https://a.example/b.mp3?file=x#sec-2", 4),
      "https://a.example/b.mp3?file=x&_r=4#sec-2"
    );
  });
});

describe("2. ListeningPlayer resilience & regression guards", () => {
  it("covers loading + buffering stalls, clean onError, nonce retry, pause on unmount, and zero silent play catches", () => {
    const src = readSrc("src/components/practice/ListeningPlayer.tsx");

    // 1.1 Stall timer covers both loading and buffering
    assert.ok(
      src.includes('playbackState === "buffering" || playbackState === "loading"') ||
        src.includes('playbackState === "loading" || playbackState === "buffering"'),
      "Stall timeout must cover both loading and buffering states"
    );
    assert.ok(src.includes("音频加载中…"));
    assert.ok(src.includes("音频缓冲中…"));

    // 1.2 onError uses describeAudioFailure and never leaks filename
    assert.ok(src.includes("describeAudioFailure("));
    assert.equal(src.includes("`音频加载失败："), false);

    // 1.3 Cache-busting retry state and auto-play after metadata
    assert.ok(src.includes("retryNonce"));
    assert.ok(src.includes("buildRetryAudioSrc"));
    assert.ok(src.includes("autoPlayAfterRetryRef"));
    assert.ok(src.includes("key={playbackSrc}"));

    // 1.4 Unmount cleanup pauses audio before speechSynthesis.cancel()
    const pauseIdx = src.indexOf("audioRef.current?.pause()");
    const cancelIdx = src.indexOf("window.speechSynthesis.cancel()");
    assert.ok(pauseIdx > 0, "Unmount cleanup must call audioRef.current?.pause()");
    assert.ok(cancelIdx > 0, "Unmount cleanup must still cancel speechSynthesis");
    assert.ok(
      pauseIdx < cancelIdx,
      "audioRef.current?.pause() must appear before speechSynthesis.cancel() in unmount cleanup"
    );

    // Zero silent `.catch(() => {})` on audio.play() chains
    const silentPlayCatches = src.match(/\.play\(\)[\s\S]{0,220}\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\)/g);
    assert.equal(
      silentPlayCatches?.length ?? 0,
      0,
      `Found silent audio.play().catch(() => {}) occurrences: ${silentPlayCatches?.length ?? 0}`
    );

    // Existing listening features preserved
    for (const marker of [
      "STALL_TIMEOUT_MS",
      "重试加载",
      "查看听力原文",
      "音频缓冲中",
      "onTimePersistRef",
      "nudgeSec(-5)",
      "nudgeSec(5)",
      "SPEEDS",
      "isExamLocked",
    ]) {
      assert.ok(src.includes(marker), `ListeningPlayer missing preserved marker: ${marker}`);
    }
  });
});

describe("3. Deferred ?mode=wrong gate pure logic", () => {
  it("waits while meSettled is false, applies wrong when wrongs exist, falls back with toast when zero, and stays idle after manual mode change", () => {
    const waiting = resolveDeferredWrongMode({
      urlMode: "wrong",
      meSettled: false,
      userChangedMode: false,
      unresolvedWrongCount: 0,
    });
    assert.equal(waiting.action, "wait");
    assert.equal(waiting.toast, undefined);

    const applyWrong = resolveDeferredWrongMode({
      urlMode: "wrong",
      meSettled: true,
      userChangedMode: false,
      unresolvedWrongCount: 3,
    });
    assert.equal(applyWrong.action, "apply_wrong");
    assert.equal(applyWrong.toast, undefined);

    const fallback = resolveDeferredWrongMode({
      urlMode: "wrong",
      meSettled: true,
      userChangedMode: false,
      unresolvedWrongCount: 0,
    });
    assert.equal(fallback.action, "fallback_study");
    assert.equal(fallback.toast, EMPTY_WRONG_MODE_TOAST);
    assert.ok(fallback.toast?.includes("错题"));

    const userOverrode = resolveDeferredWrongMode({
      urlMode: "wrong",
      meSettled: true,
      userChangedMode: true,
      unresolvedWrongCount: 0,
    });
    assert.equal(userOverrode.action, "idle");
    assert.equal(userOverrode.toast, undefined);

    const nonWrong = resolveDeferredWrongMode({
      urlMode: "exam",
      meSettled: true,
      userChangedMode: false,
      unresolvedWrongCount: 0,
    });
    assert.equal(nonWrong.action, "idle");
    assert.equal(nonWrong.toast, undefined);
  });
});

describe("4. Reset-marker pure logic & anti-ghosting guards", () => {
  it("isAttemptBeforeReset compares ISO timestamps accurately and ignores null/invalid inputs", () => {
    const resetAt = "2026-04-10T10:00:00.000Z";
    assert.equal(isAttemptBeforeReset(resetAt, "2026-04-10T09:59:59.000Z"), true);
    assert.equal(isAttemptBeforeReset(resetAt, "2026-04-10T10:00:00.000Z"), true);
    assert.equal(isAttemptBeforeReset(resetAt, "2026-04-10T10:00:01.000Z"), false);
    assert.equal(isAttemptBeforeReset(null, "2026-04-10T09:00:00.000Z"), false);
    assert.equal(isAttemptBeforeReset(resetAt, null), false);
    assert.equal(isAttemptBeforeReset("not-a-date", "2026-04-10T09:00:00.000Z"), false);
    assert.equal(isAttemptBeforeReset(resetAt, "invalid"), false);

    assert.equal(
      getResetMarkerKey("cet4-2025-12-1", null),
      `${RESET_MARKER_PREFIX}:cet4-2025-12-1:pending`
    );
    assert.equal(
      getResetMarkerKey("cet4-2025-12-1", "user-42"),
      `${RESET_MARKER_PREFIX}:cet4-2025-12-1:user-42`
    );
    assert.equal(
      pickLatestResetMarker(
        "2026-04-10T08:00:00.000Z",
        "2026-04-10T10:00:00.000Z",
        null,
        "bad"
      ),
      "2026-04-10T10:00:00.000Z"
    );
  });

  it("skips resurrecting a pre-reset full attempt while restoring a newer post-reset attempt", async () => {
    const paper = await loadPaperById("sample-cet4");
    assert.ok(paper);
    const firstQ = paper.parts.reading?.units[0]?.questions[0];
    assert.ok(firstQ);

    const oldAttempt = {
      id: "att-old",
      scope: "full",
      mode: "practice",
      answersJson: JSON.stringify({
        objective: { [firstQ.id]: "A" },
        subjective: { writingText: "Old ghost essay", translationText: "Old ghost translation" },
      }),
      eliminatedJson: "{}",
      objectiveCorrect: 1,
      objectiveTotal: 1,
      estimatedScore: 425,
      submittedAt: "2026-04-10T09:00:00.000Z",
    };

    const newAttempt = {
      ...oldAttempt,
      id: "att-new",
      answersJson: JSON.stringify({
        objective: { [firstQ.id]: "B" },
        subjective: { writingText: "Fresh post-reset essay", translationText: "" },
      }),
      submittedAt: "2026-04-10T11:00:00.000Z",
    };

    const resetAt = "2026-04-10T10:00:00.000Z";

    // Pre-reset attempt filtered out -> empty answers/writing, no snapshot resurrection
    const filteredOld = isAttemptBeforeReset(resetAt, oldAttempt.submittedAt)
      ? null
      : oldAttempt;
    assert.equal(filteredOld, null);
    const afterResetRes = mergeLateServerProgress(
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
        attempts: [oldAttempt],
        latestAttempt: filteredOld,
        paperWrongs: [],
        wrongQuestionIds: [],
      },
      { paper }
    );
    assert.deepEqual(afterResetRes.answers, {});
    assert.equal(afterResetRes.writingText, "");
    assert.equal(afterResetRes.shouldApplySnapshot, false);
    assert.equal(afterResetRes.snapshot, null);
    assert.equal(afterResetRes.paperAttempts.length, 1);

    // Post-reset attempt is newer -> restored normally
    const filteredNew = isAttemptBeforeReset(resetAt, newAttempt.submittedAt)
      ? null
      : newAttempt;
    assert.ok(filteredNew);
    const postResetRes = mergeLateServerProgress(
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
        attempts: [newAttempt, oldAttempt],
        latestAttempt: filteredNew,
        paperWrongs: [],
        wrongQuestionIds: [],
      },
      { paper }
    );
    assert.equal(postResetRes.answers[firstQ.id], "B");
    assert.equal(postResetRes.writingText, "Fresh post-reset essay");
    assert.equal(postResetRes.shouldApplySnapshot, true);
    assert.ok(postResetRes.snapshot);
  });
});

describe("5. PracticeWorkspace source guards", () => {
  it("integrates deferred wrong-mode gate, reset-marker checks in hydration + late-merge + performReset, and keeps all B3/B4 guards", () => {
    const src = readSrc("src/components/practice/PracticeWorkspace.tsx");

    // Deferred wrong mode
    assert.ok(src.includes("resolveDeferredWrongMode"));
    assert.ok(src.includes("pendingUrlModeRef"));
    assert.ok(src.includes("userChangedModeRef"));
    assert.ok(src.includes("appliedMeRevision"));

    const modeChangeIdx = src.indexOf("const handleModeChange =");
    assert.ok(modeChangeIdx > 0);
    const modeChangeSlice = src.slice(modeChangeIdx, modeChangeIdx + 300);
    assert.ok(
      modeChangeSlice.includes("userChangedModeRef.current = true"),
      "handleModeChange must mark userChangedModeRef.current = true"
    );

    // Reset marker checked in mount hydration & late-merge & written in performReset
    assert.ok(src.includes("getResetMarkerKey"));
    assert.ok(src.includes("isAttemptBeforeReset"));
    assert.ok(src.includes("readResetMarker"));

    const resetIdx = src.indexOf("const performReset = () =>");
    assert.ok(resetIdx > 0);
    const resetSlice = src.slice(resetIdx, resetIdx + 1800);
    assert.ok(
      resetSlice.includes("localStorage.setItem(resetMarkerKey"),
      "performReset must persist resetMarkerKey"
    );
    assert.ok(
      resetSlice.includes("localStorage.removeItem(pendingStorageKey)"),
      "performReset must remove pendingStorageKey when distinct from storageKey"
    );

    // Switching parts must never wipe writingText/translationText outside performReset
    const clearWritingMatches = src.match(/setWritingText\(""\)/g) ?? [];
    const clearTranslationMatches = src.match(/setTranslationText\(""\)/g) ?? [];
    assert.equal(clearWritingMatches.length, 1);
    assert.equal(clearTranslationMatches.length, 1);

    // Preserve all B3/B4 guards and anti-native-popup rules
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
      assert.ok(src.includes(marker), `PracticeWorkspace missing B3/B4 guard: ${marker}`);
    }
    assert.equal(src.includes("window.confirm("), false);
    assert.equal(src.includes("window.alert("), false);
    assert.equal(src.includes("window.prompt("), false);
  });
});

describe("6. ConfirmDialog safety guards", () => {
  it("focuses cancel button on open, closes on Escape, and never autoFocuses confirm button", () => {
    const src = readSrc("src/components/practice/SubmitConfirmSheet.tsx");
    const dialogIdx = src.indexOf("export function ConfirmDialog(");
    assert.ok(dialogIdx > 0);
    const dialogSrc = src.slice(dialogIdx);

    assert.ok(dialogSrc.includes("cancelRef"));
    assert.ok(dialogSrc.includes("cancelRef.current?.focus()"));
    assert.ok(dialogSrc.includes('e.key === "Escape"'));
    assert.equal(dialogSrc.includes("autoFocus"), false);
  });
});

describe("7. Anonymous empty-state & zero-DB /review guards", () => {
  it("skips ensureDbReady() on /review when identity is null", () => {
    const src = readSrc("src/app/review/page.tsx");
    assert.ok(
      src.includes("identity ? await ensureDbReady() : null"),
      "/review must guard ensureDbReady() behind identity"
    );
    assert.equal(
      src.includes("const db = await ensureDbReady();"),
      false,
      "/review must not call ensureDbReady() unconditionally"
    );
  });

  it("provides clear onboarding empty states in ReviewClient, HomeOverview, and DrillClient", () => {
    const reviewSrc = readSrc("src/components/review/ReviewClient.tsx");
    assert.ok(reviewSrc.includes("无需先注册"));
    assert.ok(reviewSrc.includes("去练一套完整卷"));
    assert.ok(reviewSrc.includes("<Link"));
    assert.ok(
      reviewSrc.includes('href="/"') ||
        reviewSrc.includes('href="/drill?topic=careful_reading"')
    );
    assert.ok(reviewSrc.includes('href="/drill?topic=careful_reading"'));

    const homeSrc = readSrc("src/components/home/HomeOverview.tsx");
    assert.ok(homeSrc.includes("还没开始"));
    assert.ok(homeSrc.includes("无需先注册"));
    assert.ok(homeSrc.includes("stats.totalAttempts === 0"));

    const drillSrc = readSrc("src/components/drill/DrillClient.tsx");
    assert.ok(drillSrc.includes("你还没有错题"));
    assert.ok(drillSrc.includes("查看全部真题篇目"));
    assert.ok(drillSrc.includes("isNoWrongsEmptyState"));
  });
});

describe("8. Meta, robots, sitemap, and manifest guards", () => {
  it("keeps /lab out of robots.ts and sitemap.ts and wires manifest + metadataBase + appleWebApp in layout.tsx", () => {
    const robotsSrc = readSrc("src/app/robots.ts");
    assert.equal(robotsSrc.includes("/lab"), false, "robots.ts must not mention /lab");
    assert.ok(robotsSrc.includes('"/api/"'));

    const sitemapSrc = readSrc("src/app/sitemap.ts");
    assert.equal(sitemapSrc.includes("/lab"), false, "sitemap.ts must not mention /lab");

    const layoutSrc = readSrc("src/app/layout.tsx");
    assert.ok(layoutSrc.includes("metadataBase"));
    assert.ok(layoutSrc.includes("manifest"));
    assert.ok(layoutSrc.includes("themeColor"));
    assert.ok(layoutSrc.includes("appleWebApp"));

    const manifestPath = path.join(ROOT, "src/app/manifest.ts");
    assert.equal(fs.existsSync(manifestPath), true, "src/app/manifest.ts must exist");
    const manifestSrc = readSrc("src/app/manifest.ts");
    assert.ok(manifestSrc.includes("display"));
    assert.ok(manifestSrc.includes("/icon.svg"));
  });
});

describe("9. Dependencies & redline guards", () => {
  it("keeps exact 9 runtime dependencies and registers b1–b5 in scripts.test", () => {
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
    assert.ok(pkg.scripts.test.includes("scripts/b5-listening-empty-state.test.ts"));
  });
});
