/**
 * FSRS-4.5-inspired Stability / Difficulty / Retrievability Spaced Repetition Scheduler
 * for /lab Sentence Mining context cards.
 *
 * Core model (target retention R = 0.90):
 * - Retrievability forgetting curve (power law):
 *     R(t, S) = (1 + F * t / S)^C, with C = -0.5, F = 19 / 81
 *     Property: R(S, S) = (1 + 19/81)^(-0.5) = (100/81)^(-0.5) = 0.90.
 * - Initial stability S0 by first rating:
 *     again = 0.4d (scheduled immediately: 0d), hard = 1.2d, good = 3.0d, easy = 7.0d
 * - Difficulty D in [1.0, 10.0] with mean reversion toward D0(good) = 5.0:
 *     D' = clamp(w_mr * 5.0 + (1 - w_mr) * (D - w_d * (rating - 3)), 1.0, 10.0)
 * - Stability on recall (hard / good / easy):
 *     S' = S * (1 + exp(w8) * (11 - D) * S^(-w9) * (exp(w10 * (1 - R)) - 1) * mod)
 *     where mod applies hardPenalty (0.65) or easyBonus (1.35), guaranteeing monotonic
 *     progression across ratings: again < hard < good < easy.
 * - Stability on lapse (again):
 *     S' = clamp(0.25 * S^0.45 * (11 - D)^0.20, 0.4, max(0.5, S * 0.5))
 *     and scheduledDays = 0 so the card returns immediately for active relearning.
 */

export type FsrsRating = "again" | "hard" | "good" | "easy";
export type FsrsCardState = "new" | "learning" | "review" | "relearning";

export interface FsrsCardInput {
  stability?: number | null;
  difficulty?: number | null;
  elapsedDays?: number | null;
  scheduledDays?: number | null;
  reps?: number | null;
  lapses?: number | null;
  state?: string | null;
  lastReviewAt?: string | null;
  nextReviewAt?: string | null;
}

export interface FsrsScheduleResult {
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: FsrsCardState;
  retrievability: number;
  lastReviewAt: string;
  nextReviewAt: string;
}

export interface FsrsIntervalPreview {
  rating: FsrsRating;
  scheduledDays: number;
  label: string;
  stability: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DECAY = -0.5;
const FACTOR = 19 / 81; // Ensures R(S, S) === 0.9
const MAX_INTERVAL_DAYS = 3650;
const MIN_STABILITY = 0.4;
const DEFAULT_DIFFICULTY = 5.0;

// Default FSRS-inspired weights tuned for sentence-context active recall
const INITIAL_STABILITY: Record<FsrsRating, number> = {
  again: 0.4,
  hard: 1.2,
  good: 3.0,
  easy: 7.0,
};

const RATING_GRADE: Record<FsrsRating, number> = {
  again: 1,
  hard: 2,
  good: 3,
  easy: 4,
};

const W_DIFFICULTY_STEP = 0.78;
const W_MEAN_REVERSION = 0.08;
const W_RECALL_SCALE = 1.45;
const W_STABILITY_DECAY = 0.18;
const W_RETRIEVABILITY_GAIN = 1.05;
const HARD_PENALTY = 0.55;
const EASY_BONUS = 1.35;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeState(state: string | null | undefined): FsrsCardState {
  if (
    state === "new" ||
    state === "learning" ||
    state === "review" ||
    state === "relearning"
  ) {
    return state;
  }
  return "new";
}

/**
 * Power-law forgetting curve R(t, S).
 * Returns probability of recall in (0, 1]; equals 0.90 when elapsedDays === stability.
 */
export function computeRetrievability(
  elapsedDays: number,
  stability: number
): number {
  if (!Number.isFinite(stability) || stability <= 0) return 0;
  const safeElapsed = Math.max(0, Number.isFinite(elapsedDays) ? elapsedDays : 0);
  const r = Math.pow(1 + (FACTOR * safeElapsed) / stability, DECAY);
  return round2(clamp(r, 0.01, 1));
}

function nextDifficulty(prevDifficulty: number, rating: FsrsRating): number {
  const grade = RATING_GRADE[rating];
  const raw = prevDifficulty - W_DIFFICULTY_STEP * (grade - 3);
  const meanReverted =
    W_MEAN_REVERSION * DEFAULT_DIFFICULTY + (1 - W_MEAN_REVERSION) * raw;
  return round2(clamp(meanReverted, 1.0, 10.0));
}

function initialDifficulty(rating: FsrsRating): number {
  const grade = RATING_GRADE[rating];
  return round2(clamp(DEFAULT_DIFFICULTY - (grade - 3) * 1.1, 1.0, 10.0));
}

function recallStability(
  prevStability: number,
  difficulty: number,
  retrievability: number,
  rating: Exclude<FsrsRating, "again">
): number {
  const safeS = Math.max(MIN_STABILITY, prevStability);
  // Treat early reviews gently so reviewing a card slightly ahead of schedule still grows stability
  const effectiveR = Math.min(0.95, Math.max(0.05, retrievability));
  const modifier =
    rating === "hard" ? HARD_PENALTY : rating === "easy" ? EASY_BONUS : 1.0;

  const gainFactor =
    Math.exp(W_RECALL_SCALE) *
    (11 - difficulty) *
    Math.pow(safeS, -W_STABILITY_DECAY) *
    (Math.exp(W_RETRIEVABILITY_GAIN * (1 - effectiveR)) - 1) *
    modifier;

  const minGrowth = rating === "hard" ? 1.12 : rating === "good" ? 1.55 : 2.15;
  const nextS = Math.max(safeS * minGrowth, safeS * (1 + Math.max(0, gainFactor)));
  return round2(clamp(nextS, MIN_STABILITY, MAX_INTERVAL_DAYS));
}

function lapseStability(prevStability: number, difficulty: number): number {
  const safeS = Math.max(MIN_STABILITY, prevStability);
  const candidate =
    0.28 * Math.pow(safeS, 0.45) * Math.pow(11 - difficulty, 0.2);
  return round2(clamp(candidate, MIN_STABILITY, Math.max(0.5, safeS * 0.5)));
}

function computeElapsedDays(
  lastReviewAt: string | null | undefined,
  now: Date
): number {
  if (!lastReviewAt) return 0;
  const lastMs = Date.parse(lastReviewAt);
  if (Number.isNaN(lastMs)) return 0;
  return round2(Math.max(0, (now.getTime() - lastMs) / MS_PER_DAY));
}

function rawScheduleFor(
  current: FsrsCardInput,
  rating: FsrsRating,
  now: Date
): {
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: FsrsCardState;
  retrievability: number;
} {
  const prevState = normalizeState(current.state);
  const prevReps =
    typeof current.reps === "number" && Number.isFinite(current.reps)
      ? Math.max(0, Math.floor(current.reps))
      : 0;
  const prevLapses =
    typeof current.lapses === "number" && Number.isFinite(current.lapses)
      ? Math.max(0, Math.floor(current.lapses))
      : 0;
  const prevStability =
    typeof current.stability === "number" &&
    Number.isFinite(current.stability) &&
    current.stability > 0
      ? current.stability
      : 0;
  const prevDifficulty =
    typeof current.difficulty === "number" &&
    Number.isFinite(current.difficulty)
      ? clamp(current.difficulty, 1.0, 10.0)
      : DEFAULT_DIFFICULTY;

  const isBrandNew = prevState === "new" || prevReps === 0 || prevStability <= 0;
  const elapsedDays = isBrandNew ? 0 : computeElapsedDays(current.lastReviewAt, now);
  const retrievability = isBrandNew
    ? 1
    : computeRetrievability(elapsedDays, prevStability);

  if (isBrandNew) {
    const s0 = INITIAL_STABILITY[rating];
    const d0 = initialDifficulty(rating);
    if (rating === "again") {
      return {
        stability: s0,
        difficulty: d0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: prevReps + 1,
        lapses: prevLapses + 1,
        state: "learning",
        retrievability: 1,
      };
    }
    const scheduledDays = Math.max(1, Math.round(s0));
    return {
      stability: s0,
      difficulty: d0,
      elapsedDays: 0,
      scheduledDays,
      reps: prevReps + 1,
      lapses: prevLapses,
      state: rating === "hard" ? "learning" : "review",
      retrievability: 1,
    };
  }

  const nextD = nextDifficulty(prevDifficulty, rating);

  if (rating === "again") {
    const nextS = lapseStability(prevStability, nextD);
    return {
      stability: nextS,
      difficulty: nextD,
      elapsedDays,
      scheduledDays: 0,
      reps: prevReps + 1,
      lapses: prevLapses + 1,
      state: "relearning",
      retrievability,
    };
  }

  const nextS = recallStability(prevStability, nextD, retrievability, rating);
  const scheduledDays = clamp(Math.round(nextS), 1, MAX_INTERVAL_DAYS);

  return {
    stability: nextS,
    difficulty: nextD,
    elapsedDays,
    scheduledDays,
    reps: prevReps + 1,
    lapses: prevLapses,
    state: "review",
    retrievability,
  };
}

/**
 * Computes the next FSRS scheduling state for a context card while enforcing
 * strict interval separation (`again < hard < good < easy`) so learner ratings
 * always map to visibly distinct review horizons.
 */
export function computeNextFsrs(
  current: FsrsCardInput,
  rating: FsrsRating,
  now: Date = new Date()
): FsrsScheduleResult {
  const hardRaw = rawScheduleFor(current, "hard", now);
  const goodRaw = rawScheduleFor(current, "good", now);
  const easyRaw = rawScheduleFor(current, "easy", now);
  const selected = rawScheduleFor(current, rating, now);

  const hardDays = clamp(hardRaw.scheduledDays, 1, MAX_INTERVAL_DAYS);
  const goodDays = clamp(
    Math.max(hardDays + 1, goodRaw.scheduledDays),
    1,
    MAX_INTERVAL_DAYS
  );
  const easyDays = clamp(
    Math.max(goodDays + 1, easyRaw.scheduledDays),
    1,
    MAX_INTERVAL_DAYS
  );

  let scheduledDays = selected.scheduledDays;
  if (rating === "again") {
    scheduledDays = 0;
  } else if (rating === "hard") {
    scheduledDays = hardDays;
  } else if (rating === "good") {
    scheduledDays = goodDays;
  } else {
    scheduledDays = easyDays;
  }

  const nextMs =
    scheduledDays > 0
      ? now.getTime() + scheduledDays * MS_PER_DAY
      : now.getTime();

  return {
    stability: selected.stability,
    difficulty: selected.difficulty,
    elapsedDays: selected.elapsedDays,
    scheduledDays,
    reps: selected.reps,
    lapses: selected.lapses,
    state: selected.state,
    retrievability: selected.retrievability,
    lastReviewAt: now.toISOString(),
    nextReviewAt: new Date(nextMs).toISOString(),
  };
}

export function previewFsrsIntervals(
  current: FsrsCardInput,
  now: Date = new Date()
): Record<FsrsRating, FsrsIntervalPreview> {
  const ratings: FsrsRating[] = ["again", "hard", "good", "easy"];
  const out = {} as Record<FsrsRating, FsrsIntervalPreview>;
  for (const rating of ratings) {
    const res = computeNextFsrs(current, rating, now);
    out[rating] = {
      rating,
      scheduledDays: res.scheduledDays,
      label: formatFsrsInterval(res.scheduledDays),
      stability: res.stability,
    };
  }
  return out;
}

export function isLabCardDue(
  card: { nextReviewAt?: string | null },
  now: Date = new Date()
): boolean {
  if (!card.nextReviewAt) return true;
  const dueMs = Date.parse(card.nextReviewAt);
  if (Number.isNaN(dueMs)) return true;
  return dueMs <= now.getTime();
}

export function formatFsrsInterval(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return "稍后重练";
  if (days === 1) return "1 天后";
  if (days < 30) return `${days} 天后`;
  if (days < 365) {
    const months = Math.round((days / 30) * 10) / 10;
    return `${months} 个月后`;
  }
  const years = Math.round((days / 365) * 10) / 10;
  return `${years} 年后`;
}
