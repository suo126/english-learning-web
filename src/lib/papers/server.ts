import fs from "node:fs";
import path from "node:path";
import { PaperSchema, type ObjectiveQuestion, type Paper, type Sentence } from "@/lib/schema/paper";
import { computePaperContentHash } from "./hash";

const PAPERS_DIR = path.join(process.cwd(), "content", "papers");
const SAFE_ID_RE = /^[a-z0-9-]+$/;

export interface LoadedPaperForScoring {
  paper: Paper;
  published: boolean;
  contentHash: string;
}

export interface ScoredQuestionLocation {
  partType: "listening" | "reading";
  unitId: string;
  question: ObjectiveQuestion;
  evidenceSentenceIds: string[];
  audioRange: { startMs: number; endMs: number } | null;
}

/**
 * Loads a paper from content/papers/<paperId>/paper.json for server-side scoring.
 * Strictly validates paperId format and guards against path traversal.
 */
export function loadPaperForScoring(
  paperId: string
): LoadedPaperForScoring | null {
  if (!SAFE_ID_RE.test(paperId)) return null;
  if (paperId.includes("..") || paperId.includes("/") || paperId.includes("\\")) {
    return null;
  }

  const papersRoot = path.resolve(PAPERS_DIR);
  const paperDir = path.resolve(papersRoot, paperId);
  if (!paperDir.startsWith(papersRoot + path.sep)) return null;

  const jsonPath = path.resolve(paperDir, "paper.json");
  if (!jsonPath.startsWith(paperDir + path.sep) || !fs.existsSync(jsonPath)) {
    return null;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(jsonPath, "utf8").replace(/^\uFEFF/, ""));
  } catch (err) {
    console.error(`[paper-server] Failed to parse paper.json for "${paperId}":`, err);
    return null;
  }

  const parsed = PaperSchema.safeParse(raw);
  if (!parsed.success) {
    console.error(
      `[paper-server] Invalid paper.json for "${paperId}":`,
      parsed.error.issues
    );
    return null;
  }

  const rawObj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const published = rawObj?.published !== false;
  const contentHash = computePaperContentHash(parsed.data);

  return {
    paper: parsed.data,
    published,
    contentHash,
  };
}

/**
 * Finds an objective question across listening and reading units and computes
 * evidence sentence ids + listening audioRange (from evidence sentence timestamps).
 */
export function findObjectiveQuestionForScoring(
  paper: Paper,
  questionId: string
): ScoredQuestionLocation | null {
  for (const unit of paper.parts.listening?.units ?? []) {
    const question = unit.questions.find((q) => q.id === questionId);
    if (!question) continue;

    const evidenceSentenceIds = question.evidenceSentenceIds ?? [];
    const sentenceById = new Map<string, Sentence>();
    for (const para of unit.transcript) {
      for (const s of para.sentences) {
        sentenceById.set(s.id, s);
      }
    }

    const timedEvidence = evidenceSentenceIds
      .map((id) => sentenceById.get(id))
      .filter(
        (s): s is Sentence & { startMs: number; endMs: number } =>
          Boolean(s) &&
          typeof s!.startMs === "number" &&
          typeof s!.endMs === "number" &&
          s!.endMs > s!.startMs
      );

    const audioRange =
      timedEvidence.length > 0
        ? {
            startMs: Math.min(...timedEvidence.map((s) => s.startMs)),
            endMs: Math.max(...timedEvidence.map((s) => s.endMs)),
          }
        : null;

    return {
      partType: "listening",
      unitId: unit.id,
      question,
      evidenceSentenceIds,
      audioRange,
    };
  }

  for (const unit of paper.parts.reading?.units ?? []) {
    const question = unit.questions.find((q) => q.id === questionId);
    if (!question) continue;

    return {
      partType: "reading",
      unitId: unit.id,
      question,
      evidenceSentenceIds: question.evidenceSentenceIds ?? [],
      audioRange: null,
    };
  }

  return null;
}
