export const DRAFT_SAVED_AT_MAX_LEN = 40;

export interface DraftInput {
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds: string[];
  readingHighlights: Record<string, string[]>;
  writingText: string;
  translationText: string;
  elapsedSec: number;
  listeningTimes?: Record<string, number>;
  savedAt?: string;
}

export interface DraftPayload {
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds: string[];
  readingHighlights: Record<string, string[]>;
  writingText: string;
  translationText: string;
  elapsedSec: number;
  listeningTimes: Record<string, number>;
  savedAt: string;
}

export interface ParsedDraft {
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds: string[];
  readingHighlights: Record<string, string[]>;
  writingText: string;
  translationText: string;
  elapsedSec: number;
  listeningTimes: Record<string, number>;
  savedAt: string | null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeStringRecord(value: unknown): Record<string, string> {
  if (!isPlainRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeStringArrayRecord(value: unknown): Record<string, string[]> {
  if (!isPlainRecord(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(value)) {
    if (Array.isArray(v)) {
      out[k] = v.filter((item): item is string => typeof item === "string");
    }
  }
  return out;
}

function sanitizeNumberRecord(value: unknown): Record<string, number> {
  if (!isPlainRecord(value)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeSavedAt(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, DRAFT_SAVED_AT_MAX_LEN);
}

export function buildDraftPayload(input: DraftInput): DraftPayload {
  const savedAt =
    sanitizeSavedAt(input.savedAt) ??
    new Date().toISOString().slice(0, DRAFT_SAVED_AT_MAX_LEN);
  return {
    answers: sanitizeStringRecord(input.answers),
    eliminated: sanitizeStringArrayRecord(input.eliminated),
    flaggedQuestionIds: Array.isArray(input.flaggedQuestionIds)
      ? input.flaggedQuestionIds.filter(
          (id): id is string => typeof id === "string"
        )
      : [],
    readingHighlights: sanitizeStringArrayRecord(input.readingHighlights),
    writingText: typeof input.writingText === "string" ? input.writingText : "",
    translationText:
      typeof input.translationText === "string" ? input.translationText : "",
    elapsedSec:
      typeof input.elapsedSec === "number" &&
      Number.isFinite(input.elapsedSec) &&
      input.elapsedSec >= 0
        ? input.elapsedSec
        : 0,
    listeningTimes: sanitizeNumberRecord(input.listeningTimes),
    savedAt,
  };
}

export function parseDraftPayload(raw: string | null): ParsedDraft | null {
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed)) return null;

  return {
    answers: sanitizeStringRecord(parsed.answers),
    eliminated: sanitizeStringArrayRecord(parsed.eliminated),
    flaggedQuestionIds: Array.isArray(parsed.flaggedQuestionIds)
      ? parsed.flaggedQuestionIds.filter(
          (id): id is string => typeof id === "string"
        )
      : [],
    readingHighlights: sanitizeStringArrayRecord(parsed.readingHighlights),
    writingText:
      typeof parsed.writingText === "string" ? parsed.writingText : "",
    translationText:
      typeof parsed.translationText === "string" ? parsed.translationText : "",
    elapsedSec:
      typeof parsed.elapsedSec === "number" &&
      Number.isFinite(parsed.elapsedSec) &&
      parsed.elapsedSec >= 0
        ? parsed.elapsedSec
        : 0,
    listeningTimes: sanitizeNumberRecord(parsed.listeningTimes),
    savedAt: sanitizeSavedAt(parsed.savedAt),
  };
}

export function shouldFlushOnVisibility(state: string): boolean {
  return state === "hidden";
}

export function hasRestoredSubjectiveDraft(parsed: ParsedDraft | null): {
  writing: boolean;
  translation: boolean;
} {
  if (!parsed) {
    return { writing: false, translation: false };
  }
  return {
    writing: parsed.writingText.trim().length > 0,
    translation: parsed.translationText.trim().length > 0,
  };
}
