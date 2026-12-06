import {
  flattenObjectiveQuestions,
  type FlattenedObjectiveQuestion,
} from "@/lib/papers/loader";
import type { Paper } from "@/lib/schema/paper";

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

export type SkippablePaperPart = "listening";

export interface GradeObjectiveOptions {
  skippedParts?: SkippablePaperPart[];
}

export interface ScoreReport {
  isFullPaperAttempt: boolean;
  skippedParts: SkippablePaperPart[];
  isReadingOnlyEstimate: boolean;
  objectiveCorrect: number;
  objectiveTotal: number;
  accuracyPercent: number;
  listeningScore248: number | null;
  readingScore248: number | null;
  estimatedObjective497: number | null;
  projectedTotal710: number | null;
  items: QuestionGradeItem[];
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

function buildPromptSnapshot(item: FlattenedObjectiveQuestion): string {
  const q = item.question;
  if (q.prompt && q.prompt.trim().length > 0) {
    return q.prompt.trim();
  }
  return `${item.unitTitle} · 第 ${q.number} 题`;
}

export function gradeObjectiveSubmission(
  paper: Paper,
  answers: Record<string, string>,
  scope: string,
  options?: GradeObjectiveOptions
): ScoreReport {
  const all = flattenObjectiveQuestions(paper);
  const skippedParts: SkippablePaperPart[] =
    scope === "full"
      ? Array.from(new Set(options?.skippedParts ?? []))
      : [];
  const skipListening = skippedParts.includes("listening");

  const scoped =
    scope === "full"
      ? skipListening
        ? all.filter((q) => q.partType !== "listening")
        : all
      : scope === "listening" || scope === "reading"
        ? all.filter((q) => q.partType === scope)
        : all.filter((q) => q.unitId === scope);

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

  for (const item of scoped) {
    const userAnswer = normalizeObjectiveAnswer(answers[item.question.id] ?? "");
    const correctAnswer = normalizeObjectiveAnswer(item.question.answer);
    const isCorrect = isObjectiveAnswerCorrect(userAnswer, correctAnswer);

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

  const isReadingOnlyEstimate =
    isFullPaperAttempt && (skipListening || listeningTotalW === 0);

  return {
    isFullPaperAttempt,
    skippedParts,
    isReadingOnlyEstimate,
    objectiveCorrect: correctCount,
    objectiveTotal: total,
    accuracyPercent,
    listeningScore248,
    readingScore248,
    estimatedObjective497,
    projectedTotal710,
    items,
  };
}
