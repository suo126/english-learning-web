import { z } from "zod";
import { getBuiltinReadingAnalysis } from "@/lib/ai/reading-analysis-demo";
import {
  ReadingUnitAnalysisSchema,
  type ReadingUnitAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import { readContentText } from "@/lib/content/store";

const SAFE_PAPER_ID_RE = /^[a-z0-9-]+$/;
const SAFE_UNIT_ID_RE = /^[a-zA-Z0-9_-]+$/;

const PaperReadingAnalysisFileSchema = z.object({
  paperId: z.string().min(1),
  schemaVersion: z.number().int().positive().default(1),
  updatedAt: z.string().default(""),
  units: z.record(z.string(), ReadingUnitAnalysisSchema).default({}),
});

export type PaperReadingAnalysisFile = z.infer<
  typeof PaperReadingAnalysisFileSchema
>;

const parsedFileCache = new Map<string, PaperReadingAnalysisFile | null>();

/**
 * Loads pre-generated Reading v2 coach analysis for a specific paper+unit from
 * R2 `CONTENT` bucket (or local `content/reading-analysis/<paperId>.json` in dev),
 * falling back to the built-in `sample-cet4` demo analysis.
 */
export async function loadReadingUnitAnalysis(
  paperId: string,
  unitId: string
): Promise<ReadingUnitAnalysis | null> {
  if (!SAFE_PAPER_ID_RE.test(paperId) || !SAFE_UNIT_ID_RE.test(unitId)) {
    return null;
  }

  const builtin = getBuiltinReadingAnalysis(paperId, unitId);
  if (builtin) return builtin;

  if (parsedFileCache.has(paperId)) {
    const cached = parsedFileCache.get(paperId);
    return cached?.units[unitId] ?? null;
  }

  const raw = await readContentText(`reading-analysis/${paperId}.json`);
  if (!raw) {
    parsedFileCache.set(paperId, null);
    return null;
  }

  try {
    const json = JSON.parse(raw.replace(/^\uFEFF/, "")) as unknown;
    const parsed = PaperReadingAnalysisFileSchema.safeParse(json);
    if (!parsed.success || parsed.data.paperId !== paperId) {
      console.warn(
        `[reading-analysis] Invalid analysis payload for "${paperId}"`
      );
      parsedFileCache.set(paperId, null);
      return null;
    }
    parsedFileCache.set(paperId, parsed.data);
    return parsed.data.units[unitId] ?? null;
  } catch (err) {
    console.error(`[reading-analysis] Failed to parse "${paperId}":`, err);
    parsedFileCache.set(paperId, null);
    return null;
  }
}
