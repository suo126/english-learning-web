import { getContentCacheVersion, readContentText } from "@/lib/content/store";
import { PaperReviewFileSchema, type PaperReviewFile } from "./reviews";

const SAFE_ID_RE = /^[a-z0-9-]+$/;

let reviewCacheVersion = -1;
const parsedReviewCache = new Map<string, PaperReviewFile | null>();

function syncReviewCache(): void {
  const version = getContentCacheVersion();
  if (reviewCacheVersion !== version) {
    parsedReviewCache.clear();
    reviewCacheVersion = version;
  }
}

/**
 * Runtime (Workers-compatible) reader for content/reviews/<paperId>.json.
 *
 * The review files are mirrored into the private `CONTENT` R2 bucket at deploy time
 * (see scripts/upload-content.ts), so this does not touch the filesystem. It applies
 * the same checks as readReviewForPaper: valid schema, matching paperId and a
 * contentHash that still matches the paper.
 */
export async function readReviewForPaperFromStore(
  paperId: string,
  paperContentHash: string
): Promise<PaperReviewFile | null> {
  if (!SAFE_ID_RE.test(paperId)) return null;
  syncReviewCache();

  let review: PaperReviewFile | null;
  if (parsedReviewCache.has(paperId)) {
    review = parsedReviewCache.get(paperId) ?? null;
  } else {
    const raw = await readContentText(`reviews/${paperId}.json`);
    if (raw === null) return null;

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch (err) {
      console.warn(`[reviews] Failed to parse reviews/${paperId}.json:`, err);
      return null;
    }

    const parsed = PaperReviewFileSchema.safeParse(parsedJson);
    if (!parsed.success) {
      console.warn(
        `[reviews] Ignoring ${paperId}.json (invalid_schema):`,
        parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")
      );
      return null;
    }

    review = parsed.data;
    parsedReviewCache.set(paperId, review);
  }

  if (!review) return null;
  if (review.paperId !== paperId) return null;
  if (review.contentHash !== paperContentHash) return null;
  return review;
}
