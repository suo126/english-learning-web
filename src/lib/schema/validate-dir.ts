import fs from "node:fs";
import path from "node:path";
import { readAudioManifest } from "../papers/audio";
import {
  PaperSchema,
  resolveUnitAudioFile,
  validatePaperIntegrity,
  type Paper,
  type PaperValidationIssue,
} from "./paper";

export interface DirectoryValidationResult {
  ok: boolean;
  folderId: string;
  paper?: Paper;
  issues: PaperValidationIssue[];
  stats?: {
    totalObjectiveQuestions: number;
    listeningUnits: number;
    listeningQuestions: number;
    readingUnits: number;
    readingQuestions: number;
    timestampedListeningUnits: number;
    standaloneAudioUnits: number;
    missingAudioUnits: number;
    audioStatus: "complete" | "partial" | "missing";
  };
}

export interface DirectoryValidationOptions {
  /**
   * When true, an audio reference that has no local file is accepted if
   * content/audio-manifest.json lists the paper (audio is hosted on R2/CDN).
   */
  allowRemoteAudio?: boolean;
}

/**
 * Validates a raw JSON object as a Paper and checks all referenced audio files
 * against `assetDir` (used by both `validate-paper.ts` and `batch-convert.ts`).
 */
export function validatePaperObjectWithAssets(
  raw: unknown,
  assetDir: string,
  expectedFolderId: string,
  options: DirectoryValidationOptions = {}
): DirectoryValidationResult {
  const parsed = PaperSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      folderId: expectedFolderId,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join(".") || "<root>",
        message: issue.message,
      })),
    };
  }

  const paper = parsed.data;
  const issues = validatePaperIntegrity(paper, expectedFolderId);

  // Verify every audio file referenced by listening part / units exists in assetDir
  const resolvedDir = path.resolve(assetDir);
  const checkedAudio = new Set<string>();
  const checkAudioRef = (relAudio: string, refPath: string) => {
    if (checkedAudio.has(relAudio)) return;
    checkedAudio.add(relAudio);
    if (
      relAudio.includes("..") ||
      path.isAbsolute(relAudio) ||
      relAudio.includes("\\")
    ) {
      issues.push({
        path: refPath,
        message: `Unsafe audio file path "${relAudio}"`,
      });
      return;
    }
    const target = path.resolve(resolvedDir, relAudio);
    if (!target.startsWith(resolvedDir) || !fs.existsSync(target)) {
      if (options.allowRemoteAudio && readAudioManifest().papers[expectedFolderId]) {
        // Audio lives in the R2 bucket (content/audio-manifest.json), not in the repo.
        return;
      }
      issues.push({
        path: refPath,
        message: `Audio file "${relAudio}" not found inside ${expectedFolderId}/ and no content/audio-manifest.json entry for "${expectedFolderId}"`,
      });
    }
  };

  if (paper.parts.listening?.audioFile) {
    checkAudioRef(paper.parts.listening.audioFile, "parts.listening.audioFile");
  }

  paper.parts.listening?.units.forEach((unit, idx) => {
    const audioFile = resolveUnitAudioFile(unit, paper.parts.listening);
    if (audioFile) {
      checkAudioRef(audioFile, `parts.listening.units[${idx}].audioFile`);
    }
  });

  if (issues.length > 0) {
    return { ok: false, folderId: expectedFolderId, paper, issues };
  }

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
  const totalObjectiveQuestions = listeningQuestions + readingQuestions;

  const timestampedListeningUnits = listeningUnits.filter((u) =>
    u.transcript.some((p) =>
      p.sentences.some(
        (s) => s.startMs !== undefined && s.endMs !== undefined
      )
    )
  ).length;

  const standaloneAudioUnits = listeningUnits.filter(
    (u) =>
      Boolean(u.audioFile) &&
      u.audioStartMs === undefined &&
      u.audioEndMs === undefined
  ).length;

  const missingAudioUnits = listeningUnits.filter(
    (u) => !resolveUnitAudioFile(u, paper.parts.listening)
  ).length;

  const audioStatus: "complete" | "partial" | "missing" =
    listeningUnits.length === 0 || missingAudioUnits === 0
      ? "complete"
      : missingAudioUnits === listeningUnits.length
        ? "missing"
        : "partial";

  return {
    ok: true,
    folderId: expectedFolderId,
    paper,
    issues: [],
    stats: {
      totalObjectiveQuestions,
      listeningUnits: listeningUnits.length,
      listeningQuestions,
      readingUnits: readingUnits.length,
      readingQuestions,
      timestampedListeningUnits,
      standaloneAudioUnits,
      missingAudioUnits,
      audioStatus,
    },
  };
}

export function validatePaperDirectory(
  dirPath: string,
  options: DirectoryValidationOptions = {}
): DirectoryValidationResult {
  const folderId = path.basename(dirPath);
  const jsonPath = path.join(dirPath, "paper.json");

  if (!fs.existsSync(jsonPath)) {
    return {
      ok: false,
      folderId,
      issues: [{ path: "paper.json", message: "Missing paper.json" }],
    };
  }

  let raw: unknown;
  try {
    const content = fs.readFileSync(jsonPath, "utf8").replace(/^\uFEFF/, "");
    raw = JSON.parse(content);
  } catch (err) {
    return {
      ok: false,
      folderId,
      issues: [
        {
          path: "paper.json",
          message: `Invalid JSON: ${(err as Error).message}`,
        },
      ],
    };
  }

  return validatePaperObjectWithAssets(raw, dirPath, folderId, options);
}
