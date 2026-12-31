import type {
  MissingPaperPart,
  PaperAudioStatus,
  PaperCompleteness,
  PaperManifestEntry,
} from "./types";

export const SAMPLE_PAPER_ID = "sample-cet4";

export type CompletenessBadgeTone = "neutral" | "subtle-amber";

export interface PaperCompletenessBadge {
  label: string;
  title: string;
  tone: CompletenessBadgeTone;
  cls: string;
}

export interface PaperClarityInput {
  completeness: PaperCompleteness;
  missingParts: readonly MissingPaperPart[];
  missingAudioUnits?: number;
}

const BADGE_TONE_CLASS: Record<CompletenessBadgeTone, string> = {
  neutral:
    "border border-[var(--paper-border)] bg-[var(--paper-subtle)] text-[var(--ink-muted)]",
  "subtle-amber":
    "border border-amber-200/70 bg-amber-50/60 text-amber-800/85",
};

function makeBadge(
  label: string,
  title: string,
  tone: CompletenessBadgeTone
): PaperCompletenessBadge {
  return {
    label,
    title,
    tone,
    cls: BADGE_TONE_CLASS[tone],
  };
}

function isMissingSubjective(missingParts: readonly MissingPaperPart[]): boolean {
  return (
    missingParts.includes("writing") || missingParts.includes("translation")
  );
}

/**
 * Default display order for the paper library (does not mutate manifest order):
 * 1. sample-cet4 (pinned first as 示例全卷)
 * 2. Complete real papers (`completeness === "full"`), newest first (year desc, month desc, setNumber asc)
 * 3. Incomplete papers, newest first (year desc, month desc, setNumber asc)
 */
export function sortPapersForLibrary<
  T extends Pick<
    PaperManifestEntry,
    "id" | "completeness" | "year" | "month" | "setNumber"
  >,
>(papers: readonly T[]): T[] {
  const rank = (p: T): number => {
    if (p.id === SAMPLE_PAPER_ID) return 0;
    if (p.completeness === "full") return 1;
    return 2;
  };

  return [...papers].sort((a, b) => {
    const rankDiff = rank(a) - rank(b);
    if (rankDiff !== 0) return rankDiff;
    if (b.year !== a.year) return b.year - a.year;
    if (b.month !== a.month) return b.month - a.month;
    if (a.setNumber !== b.setNumber) return a.setNumber - b.setNumber;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Maps a paper's completeness & missing parts to a single restrained badge.
 */
export function getPaperCompletenessBadge(
  paper: PaperClarityInput,
  effectiveAudioStatus?: PaperAudioStatus
): PaperCompletenessBadge {
  if (
    paper.completeness === "full" &&
    effectiveAudioStatus &&
    effectiveAudioStatus !== "complete"
  ) {
    if (effectiveAudioStatus === "partial") {
      return makeBadge(
        "部分音频",
        "部分听力篇目暂无音频，其余部分可正常练习",
        "subtle-amber"
      );
    }
    if (effectiveAudioStatus === "missing") {
      return makeBadge(
        "缺音频",
        "本套暂无听力音频，阅读、写作与翻译可正常练习",
        "subtle-amber"
      );
    }
  }

  switch (paper.completeness) {
    case "full":
      return makeBadge("全卷齐", "听力、阅读、写作、翻译齐全", "neutral");
    case "no_writing":
      return makeBadge(
        "缺写译",
        "包含听力与阅读，暂缺写作与翻译",
        "subtle-amber"
      );
    case "reading_only":
      if (isMissingSubjective(paper.missingParts)) {
        return makeBadge(
          "缺听力·写译",
          "本套暂无听力和写作翻译，可正常练习阅读",
          "neutral"
        );
      }
      return makeBadge(
        "缺听力",
        "本套暂无听力音频，阅读、写作与翻译可正常练习",
        "neutral"
      );
    case "partial_audio":
      return makeBadge(
        "部分音频",
        "本套部分听力篇目暂无音频，其余部分可正常练习",
        "subtle-amber"
      );
    case "no_audio":
      return makeBadge(
        "缺音频",
        "本套暂无听力音频，其余部分可正常练习",
        "subtle-amber"
      );
    case "skeleton":
    default:
      return makeBadge("待补", "本套内容尚待补充", "neutral");
  }
}

export interface CompletenessToggleState {
  fullActive: boolean;
  allActive: boolean;
}

/**
 * Determines active highlight state for the top "完整卷 / 全部试卷" segmented toggle.
 * Only highlights "完整卷" for `"full"` and "全部试卷" for `"all"`; when an incomplete
 * sub-type filter (e.g. `missing_subjective` / `reading_only`) is active, neither is
 * highlighted so the sub-type pill expresses the active selection clearly.
 */
export function getCompletenessToggleState(
  selectedType: string
): CompletenessToggleState {
  return {
    fullActive: selectedType === "full",
    allActive: selectedType === "all",
  };
}

/**
 * Generates the gentle, non-blocking top notice shown on the practice page
 * for incomplete papers. Returns null for complete papers (`completeness === "full"`).
 */
export function getPracticeNotice(entry: PaperClarityInput): string | null {
  switch (entry.completeness) {
    case "full":
      return null;
    case "no_writing":
      return "本套暂缺写作与翻译，听力和阅读可正常练习。";
    case "reading_only":
      if (isMissingSubjective(entry.missingParts)) {
        return "本套暂无听力和写作翻译，阅读可正常练习。";
      }
      return "本套暂无听力音频，阅读、写作与翻译可正常练习。";
    case "partial_audio": {
      const count = entry.missingAudioUnits;
      if (typeof count === "number" && count > 0) {
        return `本套听力有 ${count} 篇暂无音频，其余部分可正常练习。`;
      }
      return "本套部分听力篇目暂无音频，其余部分可正常练习。";
    }
    case "no_audio":
      if (isMissingSubjective(entry.missingParts)) {
        return "本套暂无听力和写作翻译，阅读可正常练习。";
      }
      return "本套暂无听力音频，阅读、写作与翻译可正常练习。";
    case "skeleton":
    default:
      return "本套内容尚待补充，已收录部分可正常练习。";
  }
}

export type AudioAvailabilityBanner = "disabled" | "missing" | null;

/**
 * Determines whether the practice workspace should show an audio-availability
 * banner (with a listening-transcript shortcut). Only shown when the paper
 * actually has listening units and audio is unavailable ("disabled" or "missing").
 */
export function getAudioAvailabilityBanner(input: {
  hasListeningUnits: boolean;
  resolvedAudioStatus: "ok" | "missing" | "disabled";
}): AudioAvailabilityBanner {
  if (!input.hasListeningUnits || input.resolvedAudioStatus === "ok") {
    return null;
  }
  return input.resolvedAudioStatus;
}
