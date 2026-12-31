import type { StudyMode } from "@/lib/practice/modes";

export interface DeferredWrongModeInput {
  urlMode: StudyMode | null;
  meSettled: boolean;
  userChangedMode: boolean;
  unresolvedWrongCount: number;
}

export type DeferredWrongModeAction =
  | "wait"
  | "apply_wrong"
  | "fallback_study"
  | "idle";

export interface DeferredWrongModeDecision {
  action: DeferredWrongModeAction;
  toast?: string;
}

export const EMPTY_WRONG_MODE_TOAST =
  "这篇还没有待攻克的错题；交卷后做错的题会自动记录，已切到精学模式。";

export interface ReviewSnapshotGateInput {
  studyMode: StudyMode;
  urlMode: StudyMode | null;
  meSettled: boolean;
  userChangedMode: boolean;
  unresolvedWrongCount: number;
}

/**
 * Decides whether a full-paper review snapshot should be suppressed so a
 * `?mode=wrong` retest session does not collide with the submitted review UI.
 */
export function shouldSuppressReviewSnapshot(
  input: ReviewSnapshotGateInput
): boolean {
  if (input.studyMode === "wrong") {
    return true;
  }
  if (input.userChangedMode) {
    return false;
  }
  if (input.urlMode !== "wrong") {
    return false;
  }
  const decision = resolveDeferredWrongMode({
    urlMode: input.urlMode,
    meSettled: input.meSettled,
    userChangedMode: input.userChangedMode,
    unresolvedWrongCount: input.unresolvedWrongCount,
  });
  return decision.action === "apply_wrong";
}

/**
 * Decides how a direct `?mode=wrong` navigation should settle once `/api/me/paper`
 * finishes loading. While `meSettled` is false, we wait without showing a false
 * fallback toast; if the user already changed modes manually, we stay idle.
 */
export function resolveDeferredWrongMode(
  input: DeferredWrongModeInput
): DeferredWrongModeDecision {
  if (input.urlMode !== "wrong" || input.userChangedMode) {
    return { action: "idle" };
  }
  if (!input.meSettled) {
    return { action: "wait" };
  }
  if (input.unresolvedWrongCount > 0) {
    return { action: "apply_wrong" };
  }
  return {
    action: "fallback_study",
    toast: EMPTY_WRONG_MODE_TOAST,
  };
}
