import fs from "node:fs";
import path from "node:path";
import {
  PaperSchema,
  type ObjectiveQuestion,
  type Paper,
} from "@/lib/schema/paper";
import { readContentText } from "@/lib/content/store";
import { resolvePaperAudio } from "./audio";
import { readPapersManifest } from "./manifest";
import type { PaperAudioStatus } from "./types";

export type { PaperAudioStatus };

export const PAPERS_DIR = path.join(process.cwd(), "content", "papers");

export interface PaperSummary {
  id: string;
  examType: "cet4" | "cet6";
  title: string;
  year: number;
  month: number;
  setNumber: number;
  difficulty: "easy" | "medium" | "hard";
  tags: string[];
  description?: string;
  counts: {
    writing: number;
    listeningUnits: number;
    listeningQuestions: number;
    readingUnits: number;
    readingQuestions: number;
    translation: number;
    totalObjectiveQuestions: number;
  };
  hasAudio: boolean;
  audioStatus: PaperAudioStatus;
  missingAudioUnits: number;
}

export interface FlattenedObjectiveQuestion {
  paperId: string;
  paperTitle: string;
  partType: "listening" | "reading";
  subType:
    | "section_a"
    | "section_b"
    | "section_c"
    | "banked_cloze"
    | "long_reading"
    | "careful_reading";
  unitId: string;
  unitTitle: string;
  question: ObjectiveQuestion;
  weight: number;
}

const SAFE_ID_RE = /^[a-z0-9-]+$/;

export function isValidPaperId(id: string): boolean {
  return SAFE_ID_RE.test(id);
}

export async function loadPaperById(paperId: string): Promise<Paper | null> {
  if (!isValidPaperId(paperId)) return null;
  const raw = await readContentText(`papers/${paperId}/paper.json`);
  if (raw === null) return null;

  const parsed = PaperSchema.safeParse(
    JSON.parse(raw.replace(/^\uFEFF/, ""))
  );
  if (!parsed.success) {
    console.error(`[paper-loader] Invalid paper.json for "${paperId}":`, parsed.error.issues);
    return null;
  }
  return parsed.data;
}

export function listPaperSummaries(): PaperSummary[] {
  // Reads the build-time paper manifest and audio manifest: no per-request parsing of 38 paper.json files.
  const manifest = readPapersManifest();
  return manifest.papers
    .filter((p) => p.published && !p.hidden)
    .map((p) => {
      const hasListening = p.counts.listeningUnits > 0;
      const resolvedAudio = resolvePaperAudio(p.id);
      const hasMappedAudio =
        resolvedAudio.status === "ok" || Boolean(resolvedAudio.entry);

      let audioStatus: PaperAudioStatus;
      if (!hasListening) {
        audioStatus = "reading_only";
      } else if (resolvedAudio.status === "disabled") {
        audioStatus = "disabled";
      } else if (p.completeness === "partial_audio") {
        audioStatus = "partial";
      } else if (hasMappedAudio) {
        audioStatus = "complete";
      } else {
        audioStatus = "missing";
      }

      const hasAudio =
        hasListening &&
        (audioStatus === "complete" || audioStatus === "partial");

      return {
        id: p.id,
        examType: p.examType,
        title: p.title,
        year: p.year,
        month: p.month,
        setNumber: p.setNumber,
        difficulty: p.difficulty,
        tags: p.tags,
        description: p.description,
        counts: {
          writing: p.counts.writing,
          listeningUnits: p.counts.listeningUnits,
          listeningQuestions: p.counts.listeningQuestions,
          readingUnits: p.counts.readingUnits,
          readingQuestions: p.counts.readingQuestions,
          translation: p.counts.translation,
          totalObjectiveQuestions: p.counts.totalObjectiveQuestions,
        },
        hasAudio,
        audioStatus,
        missingAudioUnits:
          !hasListening || audioStatus === "complete" || audioStatus === "disabled"
            ? 0
            : p.missingAudioUnits ?? p.counts.listeningUnits,
      } satisfies PaperSummary;
    });
}

export async function resolvePaperAudioPath(
  paperId: string,
  fileName?: string | null
): Promise<{ filePath: string; contentType: string } | null> {
  if (!isValidPaperId(paperId)) return null;
  const paper = await loadPaperById(paperId);
  if (!paper) return null;

  const targetFile =
    fileName?.trim() ||
    paper.parts.listening?.audioFile ||
    paper.parts.listening?.units.find((u) => Boolean(u.audioFile))?.audioFile ||
    "audio.mp3";

  // Reject path traversal
  if (
    targetFile.includes("..") ||
    path.isAbsolute(targetFile) ||
    targetFile.includes("\\")
  ) {
    return null;
  }

  const paperDir = path.resolve(PAPERS_DIR, paperId);
  const fullPath = path.resolve(paperDir, targetFile);
  if (!fullPath.startsWith(paperDir) || !fs.existsSync(fullPath)) {
    return null;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType =
    ext === ".mp3"
      ? "audio/mpeg"
      : ext === ".wav"
        ? "audio/wav"
        : ext === ".ogg"
          ? "audio/ogg"
          : ext === ".m4a"
            ? "audio/mp4"
            : "application/octet-stream";

  return { filePath: fullPath, contentType };
}

function defaultWeightFor(
  subType: FlattenedObjectiveQuestion["subType"]
): number {
  switch (subType) {
    case "section_a":
    case "section_b":
    case "long_reading":
      return 7.1;
    case "section_c":
    case "careful_reading":
      return 14.2;
    case "banked_cloze":
      return 3.55;
  }
}

export function flattenObjectiveQuestions(
  paper: Paper
): FlattenedObjectiveQuestion[] {
  const result: FlattenedObjectiveQuestion[] = [];

  paper.parts.listening?.units.forEach((unit) => {
    unit.questions.forEach((question) => {
      result.push({
        paperId: paper.id,
        paperTitle: paper.title,
        partType: "listening",
        subType: unit.section,
        unitId: unit.id,
        unitTitle: `${unit.sectionLabel} · ${unit.title}`,
        question,
        weight: question.scoreWeight ?? defaultWeightFor(unit.section),
      });
    });
  });

  paper.parts.reading?.units.forEach((unit) => {
    unit.questions.forEach((question) => {
      result.push({
        paperId: paper.id,
        paperTitle: paper.title,
        partType: "reading",
        subType: unit.type,
        unitId: unit.id,
        unitTitle: `${unit.sectionLabel} · ${unit.title}`,
        question,
        weight: question.scoreWeight ?? defaultWeightFor(unit.type),
      });
    });
  });

  return result;
}
