import fs from "node:fs";
import path from "node:path";
import type {
  ClientPaper,
  PaperManifestEntry,
  PapersManifest,
} from "./types";

const GENERATED_DIR = path.join(process.cwd(), "src", "generated");
const MANIFEST_PATH = path.join(GENERATED_DIR, "papers-manifest.json");
const SESSIONS_DIR = path.join(GENERATED_DIR, "sessions");
const SAFE_ID_RE = /^[a-z0-9-]+$/;

let cachedManifest: PapersManifest | null = null;

export function readPapersManifest(): PapersManifest {
  if (cachedManifest && process.env.NODE_ENV === "production") {
    return cachedManifest;
  }
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(
      `[manifest] Missing ${MANIFEST_PATH}. Run "pnpm prebuild" (scripts/build-content.ts) first.`
    );
  }
  const raw = fs.readFileSync(MANIFEST_PATH, "utf8").replace(/^\uFEFF/, "");
  const parsed = JSON.parse(raw) as PapersManifest;
  cachedManifest = parsed;
  return parsed;
}

export function listVisibleManifestEntries(): PaperManifestEntry[] {
  const manifest = readPapersManifest();
  return manifest.papers.filter((p) => p.published && !p.hidden);
}

export function getManifestEntryById(
  paperId: string
): PaperManifestEntry | null {
  if (!SAFE_ID_RE.test(paperId)) return null;
  const manifest = readPapersManifest();
  return manifest.papers.find((p) => p.id === paperId) ?? null;
}

export function getDefaultPaperId(): string {
  const manifest = readPapersManifest();
  return manifest.defaultPaperId || "sample-cet4";
}

export function readSanitizedSessionPaper(paperId: string): ClientPaper | null {
  if (!SAFE_ID_RE.test(paperId)) return null;
  const sessionPath = path.join(SESSIONS_DIR, `${paperId}.json`);
  if (!fs.existsSync(sessionPath)) return null;
  const raw = fs.readFileSync(sessionPath, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw) as ClientPaper;
}
