import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Static per-question reviews ("精析") stored at content/reviews/<paperId>.json.
 *
 * A review file is pinned to the paper's contentHash (see ./hash.ts). When the paper's
 * pedagogical content changes, the hash changes and the stale review is ignored
 * (treated as "no review") instead of showing explanations for different content.
 *
 * NOTE: keep this module free of `@/` runtime imports so scripts run via tsx can use it.
 */

export const REVIEWS_DIR = path.join(process.cwd(), "content", "reviews");

const SAFE_ID_RE = /^[a-z0-9-]+$/;
const CONTENT_HASH_RE = /^[a-f0-9]{16}$/;

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "must be a real calendar date");

export const ReviewSourceSchema = z.enum(["human", "upstream"]);

export const ParaphrasePairSchema = z.object({
  source: z.string().trim().min(1),
  option: z.string().trim().min(1),
  note: z.string().trim().min(1).optional(),
});

export const QuestionReviewSchema = z.object({
  summary: z.string().trim().min(1),
  steps: z.array(z.string().trim().min(1)),
  optionNotes: z
    .record(
      z
        .string()
        .trim()
        .min(1)
        .transform((v) => v.toUpperCase()),
      z.string().trim().min(1)
    )
    .optional(),
  paraphrases: z.array(ParaphrasePairSchema).optional(),
  source: ReviewSourceSchema,
  reviewedAt: IsoDateSchema,
});

export const PaperReviewFileSchema = z.object({
  paperId: z.string().regex(SAFE_ID_RE, "paperId must be kebab-case"),
  contentHash: z
    .string()
    .regex(CONTENT_HASH_RE, "contentHash must be 16 lowercase hex chars"),
  updatedAt: IsoDateSchema,
  questions: z.record(z.string().min(1), QuestionReviewSchema),
});

export type ReviewSource = z.infer<typeof ReviewSourceSchema>;
/** Per-question static review returned by POST /api/answer-check. */
export type Review = z.infer<typeof QuestionReviewSchema>;
export type PaperReviewFile = z.infer<typeof PaperReviewFileSchema>;

export interface ReadReviewOptions {
  /** Override content/reviews (used by assertions). */
  reviewsDir?: string;
}

export function getReviewFilePath(
  paperId: string,
  reviewsDir: string = REVIEWS_DIR
): string | null {
  if (!SAFE_ID_RE.test(paperId)) return null;
  const root = path.resolve(reviewsDir);
  const full = path.resolve(root, `${paperId}.json`);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

export type ParseReviewResult =
  | { ok: true; review: PaperReviewFile }
  | { ok: false; reason: "missing" | "invalid_json" | "invalid_schema"; detail?: string };

/**
 * Reads and schema-validates a review file without checking the content hash.
 * Shared by the runtime loader, build-content and validate-paper.
 */
export function parseReviewFile(filePath: string): ParseReviewResult {
  if (!fs.existsSync(filePath)) return { ok: false, reason: "missing" };
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch (err) {
    return {
      ok: false,
      reason: "invalid_json",
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  const parsed = PaperReviewFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "invalid_schema",
      detail: parsed.error.issues
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; "),
    };
  }
  return { ok: true, review: parsed.data };
}

const cache = new Map<string, { mtimeMs: number; size: number; result: ParseReviewResult }>();
const warned = new Set<string>();

/** Warn once per (file version, problem) so repeated answer-check calls don't spam logs. */
function warnOnce(filePath: string, problem: string, message: string): void {
  const version = cache.get(filePath)?.mtimeMs ?? 0;
  const key = `${filePath}:${version}:${problem}`;
  if (warned.has(key)) return;
  if (warned.size > 500) warned.clear();
  warned.add(key);
  console.warn(message);
}

function parseReviewFileCached(filePath: string): ParseReviewResult {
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
  const result = parseReviewFile(filePath);
  cache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, result });
  return result;
}

/**
 * Loads content/reviews/<paperId>.json for the given paper content hash.
 *
 * Never throws: returns null when the file is missing, unreadable, schema-invalid,
 * belongs to another paper, or is stale (contentHash mismatch). Problems other than
 * "missing" are reported with console.warn.
 */
export function readReviewForPaper(
  paperId: string,
  paperContentHash: string,
  options: ReadReviewOptions = {}
): PaperReviewFile | null {
  const filePath = getReviewFilePath(paperId, options.reviewsDir);
  if (!filePath) return null;

  let result: ParseReviewResult;
  try {
    result = parseReviewFileCached(filePath);
  } catch (err) {
    console.warn(`[reviews] Failed to read ${filePath}:`, err);
    return null;
  }

  if (!result.ok) {
    if (result.reason !== "missing") {
      warnOnce(
        filePath,
        result.reason,
        `[reviews] Ignoring ${paperId}.json (${result.reason})${result.detail ? `: ${result.detail}` : ""}`
      );
    }
    return null;
  }

  const review = result.review;
  if (review.paperId !== paperId) {
    warnOnce(
      filePath,
      "paper_id_mismatch",
      `[reviews] Ignoring ${paperId}.json: paperId field is "${review.paperId}"`
    );
    return null;
  }
  if (review.contentHash !== paperContentHash) {
    warnOnce(
      filePath,
      `stale:${paperContentHash}`,
      `[reviews] Ignoring stale ${paperId}.json: contentHash ${review.contentHash} != paper ${paperContentHash}`
    );
    return null;
  }
  return review;
}
