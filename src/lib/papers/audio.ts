import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import bundledAudioManifest from "../../../content/audio-manifest.json";

export type PaperAudioRuntimeStatus = "ok" | "missing" | "disabled";

export const AudioManifestEntrySchema = z.object({
  key: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  durationSec: z.number().nonnegative(),
  faststart: z.boolean(),
});

export const AudioManifestFileSchema = z.object({
  schemaVersion: z.number().int().positive().default(1),
  papers: z.record(z.string(), AudioManifestEntrySchema).default({}),
});

export type AudioManifestEntry = z.infer<typeof AudioManifestEntrySchema>;
export type AudioManifestFile = z.infer<typeof AudioManifestFileSchema>;

export interface ResolvedPaperAudio {
  status: PaperAudioRuntimeStatus;
  audioUrl: string | null;
  durationSec: number | null;
  entry: AudioManifestEntry | null;
}

export const AUDIO_MANIFEST_PATH = path.join(
  process.cwd(),
  "content",
  "audio-manifest.json"
);

const PAPERS_DIR = path.join(process.cwd(), "content", "papers");
const SAFE_ID_RE = /^[a-z0-9-]+$/;

/**
 * Hard kill-switch for audio playback. Enabled by default unless AUDIO_ENABLED=false.
 */
export function isAudioEnabled(): boolean {
  return process.env.AUDIO_ENABLED?.trim().toLowerCase() !== "false";
}

/**
 * Returns the configured R2/CDN public base URL with trailing slashes stripped.
 */
export function getAudioBaseUrl(): string {
  return process.env.AUDIO_BASE_URL?.trim().replace(/\/+$/, "") ?? "";
}

/**
 * Joins an audio base URL and an object key with a single slash.
 */
export function joinAudioUrl(baseUrl: string, key: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanKey = key.replace(/^\/+/, "");
  return `${cleanBase}/${cleanKey}`;
}

function readBundledAudioManifest(): AudioManifestFile {
  const parsed = AudioManifestFileSchema.safeParse(bundledAudioManifest);
  if (!parsed.success) {
    console.warn(
      "[audio-manifest] Invalid bundled content/audio-manifest.json:",
      parsed.error.issues
    );
    return { schemaVersion: 1, papers: {} };
  }
  return parsed.data;
}

/**
 * Reads and validates content/audio-manifest.json. Returns an empty manifest when missing/invalid.
 *
 * On Workers the project directory is not readable, so the copy bundled at build time is used.
 */
export function readAudioManifest(): AudioManifestFile {
  let exists = false;
  try {
    exists = fs.existsSync(AUDIO_MANIFEST_PATH);
  } catch {
    exists = false;
  }
  if (!exists) return readBundledAudioManifest();
  try {
    const raw = JSON.parse(
      fs.readFileSync(AUDIO_MANIFEST_PATH, "utf8").replace(/^\uFEFF/, "")
    ) as unknown;
    const parsed = AudioManifestFileSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn(
        "[audio-manifest] Invalid content/audio-manifest.json:",
        parsed.error.issues
      );
      return { schemaVersion: 1, papers: {} };
    }
    return parsed.data;
  } catch (err) {
    console.warn("[audio-manifest] Failed to read audio-manifest.json:", err);
    return { schemaVersion: 1, papers: {} };
  }
}

/**
 * Writes content/audio-manifest.json with deterministically sorted paper keys.
 */
export function writeAudioManifest(manifest: AudioManifestFile): void {
  const sortedPapers: Record<string, AudioManifestEntry> = {};
  for (const id of Object.keys(manifest.papers).sort()) {
    sortedPapers[id] = manifest.papers[id];
  }
  const normalized: AudioManifestFile = {
    schemaVersion: manifest.schemaVersion || 1,
    papers: sortedPapers,
  };
  fs.mkdirSync(path.dirname(AUDIO_MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(
    AUDIO_MANIFEST_PATH,
    `${JSON.stringify(normalized, null, 2)}\n`,
    "utf8"
  );
}

function resolveLocalManifestFallbackUrl(
  paperId: string,
  entryKey: string
): string | null {
  if (!SAFE_ID_RE.test(paperId)) return null;
  const fileName = path.posix.basename(entryKey);
  if (
    !fileName ||
    fileName.includes("..") ||
    fileName.includes("/") ||
    fileName.includes("\\")
  ) {
    return null;
  }
  const paperDir = path.resolve(PAPERS_DIR, paperId);
  const fullPath = path.resolve(paperDir, fileName);
  if (!fullPath.startsWith(paperDir) || !fs.existsSync(fullPath)) {
    return null;
  }
  return `/api/papers/${encodeURIComponent(paperId)}/audio?file=${encodeURIComponent(fileName)}`;
}

export interface ResolvePaperAudioOptions {
  /** Inject a manifest instead of reading content/audio-manifest.json (used by assertions). */
  manifest?: AudioManifestFile;
}

/**
 * Resolves the three-state audio availability for a paper from content/audio-manifest.json
 * and AUDIO_ENABLED / AUDIO_BASE_URL environment variables.
 *
 * - disabled: AUDIO_ENABLED=false
 * - ok: AUDIO_ENABLED !== false AND manifest entry exists AND a playable URL resolves
 *   (AUDIO_BASE_URL is set, or the manifest file exists locally under content/papers/<id>/)
 * - missing: otherwise (no manifest entry, or an entry without any resolvable URL)
 */
export function resolvePaperAudio(
  paperId: string,
  options: ResolvePaperAudioOptions = {}
): ResolvedPaperAudio {
  const enabled = isAudioEnabled();
  const manifest = options.manifest ?? readAudioManifest();
  const entry = manifest.papers[paperId] ?? null;

  if (!enabled) {
    return {
      status: "disabled",
      audioUrl: null,
      durationSec: entry?.durationSec ?? null,
      entry,
    };
  }

  if (!entry) {
    return {
      status: "missing",
      audioUrl: null,
      durationSec: null,
      entry: null,
    };
  }

  const baseUrl = getAudioBaseUrl();
  const audioUrl = baseUrl
    ? joinAudioUrl(baseUrl, entry.key)
    : resolveLocalManifestFallbackUrl(paperId, entry.key);

  if (!audioUrl) {
    // The manifest knows about the upload, but this runtime has neither AUDIO_BASE_URL
    // nor a local copy of the file, so nothing is playable. Report "missing" so the page
    // shows the no-audio banner and the "read the transcript" fallback.
    // durationSec is deliberately null (same as the no-entry case): there is no playable
    // source whose length the UI could show. `entry` is still returned for diagnostics.
    return {
      status: "missing",
      audioUrl: null,
      durationSec: null,
      entry,
    };
  }

  return {
    status: "ok",
    audioUrl,
    durationSec: entry.durationSec,
    entry,
  };
}
