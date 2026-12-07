import { readContentText } from "@/lib/content/store";
import {
  parseTranslationText,
  resolveParsedTranslation,
  type TranslationReadResult,
} from "./translations";

const SAFE_ID_RE = /^[a-z0-9-]+$/;

/**
 * Runtime (Workers-compatible) reader for content/translations/<paperId>.json.
 *
 * The translation files are mirrored into the private `CONTENT` R2 bucket at deploy time
 * (see scripts/upload-content.mjs), so this does not touch the filesystem directly on
 * Workers. It applies the same checks as readTranslationForPaper: valid schema, matching
 * paperId, and a contentHash that matches the paper.
 */
export async function readTranslationForPaperFromStore(
  paperId: string,
  paperContentHash: string
): Promise<TranslationReadResult> {
  if (!SAFE_ID_RE.test(paperId)) {
    console.warn(`[translations] Invalid paperId "${paperId}"`);
    return { status: "invalid" };
  }

  let raw: string | null;
  try {
    raw = await readContentText(`translations/${paperId}.json`);
  } catch (err) {
    console.warn(`[translations] Failed to read translations/${paperId}.json:`, err);
    return { status: "invalid" };
  }

  if (raw === null) return { status: "missing" };

  const parsed = parseTranslationText(raw);
  return resolveParsedTranslation(
    parsed,
    paperId,
    paperContentHash,
    `translations/${paperId}.json`
  );
}
