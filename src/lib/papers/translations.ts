import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Static per-paper translations stored at content/translations/<paperId>.json.
 *
 * A translation file is pinned to the paper's contentHash (see ./hash.ts). When the
 * paper's pedagogical content changes, the hash changes and the stale translation is
 * ignored (reported as "stale") instead of displaying mismatched translations.
 *
 * NOTE: keep this module free of `@/` runtime imports so scripts run via tsx can use it.
 */

export const TRANSLATIONS_DIR = path.join(process.cwd(), "content", "translations");

const SAFE_ID_RE = /^[a-z0-9-]+$/;
const CONTENT_HASH_RE = /^[a-f0-9]{16}$/;

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "must be a real calendar date");

const NormalizedKeyRecordSchema = z.record(
  z
    .string()
    .trim()
    .min(1)
    .transform((v) => v.toUpperCase()),
  z.string().trim().min(1)
);

export const TranslationQuestionSchema = z.object({
  promptZh: z.string().trim().min(1).optional(),
  options: NormalizedKeyRecordSchema.optional(),
});

export const ReadingTranslationSchema = z.object({
  sentences: z.record(z.string().min(1), z.string().trim().min(1)),
  questions: z.record(z.string().min(1), TranslationQuestionSchema),
  wordBank: z.record(z.string().min(1), NormalizedKeyRecordSchema).optional(),
});

export const ListeningTranslationSchema = z.object({
  sentences: z.record(z.string().min(1), z.string().trim().min(1)).optional(),
  questions: z.record(z.string().min(1), TranslationQuestionSchema).optional(),
});

export const PaperTranslationFileSchema = z.object({
  schemaVersion: z.literal(1),
  paperId: z.string().regex(SAFE_ID_RE, "paperId must be kebab-case"),
  contentHash: z
    .string()
    .regex(CONTENT_HASH_RE, "contentHash must be 16 lowercase hex chars"),
  updatedAt: IsoDateSchema,
  reading: ReadingTranslationSchema,
  listening: ListeningTranslationSchema.optional(),
});

export type TranslationQuestion = z.infer<typeof TranslationQuestionSchema>;
export type ReadingTranslation = z.infer<typeof ReadingTranslationSchema>;
export type ListeningTranslation = z.infer<typeof ListeningTranslationSchema>;
export type PaperTranslationFile = z.infer<typeof PaperTranslationFileSchema>;

export interface ReadTranslationOptions {
  /** Override content/translations (used by assertions/tests). */
  translationsDir?: string;
}

export type ParseTranslationResult =
  | { ok: true; translation: PaperTranslationFile }
  | { ok: false; reason: "missing" | "invalid_json" | "invalid_schema"; detail?: string };

export type TranslationReadResult =
  | { status: "ok"; translation: PaperTranslationFile }
  | { status: "missing" }
  | { status: "stale"; expectedHash: string; actualHash: string }
  | { status: "invalid" };

export function getTranslationFilePath(
  paperId: string,
  translationsDir: string = TRANSLATIONS_DIR
): string | null {
  if (!SAFE_ID_RE.test(paperId)) return null;
  const root = path.resolve(translationsDir);
  const full = path.resolve(root, `${paperId}.json`);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

/**
 * Parses and schema-validates raw JSON text for a translation file without checking contentHash.
 */
export function parseTranslationText(rawText: string): ParseTranslationResult {
  let raw: unknown;
  try {
    raw = JSON.parse(rawText.replace(/^\uFEFF/, ""));
  } catch (err) {
    return {
      ok: false,
      reason: "invalid_json",
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  const parsed = PaperTranslationFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "invalid_schema",
      detail: parsed.error.issues
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; "),
    };
  }

  return { ok: true, translation: parsed.data };
}

/**
 * Reads and schema-validates a translation file on disk without checking contentHash.
 */
export function parseTranslationFile(filePath: string): ParseTranslationResult {
  if (!fs.existsSync(filePath)) return { ok: false, reason: "missing" };
  try {
    const text = fs.readFileSync(filePath, "utf8");
    return parseTranslationText(text);
  } catch (err) {
    return {
      ok: false,
      reason: "invalid_json",
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Validates parsed translation text against expected paperId and contentHash.
 * Never throws; logs console.warn for invalid payloads.
 */
export function resolveParsedTranslation(
  parsed: ParseTranslationResult,
  paperId: string,
  paperContentHash: string,
  sourceLabel = `translations/${paperId}.json`
): TranslationReadResult {
  if (!parsed.ok) {
    if (parsed.reason === "missing") return { status: "missing" };
    console.warn(
      `[translations] Ignoring ${sourceLabel} (${parsed.reason})${parsed.detail ? `: ${parsed.detail}` : ""}`
    );
    return { status: "invalid" };
  }

  const translation = parsed.translation;
  if (translation.paperId !== paperId) {
    console.warn(
      `[translations] Ignoring ${sourceLabel}: paperId field is "${translation.paperId}" (expected "${paperId}")`
    );
    return { status: "invalid" };
  }

  if (translation.contentHash !== paperContentHash) {
    return {
      status: "stale",
      expectedHash: paperContentHash,
      actualHash: translation.contentHash,
    };
  }

  return { status: "ok", translation };
}

const cache = new Map<
  string,
  { mtimeMs: number; size: number; result: ParseTranslationResult }
>();
const warned = new Set<string>();

function warnOnce(filePath: string, problem: string, message: string): void {
  const version = cache.get(filePath)?.mtimeMs ?? 0;
  const key = `${filePath}:${version}:${problem}`;
  if (warned.has(key)) return;
  if (warned.size > 500) warned.clear();
  warned.add(key);
  console.warn(message);
}

function parseTranslationFileCached(filePath: string): ParseTranslationResult {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    cache.delete(filePath);
    return { ok: false, reason: "missing" };
  }
  const hit = cache.get(filePath);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) {
    return hit.result;
  }
  const result = parseTranslationFile(filePath);
  cache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, result });
  return result;
}

/**
 * Loads content/translations/<paperId>.json from disk for the given paper content hash.
 *
 * Never throws: returns explicit status ("ok" | "missing" | "stale" | "invalid").
 */
export function readTranslationForPaper(
  paperId: string,
  paperContentHash: string,
  options: ReadTranslationOptions = {}
): TranslationReadResult {
  const filePath = getTranslationFilePath(paperId, options.translationsDir);
  if (!filePath) return { status: "invalid" };

  let result: ParseTranslationResult;
  try {
    result = parseTranslationFileCached(filePath);
  } catch (err) {
    console.warn(`[translations] Failed to read ${filePath}:`, err);
    return { status: "invalid" };
  }

  if (!result.ok) {
    if (result.reason !== "missing") {
      warnOnce(
        filePath,
        result.reason,
        `[translations] Ignoring ${paperId}.json (${result.reason})${result.detail ? `: ${result.detail}` : ""}`
      );
      return { status: "invalid" };
    }
    return { status: "missing" };
  }

  const translation = result.translation;
  if (translation.paperId !== paperId) {
    warnOnce(
      filePath,
      "paper_id_mismatch",
      `[translations] Ignoring ${paperId}.json: paperId field is "${translation.paperId}"`
    );
    return { status: "invalid" };
  }

  if (translation.contentHash !== paperContentHash) {
    warnOnce(
      filePath,
      `stale:${paperContentHash}`,
      `[translations] Ignoring stale ${paperId}.json: contentHash ${translation.contentHash} != paper ${paperContentHash}`
    );
    return {
      status: "stale",
      expectedHash: paperContentHash,
      actualHash: translation.contentHash,
    };
  }

  return { status: "ok", translation };
}
