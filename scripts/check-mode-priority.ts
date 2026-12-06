import assert from "node:assert/strict";
import {
  applyModeAvailability,
  resolvePreferredMode,
} from "../src/lib/practice/modes";

// Four-layer priority: URL > paper > global default > legacy unit > study.
assert.equal(
  resolvePreferredMode({
    urlMode: "study",
    unitMode: "wrong",
    paperMode: "exam",
    defaultMode: "analysis",
  }),
  "study",
  "URL ?mode= must win over every stored preference"
);

assert.equal(
  resolvePreferredMode({
    urlMode: null,
    unitMode: "wrong",
    paperMode: "exam",
    defaultMode: "study",
  }),
  "exam",
  "per-paper preference must beat the legacy per-unit key"
);

assert.equal(
  resolvePreferredMode({
    urlMode: null,
    unitMode: null,
    paperMode: "exam",
    defaultMode: "study",
  }),
  "exam",
  "per-paper preference wins over the global default"
);

assert.equal(
  resolvePreferredMode({
    urlMode: null,
    unitMode: null,
    paperMode: null,
    defaultMode: "analysis",
  }),
  "analysis",
  "global default is used when the paper has no preference"
);

assert.equal(
  resolvePreferredMode({
    urlMode: null,
    unitMode: null,
    paperMode: null,
    defaultMode: null,
  }),
  "study",
  "first-time visitors land on study"
);

assert.equal(
  resolvePreferredMode({
    urlMode: null,
    unitMode: "analysis",
    paperMode: null,
    defaultMode: null,
  }),
  "analysis",
  "legacy per-unit key only fills in when paper/global records are absent"
);

// Explicit fallback when a remembered mode cannot be served by this paper.
const examWithoutAudio = applyModeAvailability("exam", {
  unresolvedWrongCount: 0,
  examAudioAvailable: false,
});
assert.equal(examWithoutAudio.mode, "exam");
assert.equal(examWithoutAudio.examNeedsSkipConfirm, true);
assert.equal(examWithoutAudio.wrongFallbackNotice, false);

const examWithAudio = applyModeAvailability("exam", {
  unresolvedWrongCount: 0,
  examAudioAvailable: true,
});
assert.equal(examWithAudio.mode, "exam");
assert.equal(examWithAudio.examNeedsSkipConfirm, false);

const wrongWithoutWrongs = applyModeAvailability("wrong", {
  unresolvedWrongCount: 0,
  examAudioAvailable: true,
});
assert.equal(wrongWithoutWrongs.mode, "study");
assert.equal(wrongWithoutWrongs.wrongFallbackNotice, true);

const wrongWithWrongs = applyModeAvailability("wrong", {
  unresolvedWrongCount: 3,
  examAudioAvailable: true,
});
assert.equal(wrongWithWrongs.mode, "wrong");
assert.equal(wrongWithWrongs.wrongFallbackNotice, false);

console.log("[check-mode-priority] All assertions passed.");
