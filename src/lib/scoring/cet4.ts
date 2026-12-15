import type { ObjectiveQuestion, Paper } from "@/lib/schema/paper";

export interface QuestionGradeItem {
  questionId: string;
  questionNumber: number;
  unitId: string;
  unitTitle: string;
  partType: "listening" | "reading";
  promptSnapshot: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
}

/** Parts of a paper the user may deliberately skip when submitting a full paper. */
export type SkippablePaperPart = "listening" | "writing" | "translation";

/** Top-level sections of a CET-4 paper. */
export type PaperSectionPart = "writing" | "listening" | "reading" | "translation";

export interface SubjectiveTextSnapshot {
  writingText?: string;
  translationText?: string;
}

export interface GradeObjectiveOptions {
  skippedParts?: SkippablePaperPart[];
  subjective?: SubjectiveTextSnapshot;
}

export interface ScoreReport {
  isFullPaperAttempt: boolean;
  skippedParts: SkippablePaperPart[];
  isReadingOnlyEstimate: boolean;
  objectiveCorrect: number;
  objectiveTotal: number;
  accuracyPercent: number;
  /** Number of in-scope questions the user actually answered. */
  answeredCount: number;
  /** Correct answers divided by answered questions (not by total questions). */
  answeredAccuracyPercent: number;
  listeningScore248: number | null;
  readingScore248: number | null;
  estimatedObjective497: number | null;
  projectedTotal710: number | null;
  /** Highest possible score of this paper as built (710 when complete). */
  realMaxScore: number;
  /** Objective-only max of this paper (497 when both listening and reading exist). */
  objectiveMaxScore: number;
  /** Projection scaled to the paper's real max (writing/translation missing => lower cap). */
  projectedRealMaxScore: number | null;
  /** Paper sections that are absent from the paper content, e.g. ["writing","translation"]. */
  missingParts: PaperSectionPart[];
  /** True when nothing objective was answered but subjective text was submitted. */
  hasOnlySubjective: boolean;
  /** Writing score out of 106.5 when graded via AI or offline rubric. */
  writingScore106?: number | null;
  writingScoreSource?: "ai" | "offline" | null;
  /** Translation score out of 106.5 when graded via AI or offline rubric. */
  translationScore106?: number | null;
  translationScoreSource?: "ai" | "offline" | null;
  /** Combined 710 total summing objective + graded subjective sections. */
  combinedTotal710?: number | null;
  items: QuestionGradeItem[];
}

export interface PaperRealMaxScore {
  totalMax: number;
  objectiveMax: number;
  missingParts: PaperSectionPart[];
  missingSubjectiveParts: ("writing" | "translation")[];
  missingObjectiveParts: ("listening" | "reading")[];
}

const SECTION_MAX_SCORE: Record<PaperSectionPart, number> = {
  writing: 106.5,
  listening: 248.5,
  reading: 248.5,
  translation: 106.5,
};

const round1 = (value: number): number => Number(value.toFixed(1));

export function getPaperSectionPresence(paper: Paper): Record<PaperSectionPart, boolean> {
  return {
    writing: Boolean(paper.parts.writing),
    listening: (paper.parts.listening?.units.length ?? 0) > 0,
    reading: (paper.parts.reading?.units.length ?? 0) > 0,
    translation: Boolean(paper.parts.translation),
  };
}

/**
 * Honest maximum score for the paper as built. A complete CET-4 paper is 710,
 * but many archived sets only keep objective sections (or miss writing /
 * translation), in which case the real cap is lower. Use this instead of
 * blindly assuming 710.
 */
export function getPaperRealMaxScore(paper: Paper): PaperRealMaxScore {
  const presence = getPaperSectionPresence(paper);
  const missingParts: PaperSectionPart[] = [];
  const missingSubjectiveParts: ("writing" | "translation")[] = [];
  const missingObjectiveParts: ("listening" | "reading")[] = [];

  let totalMax = 0;
  let objectiveMax = 0;
  for (const part of ["writing", "listening", "reading", "translation"] as const) {
    if (presence[part]) {
      totalMax += SECTION_MAX_SCORE[part];
      if (part === "listening" || part === "reading") {
        objectiveMax += SECTION_MAX_SCORE[part];
      }
    } else {
      missingParts.push(part);
      if (part === "writing" || part === "translation") {
        missingSubjectiveParts.push(part);
      } else {
        missingObjectiveParts.push(part);
      }
    }
  }

  return {
    totalMax: round1(totalMax),
    objectiveMax: round1(objectiveMax),
    missingParts,
    missingSubjectiveParts,
    missingObjectiveParts,
  };
}

interface LocalFlattenedQuestion {
  partType: "listening" | "reading";
  unitId: string;
  unitTitle: string;
  question: ObjectiveQuestion;
  weight: number;
}

function defaultWeightFor(subType: string): number {
  switch (subType) {
    case "section_a":
    case "section_b":
    case "long_reading":
      return 7.1;
    case "section_c":
    case "careful_reading":
      return 14.2;
    case "banked_cloze":
      return 3.55;
    default:
      return 7.1;
  }
}

/**
 * Local copy of the paper flattening logic so this module stays free of
 * node-only imports (the loader reads the filesystem). Must stay in sync with
 * `flattenObjectiveQuestions` in `@/lib/papers/loader`.
 */
function flattenObjective(paper: Paper): LocalFlattenedQuestion[] {
  const result: LocalFlattenedQuestion[] = [];

  paper.parts.listening?.units.forEach((unit) => {
    unit.questions.forEach((question) => {
      result.push({
        partType: "listening",
        unitId: unit.id,
        unitTitle: `${unit.sectionLabel} · ${unit.title}`,
        question,
        weight: question.scoreWeight ?? defaultWeightFor(unit.section),
      });
    });
  });

  paper.parts.reading?.units.forEach((unit) => {
    unit.questions.forEach((question) => {
      result.push({
        partType: "reading",
        unitId: unit.id,
        unitTitle: `${unit.sectionLabel} · ${unit.title}`,
        question,
        weight: question.scoreWeight ?? defaultWeightFor(unit.type),
      });
    });
  });

  return result;
}

export function normalizeObjectiveAnswer(answer: string): string {
  return answer.trim().replace(/\s+/g, "").toUpperCase();
}

export function isObjectiveAnswerCorrect(
  userAnswer: string,
  correctAnswer: string
): boolean {
  const normalizedUser = normalizeObjectiveAnswer(userAnswer);
  const normalizedCorrect = normalizeObjectiveAnswer(correctAnswer);
  return normalizedUser.length > 0 && normalizedUser === normalizedCorrect;
}

function buildPromptSnapshot(item: LocalFlattenedQuestion): string {
  const q = item.question;
  if (q.prompt && q.prompt.trim().length > 0) {
    return q.prompt.trim();
  }
  return `${item.unitTitle} · 第 ${q.number} 题`;
}

function resolveScopedQuestions(
  paper: Paper,
  scope: string,
  skippedParts: SkippablePaperPart[]
): LocalFlattenedQuestion[] {
  const all = flattenObjective(paper);
  if (scope === "full") {
    return skippedParts.includes("listening")
      ? all.filter((q) => q.partType !== "listening")
      : all;
  }
  if (scope === "listening" || scope === "reading") {
    return all.filter((q) => q.partType === scope);
  }
  return all.filter((q) => q.unitId === scope);
}

export interface ObjectiveAnswerEstimate {
  answeredCount: number;
  objectiveTotal: number;
  objectiveMaxScore: number;
  answeredWeight: number;
  totalWeight: number;
  /** Weighted maximum the answered questions could be worth, on the paper scale. */
  answeredMaxScore: number;
  /** Weighted maximum of the whole scope (e.g. one unit) on the paper scale. */
  scopeMaxScore: number;
  realMaxScore: number;
  missingParts: PaperSectionPart[];
}

/**
 * Pre-submit estimate that never reveals correctness: given the answered
 * questions, how many points are still theoretically reachable. Used by the
 * submit confirmation sheet instead of a fake "predicted score".
 */
export function estimateObjectiveAnswers(
  paper: Paper,
  answers: Record<string, string>,
  scope: string,
  options?: Pick<GradeObjectiveOptions, "skippedParts">
): ObjectiveAnswerEstimate {
  const skippedParts =
    scope === "full" ? Array.from(new Set(options?.skippedParts ?? [])) : [];
  const scoped = resolveScopedQuestions(paper, scope, skippedParts);
  const realMax = getPaperRealMaxScore(paper);
  // Weights are already on the 497-point objective scale, so weight shares map
  // directly onto the paper's real objective maximum.
  const allWeight = flattenObjective(paper).reduce(
    (sum, item) => sum + item.weight,
    0
  );

  let answeredCount = 0;
  let answeredWeight = 0;
  let totalWeight = 0;
  for (const item of scoped) {
    totalWeight += item.weight;
    const answer = normalizeObjectiveAnswer(answers[item.question.id] ?? "");
    if (answer.length > 0) {
      answeredCount += 1;
      answeredWeight += item.weight;
    }
  }

  const objectiveMaxScore = realMax.objectiveMax;
  const answeredMaxScore =
    allWeight > 0 ? round1((answeredWeight / allWeight) * objectiveMaxScore) : 0;
  const scopeMaxScore =
    allWeight > 0 ? round1((totalWeight / allWeight) * objectiveMaxScore) : 0;

  return {
    answeredCount,
    objectiveTotal: scoped.length,
    objectiveMaxScore,
    answeredWeight,
    totalWeight,
    answeredMaxScore,
    scopeMaxScore,
    realMaxScore: realMax.totalMax,
    missingParts: realMax.missingParts,
  };
}

export function gradeObjectiveSubmission(
  paper: Paper,
  answers: Record<string, string>,
  scope: string,
  options?: GradeObjectiveOptions
): ScoreReport {
  const all = flattenObjective(paper);
  const realMax = getPaperRealMaxScore(paper);
  const userSkipped = new Set(options?.skippedParts ?? []);
  const skippedParts: SkippablePaperPart[] =
    scope === "full"
      ? Array.from(
          new Set<SkippablePaperPart>([
            ...userSkipped,
            // A paper that was never built with writing / translation cannot be
            // scored on them; record that instead of silently pretending 710.
            ...(realMax.missingSubjectiveParts as SkippablePaperPart[]),
          ])
        )
      : [];
  const skipListening = skippedParts.includes("listening");

  const scoped = resolveScopedQuestions(paper, scope, skippedParts);

  const isFullPaperAttempt =
    scope === "full" &&
    scoped.length > 0 &&
    (skipListening || scoped.length === all.length);

  const items: QuestionGradeItem[] = [];

  let listeningEarnedW = 0;
  let listeningTotalW = 0;
  let readingEarnedW = 0;
  let readingTotalW = 0;
  let correctCount = 0;
  let answeredCount = 0;

  for (const item of scoped) {
    const userAnswer = normalizeObjectiveAnswer(answers[item.question.id] ?? "");
    const correctAnswer = normalizeObjectiveAnswer(item.question.answer);
    const isCorrect = isObjectiveAnswerCorrect(userAnswer, correctAnswer);
    if (userAnswer.length > 0) answeredCount += 1;

    if (isCorrect) correctCount += 1;

    if (item.partType === "listening") {
      listeningTotalW += item.weight;
      if (isCorrect) listeningEarnedW += item.weight;
    } else {
      readingTotalW += item.weight;
      if (isCorrect) readingEarnedW += item.weight;
    }

    items.push({
      questionId: item.question.id,
      questionNumber: item.question.number,
      unitId: item.unitId,
      unitTitle: item.unitTitle,
      partType: item.partType,
      promptSnapshot: buildPromptSnapshot(item),
      userAnswer: userAnswer || "未答",
      correctAnswer,
      isCorrect,
    });
  }

  const total = scoped.length;
  const accuracyPercent = total > 0 ? Math.round((correctCount / total) * 100) : 0;
  const answeredAccuracyPercent =
    answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;

  const listeningScore248 =
    listeningTotalW > 0
      ? Number(((listeningEarnedW / listeningTotalW) * 248.5).toFixed(1))
      : null;

  const readingScore248 =
    readingTotalW > 0
      ? Number(((readingEarnedW / readingTotalW) * 248.5).toFixed(1))
      : null;

  const combinedRatio =
    listeningTotalW + readingTotalW > 0
      ? (listeningEarnedW + readingEarnedW) / (listeningTotalW + readingTotalW)
      : 0;

  const estimatedObjective497 = isFullPaperAttempt
    ? Number((combinedRatio * 497).toFixed(1))
    : null;
  const projectedTotal710 = isFullPaperAttempt
    ? Math.round(combinedRatio * 710)
    : null;
  const projectedRealMaxScore = isFullPaperAttempt
    ? Math.round(combinedRatio * realMax.totalMax)
    : null;

  const isReadingOnlyEstimate =
    isFullPaperAttempt && (skipListening || listeningTotalW === 0);

  const hasSubjectiveText = Boolean(
    options?.subjective?.writingText?.trim() ||
      options?.subjective?.translationText?.trim()
  );

  return {
    isFullPaperAttempt,
    skippedParts,
    isReadingOnlyEstimate,
    objectiveCorrect: correctCount,
    objectiveTotal: total,
    accuracyPercent,
    answeredCount,
    answeredAccuracyPercent,
    listeningScore248,
    readingScore248,
    estimatedObjective497,
    projectedTotal710,
    realMaxScore: realMax.totalMax,
    objectiveMaxScore: realMax.objectiveMax,
    projectedRealMaxScore,
    missingParts: realMax.missingParts,
    hasOnlySubjective: answeredCount === 0 && hasSubjectiveText,
    items,
  };
}
