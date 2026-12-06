export type StudyMode = "study" | "exam" | "analysis" | "reading" | "wrong";

export interface StudyModeMeta {
  id: StudyMode;
  label: string;
  shortLabel: string;
  description: string;
}

export const STUDY_MODE_LIST: StudyModeMeta[] = [
  {
    id: "study",
    label: "精学模式",
    shortLabel: "精学",
    description: "可作答 · 随时查词、看译文与深度解析，交卷后标对错",
  },
  {
    id: "exam",
    label: "考试模式",
    shortLabel: "考试",
    description: "模拟考场 · 交卷前禁用查词/译文/解析，听力强制盲听",
  },
  {
    id: "analysis",
    label: "解析模式",
    shortLabel: "解析",
    description: "不显示作答态 · 直看标准答案、原文定位与深度精析",
  },
  {
    id: "reading",
    label: "阅读模式",
    shortLabel: "阅读",
    description: "只读精学 · 收起题目与底部栏，专注原文/听力与点词查词",
  },
  {
    id: "wrong",
    label: "错题模式",
    shortLabel: "错题",
    description: "仅重考本篇未解决错题（按考试模式），做对自动标已攻克",
  },
];

export function isValidStudyMode(value: string | null | undefined): value is StudyMode {
  return (
    value === "study" ||
    value === "exam" ||
    value === "analysis" ||
    value === "reading" ||
    value === "wrong"
  );
}

/**
 * Maps legacy URL `?mode=` params (`practice` / `review`) to the new 5-mode model.
 */
export function normalizeStudyModeParam(value: string | null | undefined): StudyMode | null {
  if (!value) return null;
  if (isValidStudyMode(value)) return value;
  if (value === "practice") return "study";
  if (value === "review") return "analysis";
  return null;
}

export function getUnitModeStorageKey(paperId: string, unitId: string): string {
  return `cet4-mode:${paperId}:${unitId}`;
}

export const DEFAULT_MODE_STORAGE_KEY = "cet4-default-mode";

export function getPaperModeStorageKey(paperId: string): string {
  return `cet4-paper-mode:${paperId}`;
}

export interface PreferredModeSources {
  urlMode: StudyMode | null;
  unitMode: StudyMode | null;
  paperMode: StudyMode | null;
  defaultMode: StudyMode | null;
}

/**
 * Four-layer mode preference priority:
 * URL ?mode= > per-paper preference > global default > legacy per-unit key > study.
 * The legacy per-unit key only acts as a fallback when no paper/global record exists.
 */
export function resolvePreferredMode(sources: PreferredModeSources): StudyMode {
  return (
    sources.urlMode ??
    sources.paperMode ??
    sources.defaultMode ??
    sources.unitMode ??
    "study"
  );
}

export interface ModeAvailabilityContext {
  unresolvedWrongCount: number;
  examAudioAvailable: boolean;
}

export interface ModeAvailabilityResult {
  mode: StudyMode;
  examNeedsSkipConfirm: boolean;
  wrongFallbackNotice: boolean;
}

/**
 * Explicit fallbacks for remembered modes that the current paper cannot serve:
 * - exam without playable audio keeps requiring the skip-listening confirmation;
 * - wrong without unresolved wrongs falls back to study and reports a notice.
 */
export function applyModeAvailability(
  mode: StudyMode,
  context: ModeAvailabilityContext
): ModeAvailabilityResult {
  if (mode === "wrong" && context.unresolvedWrongCount === 0) {
    return {
      mode: "study",
      examNeedsSkipConfirm: false,
      wrongFallbackNotice: true,
    };
  }
  if (mode === "exam" && !context.examAudioAvailable) {
    return {
      mode: "exam",
      examNeedsSkipConfirm: true,
      wrongFallbackNotice: false,
    };
  }
  return {
    mode,
    examNeedsSkipConfirm: false,
    wrongFallbackNotice: false,
  };
}
