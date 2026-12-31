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
