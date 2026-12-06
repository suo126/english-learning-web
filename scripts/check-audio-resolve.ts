/**
 * Assertions for resolvePaperAudio's runtime status matrix.
 *
 *   pnpm exec tsx scripts/check-audio-resolve.ts
 *
 * Covers: ok / missing (no manifest entry) / missing (entry but no AUDIO_BASE_URL and
 * no local file) / disabled. Uses an injected manifest so content/audio-manifest.json
 * is never read or written.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  resolvePaperAudio,
  type AudioManifestEntry,
  type AudioManifestFile,
} from "../src/lib/papers/audio";

const SAMPLE_ID = "sample-cet4";
const GHOST_ID = "zz-audio-check-no-such-paper";

function entryFor(key: string): AudioManifestEntry {
  return {
    key,
    bytes: 1024,
    sha256: "0".repeat(64),
    durationSec: 120.5,
    faststart: true,
  };
}

const manifest: AudioManifestFile = {
  schemaVersion: 1,
  papers: {
    [SAMPLE_ID]: entryFor(`cet4/${SAMPLE_ID}/audio.wav`),
    [GHOST_ID]: entryFor(`cet4/${GHOST_ID}/audio.mp3`),
  },
};

function withEnv(
  env: { AUDIO_ENABLED?: string; AUDIO_BASE_URL?: string },
  fn: () => void
): void {
  const prev = {
    AUDIO_ENABLED: process.env.AUDIO_ENABLED,
    AUDIO_BASE_URL: process.env.AUDIO_BASE_URL,
  };
  const apply = (key: "AUDIO_ENABLED" | "AUDIO_BASE_URL", value?: string) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  apply("AUDIO_ENABLED", env.AUDIO_ENABLED);
  apply("AUDIO_BASE_URL", env.AUDIO_BASE_URL);
  try {
    fn();
  } finally {
    apply("AUDIO_ENABLED", prev.AUDIO_ENABLED);
    apply("AUDIO_BASE_URL", prev.AUDIO_BASE_URL);
  }
}

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`[PASS] ${name}`);
}

// 1a. ok: manifest entry + AUDIO_BASE_URL -> CDN URL
check("ok (manifest entry + AUDIO_BASE_URL)", () =>
  withEnv({ AUDIO_BASE_URL: "https://cdn.example.com/audio/" }, () => {
    const r = resolvePaperAudio(SAMPLE_ID, { manifest });
    assert.equal(r.status, "ok");
    assert.equal(
      r.audioUrl,
      `https://cdn.example.com/audio/cet4/${SAMPLE_ID}/audio.wav`
    );
    assert.equal(r.durationSec, 120.5);
    assert.ok(r.entry);
  })
);

// 1b. ok: manifest entry + no AUDIO_BASE_URL + local file present -> local API URL
const sampleWav = path.join(process.cwd(), "content", "papers", SAMPLE_ID, "audio.wav");
if (fs.existsSync(sampleWav)) {
  check("ok (manifest entry + local file fallback)", () =>
    withEnv({}, () => {
      const r = resolvePaperAudio(SAMPLE_ID, { manifest });
      assert.equal(r.status, "ok");
      assert.equal(
        r.audioUrl,
        `/api/papers/${SAMPLE_ID}/audio?file=audio.wav`
      );
      assert.equal(r.durationSec, 120.5);
    })
  );
} else {
  console.log(`[SKIP] ok (local file fallback): ${sampleWav} not present`);
}

// 2. missing: no manifest entry at all
check("missing (no manifest entry)", () =>
  withEnv({ AUDIO_BASE_URL: "https://cdn.example.com" }, () => {
    const r = resolvePaperAudio(SAMPLE_ID, {
      manifest: { schemaVersion: 1, papers: {} },
    });
    assert.equal(r.status, "missing");
    assert.equal(r.audioUrl, null);
    assert.equal(r.durationSec, null);
    assert.equal(r.entry, null);
  })
);

// 3. missing: manifest entry exists, but no AUDIO_BASE_URL and no local file
check("missing (entry present, no AUDIO_BASE_URL, no local file)", () =>
  withEnv({}, () => {
    const r = resolvePaperAudio(GHOST_ID, { manifest });
    assert.equal(r.status, "missing");
    assert.equal(r.audioUrl, null);
    assert.equal(r.durationSec, null);
    assert.ok(r.entry, "entry is still returned for diagnostics");
  })
);

// 3b. Path-traversal style ids never resolve to a local file
check("missing (unsafe paper id never resolves locally)", () =>
  withEnv({}, () => {
    const r = resolvePaperAudio("../sample-cet4", {
      manifest: {
        schemaVersion: 1,
        papers: { "../sample-cet4": entryFor("audio.wav") },
      },
    });
    assert.equal(r.status, "missing");
    assert.equal(r.audioUrl, null);
  })
);

// 4. disabled: AUDIO_ENABLED=false wins over everything
check("disabled (AUDIO_ENABLED=false)", () =>
  withEnv(
    { AUDIO_ENABLED: "false", AUDIO_BASE_URL: "https://cdn.example.com" },
    () => {
      const r = resolvePaperAudio(SAMPLE_ID, { manifest });
      assert.equal(r.status, "disabled");
      assert.equal(r.audioUrl, null);
      assert.equal(r.durationSec, 120.5);
    }
  )
);

console.log(`[check-audio-resolve] ${passed} assertion groups passed.`);
