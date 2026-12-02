import fs from "node:fs";
import path from "node:path";
import {
  PaperSchema,
  resolveUnitAudioFile,
  type ObjectiveQuestion,
  type Paper,
} from "@/lib/schema/paper";

export const PAPERS_DIR = path.join(process.cwd(), "content", "papers");

export type PaperAudioStatus = "complete" | "partial" | "missing";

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

export function loadPaperById(paperId: string): Paper | null {
  if (!isValidPaperId(paperId)) return null;
  const jsonPath = path.join(PAPERS_DIR, paperId, "paper.json");
  if (!fs.existsSync(jsonPath)) return null;

  const raw = JSON.parse(
    fs.readFileSync(jsonPath, "utf8").replace(/^\uFEFF/, "")
  );
  const parsed = PaperSchema.safeParse(raw);
  if (!parsed.success) {
    console.error(`[paper-loader] Invalid paper.json for "${paperId}":`, parsed.error.issues);
    return null;
  }
  return parsed.data;
}

export function listPaperSummaries(): PaperSummary[] {
  if (!fs.existsSync(PAPERS_DIR)) return [];

  const entries = fs.readdirSync(PAPERS_DIR, { withFileTypes: true });
  const summaries: PaperSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidPaperId(entry.name)) continue;
    const paper = loadPaperById(entry.name);
    if (!paper) continue;

    const listeningUnits = paper.parts.listening?.units ?? [];
    const readingUnits = paper.parts.reading?.units ?? [];
    const listeningQuestions = listeningUnits.reduce(
      (sum, u) => sum + u.questions.length,
      0
    );
    const readingQuestions = readingUnits.reduce(
      (sum, u) => sum + u.questions.length,
      0
    );

    const paperDir = path.resolve(PAPERS_DIR, entry.name);
    let mountedExistingUnits = 0;
    for (const u of listeningUnits) {
      const rel = resolveUnitAudioFile(u, paper.parts.listening);
      if (
        rel &&
        !rel.includes("..") &&
        !path.isAbsolute(rel) &&
        !rel.includes("\\")
      ) {
        const target = path.resolve(paperDir, rel);
        if (target.startsWith(paperDir) && fs.existsSync(target)) {
          mountedExistingUnits += 1;
        }
      }
    }

    const missingAudioUnits = Math.max(
      0,
      listeningUnits.length - mountedExistingUnits
    );
    const hasAudio = mountedExistingUnits > 0;
    const audioStatus: PaperAudioStatus =
      listeningUnits.length === 0 || missingAudioUnits === 0
        ? "complete"
        : mountedExistingUnits === 0
          ? "missing"
          : "partial";

    summaries.push({
      id: paper.id,
      examType: paper.examType,
      title: paper.title,
      year: paper.year,
      month: paper.month,
      setNumber: paper.setNumber,
      difficulty: paper.difficulty,
      tags: paper.tags,
      description: paper.description,
      counts: {
        writing: paper.parts.writing ? 1 : 0,
        listeningUnits: listeningUnits.length,
        listeningQuestions,
        readingUnits: readingUnits.length,
        readingQuestions,
        translation: paper.parts.translation ? 1 : 0,
        totalObjectiveQuestions: listeningQuestions + readingQuestions,
      },
      hasAudio,
      audioStatus,
      missingAudioUnits,
    });
  }

  return summaries.sort((a, b) => {
    // Place real past papers ahead of the demo sample paper
    const aSample = a.id === "sample-cet4" ? 1 : 0;
    const bSample = b.id === "sample-cet4" ? 1 : 0;
    if (aSample !== bSample) return aSample - bSample;
    if (b.year !== a.year) return b.year - a.year;
    if (b.month !== a.month) return b.month - a.month;
    return a.setNumber - b.setNumber;
  });
}

export function resolvePaperAudioPath(
  paperId: string,
  fileName?: string | null
): { filePath: string; contentType: string } | null {
  if (!isValidPaperId(paperId)) return null;
  const paper = loadPaperById(paperId);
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
