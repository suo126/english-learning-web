import type { ReadingWrongRecord, UnitAttemptRecord } from "@/lib/practice/types";
import type { Paper } from "@/lib/schema/paper";
import {
  gradeObjectiveSubmission,
  type ScoreReport,
  type SkippablePaperPart,
} from "@/lib/scoring/cet4";

export interface DraftSource {
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds: string[];
  readingHighlights: Record<string, string[]>;
  writingText: string;
  translationText: string;
  elapsedSec: number;
  listeningTimes: Record<string, number>;
}

export interface LateAttemptSummary extends UnitAttemptRecord {
  eliminatedJson: string;
}

export interface LateUnresolvedWrongItem {
  questionId: string;
  unitId: string;
}

export interface LateProgressCurrentState {
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds: string[];
  writingText: string;
  translationText: string;
  elapsedSec: number;
  paperAttempts: UnitAttemptRecord[];
  paperWrongs: ReadingWrongRecord[];
  unresolvedWrongs: LateUnresolvedWrongItem[];
  hasSubmissionSnapshot: boolean;
  hasUserEditedSinceMount: boolean;
}

export interface LateServerProgressInput {
  attempts: UnitAttemptRecord[];
  latestAttempt: LateAttemptSummary | null;
  paperWrongs: ReadingWrongRecord[];
  wrongQuestionIds: string[];
}

export interface LateHydrateSnapshot {
  report: ScoreReport;
  meta: { scope: "full" };
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  flaggedQuestionIds: string[];
  writingText: string;
  translationText: string;
  elapsedSec: number;
  skippedParts: SkippablePaperPart[];
  submittedAt: string;
}

export interface MergeLateServerProgressOptions {
  paper: Paper;
  localDraft?: DraftSource | null;
}

export interface MergeLateServerProgressResult {
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  writingText: string;
  translationText: string;
  paperAttempts: UnitAttemptRecord[];
  paperWrongs: ReadingWrongRecord[];
  unresolvedWrongs: LateUnresolvedWrongItem[];
  shouldApplySnapshot: boolean;
  snapshot: LateHydrateSnapshot | null;
}

function safeNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

function dedupeStrings(lists: Array<readonly string[] | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const item of list) {
      if (typeof item !== "string" || item.length === 0) continue;
      if (!seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
  }
  return out;
}

function mergeStringArrayRecord(
  primary?: Record<string, string[]>,
  secondary?: Record<string, string[]>
): Record<string, string[]> {
  const keys = new Set<string>([
    ...Object.keys(primary ?? {}),
    ...Object.keys(secondary ?? {}),
  ]);
  const out: Record<string, string[]> = {};
  for (const key of keys) {
    const merged = dedupeStrings([primary?.[key], secondary?.[key]]);
    if (merged.length > 0) {
      out[key] = merged;
    }
  }
  return out;
}

function mergeNonEmptyStringRecord(
  primary?: Record<string, string>,
  secondary?: Record<string, string>
): Record<string, string> {
  const keys = new Set<string>([
    ...Object.keys(secondary ?? {}),
    ...Object.keys(primary ?? {}),
  ]);
  const out: Record<string, string> = {};
  for (const key of keys) {
    const pVal = primary?.[key];
    if (typeof pVal === "string" && pVal.trim().length > 0) {
      out[key] = pVal;
      continue;
    }
    const sVal = secondary?.[key];
    if (typeof sVal === "string" && sVal.trim().length > 0) {
      out[key] = sVal;
    }
  }
  return out;
}

function pickNonEmptyText(primary?: string, secondary?: string): string {
  if (typeof primary === "string" && primary.trim().length > 0) {
    return primary;
  }
  if (typeof secondary === "string" && secondary.trim().length > 0) {
    return secondary;
  }
  return "";
}

function mergeListeningTimes(
  primary?: Record<string, number>,
  secondary?: Record<string, number>
): Record<string, number> {
  const keys = new Set<string>([
    ...Object.keys(primary ?? {}),
    ...Object.keys(secondary ?? {}),
  ]);
  const out: Record<string, number> = {};
  for (const key of keys) {
    const pVal = primary?.[key];
    const sVal = secondary?.[key];
    const pSafe =
      typeof pVal === "number" && Number.isFinite(pVal) && pVal >= 0
        ? pVal
        : null;
    const sSafe =
      typeof sVal === "number" && Number.isFinite(sVal) && sVal >= 0
        ? sVal
        : null;
    if (pSafe !== null && sSafe !== null) {
      out[key] = Math.max(pSafe, sSafe);
    } else if (pSafe !== null) {
      out[key] = pSafe;
    } else if (sSafe !== null) {
      out[key] = sSafe;
    }
  }
  return out;
}

export function createEmptyDraftSource(): DraftSource {
  return {
    answers: {},
    eliminated: {},
    flaggedQuestionIds: [],
    readingHighlights: {},
    writingText: "",
    translationText: "",
    elapsedSec: 0,
    listeningTimes: {},
  };
}

/**
 * Returns true if the draft contains any user-entered content worth persisting
 * or restoring (ignoring a bare elapsedSec timer tick).
 */
export function hasMeaningfulDraftContent(
  draft: Partial<DraftSource> | null | undefined
): boolean {
  if (!draft) return false;
  if (
    draft.answers &&
    Object.values(draft.answers).some(
      (v) => typeof v === "string" && v.trim().length > 0
    )
  ) {
    return true;
  }
  if (
    draft.eliminated &&
    Object.values(draft.eliminated).some(
      (list) => Array.isArray(list) && list.length > 0
    )
  ) {
    return true;
  }
  if (Array.isArray(draft.flaggedQuestionIds) && draft.flaggedQuestionIds.length > 0) {
    return true;
  }
  if (
    draft.readingHighlights &&
    Object.values(draft.readingHighlights).some(
      (list) => Array.isArray(list) && list.length > 0
    )
  ) {
    return true;
  }
  if (typeof draft.writingText === "string" && draft.writingText.trim().length > 0) {
    return true;
  }
  if (
    typeof draft.translationText === "string" &&
    draft.translationText.trim().length > 0
  ) {
    return true;
  }
  if (
    draft.listeningTimes &&
    Object.values(draft.listeningTimes).some(
      (sec) => typeof sec === "number" && Number.isFinite(sec) && sec > 0
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Merges two draft payloads using strict "non-empty primary wins" semantics so
 * an empty or timer-only draft can never wipe out existing answers or essays.
 */
export function mergeDraftSources(
  primary: Partial<DraftSource> | null | undefined,
  secondary: Partial<DraftSource> | null | undefined
): DraftSource {
  return {
    answers: mergeNonEmptyStringRecord(primary?.answers, secondary?.answers),
    eliminated: mergeStringArrayRecord(
      primary?.eliminated,
      secondary?.eliminated
    ),
    flaggedQuestionIds: dedupeStrings([
      primary?.flaggedQuestionIds,
      secondary?.flaggedQuestionIds,
    ]),
    readingHighlights: mergeStringArrayRecord(
      primary?.readingHighlights,
      secondary?.readingHighlights
    ),
    writingText: pickNonEmptyText(primary?.writingText, secondary?.writingText),
    translationText: pickNonEmptyText(
      primary?.translationText,
      secondary?.translationText
    ),
    elapsedSec: Math.max(
      safeNonNeg(primary?.elapsedSec),
      safeNonNeg(secondary?.elapsedSec)
    ),
    listeningTimes: mergeListeningTimes(
      primary?.listeningTimes,
      secondary?.listeningTimes
    ),
  };
}

function mergeAttemptsById(
  current: UnitAttemptRecord[],
  server: UnitAttemptRecord[]
): UnitAttemptRecord[] {
  if (current.length === 0) return [...server];
  if (server.length === 0) return [...current];
  const byId = new Map<string, UnitAttemptRecord>();
  for (const item of current) {
    byId.set(item.id, item);
  }
  for (const item of server) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.submittedAt.localeCompare(a.submittedAt)
  );
}

function mergePaperWrongs(
  current: ReadingWrongRecord[],
  server: ReadingWrongRecord[]
): ReadingWrongRecord[] {
  if (current.length === 0) return [...server];
  if (server.length === 0) return [...current];
  const byQuestion = new Map<string, ReadingWrongRecord>();
  for (const item of current) {
    byQuestion.set(item.questionId, item);
  }
  for (const item of server) {
    if (!byQuestion.has(item.questionId)) {
      byQuestion.set(item.questionId, item);
    }
  }
  return Array.from(byQuestion.values());
}

function mergeUnresolvedWrongs(
  current: LateUnresolvedWrongItem[],
  mergedPaperWrongs: ReadingWrongRecord[],
  serverWrongQuestionIds: string[]
): LateUnresolvedWrongItem[] {
  const byQuestion = new Map<string, LateUnresolvedWrongItem>();
  for (const item of current) {
    byQuestion.set(item.questionId, item);
  }
  const knownStatuses = new Map<string, string>();
  for (const item of mergedPaperWrongs) {
    knownStatuses.set(item.questionId, item.status);
    if (item.status === "unresolved" && !byQuestion.has(item.questionId)) {
      byQuestion.set(item.questionId, {
        questionId: item.questionId,
        unitId: item.unitId,
      });
    }
  }
  for (const qId of serverWrongQuestionIds) {
    if (!qId || byQuestion.has(qId)) continue;
    if (knownStatuses.get(qId) === "resolved") continue;
    byQuestion.set(qId, { questionId: qId, unitId: "" });
  }
  return Array.from(byQuestion.values());
}

/**
 * Safely merges late-arriving `/api/me/paper` server progress into the active
 * PracticeWorkspace state without overwriting user input or abruptly switching
 * into review mode after the user has already started interacting.
 */
export function mergeLateServerProgress(
  current: LateProgressCurrentState,
  server: LateServerProgressInput,
  opts: MergeLateServerProgressOptions
): MergeLateServerProgressResult {
  let attemptObjective: Record<string, string> = {};
  let attemptWriting = "";
  let attemptTranslation = "";
  let attemptEliminated: Record<string, string[]> = {};

  if (server.latestAttempt) {
    try {
      const parsed = JSON.parse(server.latestAttempt.answersJson) as {
        objective?: Record<string, string>;
        subjective?: { writingText?: string; translationText?: string };
      };
      if (parsed.objective && typeof parsed.objective === "object") {
        attemptObjective = parsed.objective;
      }
      if (typeof parsed.subjective?.writingText === "string") {
        attemptWriting = parsed.subjective.writingText;
      }
      if (typeof parsed.subjective?.translationText === "string") {
        attemptTranslation = parsed.subjective.translationText;
      }
    } catch {
      // ignore malformed attempt JSON
    }

    try {
      const parsedElim = JSON.parse(
        server.latestAttempt.eliminatedJson
      ) as Record<string, string[]>;
      if (parsedElim && typeof parsedElim === "object") {
        attemptEliminated = parsedElim;
      }
    } catch {
      // ignore malformed eliminated JSON
    }
  }

  // Priority: current in-memory edits > local user-scoped draft > server history
  const answersWithDraft = mergeNonEmptyStringRecord(
    current.answers,
    opts.localDraft?.answers
  );
  const mergedAnswers = mergeNonEmptyStringRecord(
    answersWithDraft,
    attemptObjective
  );

  const eliminatedWithDraft = mergeStringArrayRecord(
    current.eliminated,
    opts.localDraft?.eliminated
  );
  const mergedEliminated = mergeStringArrayRecord(
    eliminatedWithDraft,
    attemptEliminated
  );

  const mergedWriting = pickNonEmptyText(
    pickNonEmptyText(current.writingText, opts.localDraft?.writingText),
    attemptWriting
  );
  const mergedTranslation = pickNonEmptyText(
    pickNonEmptyText(current.translationText, opts.localDraft?.translationText),
    attemptTranslation
  );

  const mergedAttempts = mergeAttemptsById(
    current.paperAttempts,
    server.attempts
  );
  const mergedWrongs = mergePaperWrongs(current.paperWrongs, server.paperWrongs);
  const mergedUnresolved = mergeUnresolvedWrongs(
    current.unresolvedWrongs,
    mergedWrongs,
    server.wrongQuestionIds
  );

  let shouldApplySnapshot = false;
  let snapshot: LateHydrateSnapshot | null = null;

  if (
    !current.hasUserEditedSinceMount &&
    !current.hasSubmissionSnapshot &&
    server.latestAttempt &&
    server.latestAttempt.scope === "full"
  ) {
    const reconstructedReport = gradeObjectiveSubmission(
      opts.paper,
      mergedAnswers,
      "full",
      {
        subjective: {
          writingText: mergedWriting,
          translationText: mergedTranslation,
        },
      }
    );
    shouldApplySnapshot = true;
    snapshot = {
      report: reconstructedReport,
      meta: { scope: "full" },
      answers: mergedAnswers,
      eliminated: mergedEliminated,
      flaggedQuestionIds: [...current.flaggedQuestionIds],
      writingText: mergedWriting,
      translationText: mergedTranslation,
      elapsedSec: safeNonNeg(current.elapsedSec),
      skippedParts: reconstructedReport.skippedParts,
      submittedAt: server.latestAttempt.submittedAt,
    };
  }

  return {
    answers: mergedAnswers,
    eliminated: mergedEliminated,
    writingText: mergedWriting,
    translationText: mergedTranslation,
    paperAttempts: mergedAttempts,
    paperWrongs: mergedWrongs,
    unresolvedWrongs: mergedUnresolved,
    shouldApplySnapshot,
    snapshot,
  };
}
