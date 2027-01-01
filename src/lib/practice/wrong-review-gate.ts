export interface RewrongQuestionLike {
  id: string;
  answer: string;
}

export interface WrongReviewGateInput {
  rewrongIds: string[];
  viewedIds: string[];
  dismissed: boolean;
}

export interface WrongReviewGateResult {
  allow: boolean;
  unviewedIds: string[];
  firstUnviewedId: string | null;
}

/**
 * Normalize an objective answer key for comparison across reading & listening.
 * Matches AnswerReviewPanel's normalization: trim, strip whitespace, uppercase.
 */
export function normalizeWrongAnswer(v: string | undefined): string {
  return (v ?? "").trim().replace(/\s+/g, "").toUpperCase();
}

/**
 * Collect question IDs that were answered during wrong-mode retest and are still wrong.
 * Unanswered questions (empty or whitespace-only) are excluded.
 */
export function collectRewrongQuestionIds(
  questions: RewrongQuestionLike[],
  answers: Record<string, string | undefined>
): string[] {
  const rewrongIds: string[] = [];
  for (const q of questions) {
    const normalizedUser = normalizeWrongAnswer(answers[q.id]);
    if (!normalizedUser) continue;
    const normalizedCorrect = normalizeWrongAnswer(q.answer);
    if (normalizedUser !== normalizedCorrect) {
      rewrongIds.push(q.id);
    }
  }
  return rewrongIds;
}

/**
 * Decide whether an exit / retry / step-past action may proceed immediately
 * or should show the soft review hint bar.
 */
export function resolveWrongReviewGate(
  input: WrongReviewGateInput
): WrongReviewGateResult {
  if (input.dismissed) {
    return { allow: true, unviewedIds: [], firstUnviewedId: null };
  }

  const viewedSet = new Set(input.viewedIds);
  const seen = new Set<string>();
  const unviewedIds: string[] = [];

  for (const id of input.rewrongIds) {
    if (seen.has(id) || viewedSet.has(id)) continue;
    seen.add(id);
    unviewedIds.push(id);
  }

  if (unviewedIds.length === 0) {
    return { allow: true, unviewedIds: [], firstUnviewedId: null };
  }

  return {
    allow: false,
    unviewedIds,
    firstUnviewedId: unviewedIds[0],
  };
}

/**
 * Preserve existing open review panel IDs and append every re-wrong ID not already present.
 */
export function mergeAutoOpenRewrongIds(
  existingOpenIds: string[],
  rewrongIds: string[]
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const id of existingOpenIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  for (const id of rewrongIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }

  return merged;
}

/**
 * True only when the workspace is in wrong-mode post-submission retest review state.
 */
export function isWrongRetestState(
  studyMode: string,
  unitSubmitted: boolean
): boolean {
  return studyMode === "wrong" && unitSubmitted;
}
