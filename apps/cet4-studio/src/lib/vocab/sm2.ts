export type Sm2Rating = "again" | "hard" | "good" | "easy";

export interface Sm2State {
  reviewCount: number;
  easeFactor: number;
  intervalDays: number;
  nextReviewAt: string;
  mastered: number;
}

export interface Sm2Input {
  reviewCount?: number | null;
  easeFactor?: number | null;
  intervalDays?: number | null;
}

const MIN_EASE = 1.3;
const MASTERED_THRESHOLD_DAYS = 14;

/**
 * Computes next SM-2 spaced repetition state for a vocab entry.
 */
export function computeNextSm2(
  current: Sm2Input,
  rating: Sm2Rating,
  now: Date = new Date()
): Sm2State {
  const prevCount = Math.max(0, current.reviewCount ?? 0);
  const prevEase =
    typeof current.easeFactor === "number" && Number.isFinite(current.easeFactor)
      ? Math.max(MIN_EASE, current.easeFactor)
      : 2.5;
  const prevInterval = Math.max(0, current.intervalDays ?? 0);

  let nextCount = prevCount + 1;
  let nextEase = prevEase;
  let nextInterval = 1;

  if (rating === "again") {
    nextCount = 0;
    nextEase = Math.max(MIN_EASE, Math.round((prevEase - 0.2) * 100) / 100);
    nextInterval = 0;
  } else if (rating === "hard") {
    nextEase = Math.max(MIN_EASE, Math.round((prevEase - 0.15) * 100) / 100);
    nextInterval =
      prevInterval <= 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.2));
  } else if (rating === "good") {
    if (prevCount === 0 || prevInterval <= 0) {
      nextInterval = 1;
    } else if (prevCount === 1 || prevInterval === 1) {
      nextInterval = 6;
    } else {
      nextInterval = Math.max(2, Math.round(prevInterval * prevEase));
    }
  } else {
    // easy
    nextEase = Math.round((prevEase + 0.15) * 100) / 100;
    if (prevCount === 0 || prevInterval <= 0) {
      nextInterval = 4;
    } else {
      nextInterval = Math.max(4, Math.round(prevInterval * prevEase * 1.3));
    }
  }

  const nextDate = new Date(now.getTime());
  if (nextInterval > 0) {
    nextDate.setTime(now.getTime() + nextInterval * 24 * 60 * 60 * 1000);
  } else {
    // Due immediately so the learner can re-study it in the same session
    nextDate.setTime(now.getTime());
  }

  const shouldMaster =
    (rating === "good" || rating === "easy") &&
    nextInterval >= MASTERED_THRESHOLD_DAYS;

  return {
    reviewCount: nextCount,
    easeFactor: nextEase,
    intervalDays: nextInterval,
    nextReviewAt: nextDate.toISOString(),
    mastered: shouldMaster ? 1 : 0,
  };
}

export function isVocabDue(
  item: { mastered: number; nextReviewAt?: string | null },
  now: Date = new Date()
): boolean {
  if (item.mastered === 1 && !item.nextReviewAt) return false;
  if (!item.nextReviewAt) return true;
  const dueTime = Date.parse(item.nextReviewAt);
  if (Number.isNaN(dueTime)) return true;
  return dueTime <= now.getTime();
}

export function formatIntervalLabel(days: number): string {
  if (days <= 0) return "稍后重学";
  if (days === 1) return "1 天后";
  if (days < 30) return `${days} 天后`;
  const months = Math.round((days / 30) * 10) / 10;
  return `${months} 个月后`;
}
