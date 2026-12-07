import type { AttemptRow, VocabEntryRow, WrongQuestionRow } from "@/lib/db/schema";
import { parseErrorTags } from "@/lib/knowledge/reading-error-tags";
import { loadPaperById } from "@/lib/papers/loader";

export type QuestionSectionCategory =
  | "listening"
  | "banked_cloze"
  | "long_reading"
  | "careful_reading";

export interface CategoryStat {
  key: QuestionSectionCategory;
  label: string;
  attempted: number;
  correct: number;
  accuracyPercent: number | null;
  unresolvedWrongs: number;
}

export interface ScoreTrendPoint {
  attemptId: string;
  paperId: string;
  paperTitle: string;
  scope: string;
  dateLabel: string;
  estimatedScore: number;
  accuracyPercent: number;
}

export interface ErrorTagStat {
  tag: string;
  count: number;
  percent: number;
}

export interface StudyStatsSummary {
  totalAttempts: number;
  totalDurationMinutes: number;
  practicedPapersCount: number;
  bestEstimatedScore: number | null;
  latestEstimatedScore: number | null;
  totalUnresolvedWrongs: number;
  totalVocab: number;
  masteredVocab: number;
  categories: CategoryStat[];
  weakestCategory: CategoryStat | null;
  recommendedPracticeHref: string;
  recommendedPracticeLabel: string;
  scoreTrend: ScoreTrendPoint[];
  readingErrorTagStats: ErrorTagStat[];
  totalTaggedReadingWrongs: number;
}

const CATEGORY_LABELS: Record<QuestionSectionCategory, string> = {
  listening: "听力理解",
  banked_cloze: "选词填空",
  long_reading: "长篇阅读",
  careful_reading: "仔细阅读",
};

const CATEGORY_ORDER: QuestionSectionCategory[] = [
  "listening",
  "banked_cloze",
  "long_reading",
  "careful_reading",
];

function inferCategoryFromUnitId(
  partType: string,
  unitId: string
): QuestionSectionCategory {
  if (partType === "listening" || unitId.startsWith("l-")) return "listening";
  if (unitId.includes("sec-a") || unitId.includes("banked"))
    return "banked_cloze";
  if (unitId.includes("sec-b") || unitId.includes("long"))
    return "long_reading";
  return "careful_reading";
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(5, 10);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${m}/${day}`;
}

export async function computeStudyStats(
  allAttempts: AttemptRow[],
  allWrongs: WrongQuestionRow[],
  allVocab: VocabEntryRow[],
  defaultPaperId: string
): Promise<StudyStatsSummary> {
  const catAccum: Record<
    QuestionSectionCategory,
    { attempted: number; correct: number; unresolvedWrongs: number }
  > = {
    listening: { attempted: 0, correct: 0, unresolvedWrongs: 0 },
    banked_cloze: { attempted: 0, correct: 0, unresolvedWrongs: 0 },
    long_reading: { attempted: 0, correct: 0, unresolvedWrongs: 0 },
    careful_reading: { attempted: 0, correct: 0, unresolvedWrongs: 0 },
  };

  // Cache loaded papers to map questionId -> { answer, category }
  const paperLookupCache = new Map<
    string,
    {
      title: string;
      qMap: Map<string, { answer: string; category: QuestionSectionCategory; unitId: string }>;
    }
  >();

  const getPaperMeta = async (paperId: string) => {
    const cached = paperLookupCache.get(paperId);
    if (cached) return cached;
    const paper = await loadPaperById(paperId);
    const qMap = new Map<
      string,
      { answer: string; category: QuestionSectionCategory; unitId: string }
    >();
    if (paper) {
      paper.parts.listening?.units.forEach((u) => {
        u.questions.forEach((q) => {
          qMap.set(q.id, {
            answer: q.answer.toUpperCase(),
            category: "listening",
            unitId: u.id,
          });
        });
      });
      paper.parts.reading?.units.forEach((u) => {
        const cat: QuestionSectionCategory =
          u.type === "banked_cloze"
            ? "banked_cloze"
            : u.type === "long_reading"
              ? "long_reading"
              : "careful_reading";
        u.questions.forEach((q) => {
          qMap.set(q.id, {
            answer: q.answer.toUpperCase(),
            category: cat,
            unitId: u.id,
          });
        });
      });
    }
    const meta = { title: paper?.title ?? paperId, qMap };
    paperLookupCache.set(paperId, meta);
    return meta;
  };

  // Aggregate per-category attempted & correct across all attempts
  const practicedPapers = new Set<string>();
  let totalDurationSec = 0;
  let bestEstimatedScore: number | null = null;
  let latestEstimatedScore: number | null = null;

  // allAttempts is ordered newest-first; build chronological trend for full attempts
  const chronological = [...allAttempts].reverse();
  const scoreTrend: ScoreTrendPoint[] = [];

  for (const att of chronological) {
    practicedPapers.add(att.paperId);
    totalDurationSec += Math.max(0, att.durationSec ?? 0);

    const meta = await getPaperMeta(att.paperId);

    if (att.scope === "full" && att.estimatedScore !== null) {
      const rounded = Math.round(att.estimatedScore);
      if (bestEstimatedScore === null || rounded > bestEstimatedScore) {
        bestEstimatedScore = rounded;
      }
      latestEstimatedScore = rounded;
      const acc =
        att.objectiveTotal > 0
          ? Math.round((att.objectiveCorrect / att.objectiveTotal) * 100)
          : 0;
      scoreTrend.push({
        attemptId: att.id,
        paperId: att.paperId,
        paperTitle: meta.title,
        scope: att.scope,
        dateLabel: formatShortDate(att.submittedAt),
        estimatedScore: rounded,
        accuracyPercent: acc,
      });
    }

    try {
      const parsed = JSON.parse(att.answersJson) as {
        objective?: Record<string, string>;
      };
      const objective = parsed.objective ?? {};
      for (const [qId, rawAns] of Object.entries(objective)) {
        const ans = (rawAns ?? "").trim().toUpperCase();
        if (!ans) continue;
        const info = meta.qMap.get(qId);
        if (!info) continue;
        // If single-unit attempt, only count questions in that unit
        if (att.scope !== "full" && att.scope !== "listening" && att.scope !== "reading" && info.unitId !== att.scope) {
          continue;
        }
        catAccum[info.category].attempted += 1;
        if (ans === info.answer) {
          catAccum[info.category].correct += 1;
        }
      }
    } catch {
      // ignore malformed attempt JSON
    }
  }

  // Count unresolved wrong questions per category
  let totalUnresolvedWrongs = 0;
  for (const w of allWrongs) {
    if (w.status !== "unresolved") continue;
    totalUnresolvedWrongs += 1;
    const cat = inferCategoryFromUnitId(w.partType, w.unitId);
    catAccum[cat].unresolvedWrongs += 1;
  }

  const categories: CategoryStat[] = CATEGORY_ORDER.map((key) => {
    const c = catAccum[key];
    return {
      key,
      label: CATEGORY_LABELS[key],
      attempted: c.attempted,
      correct: c.correct,
      accuracyPercent:
        c.attempted > 0 ? Math.round((c.correct / c.attempted) * 100) : null,
      unresolvedWrongs: c.unresolvedWrongs,
    };
  });

  // Identify weakest category (prefer categories with attempted >= 3 or unresolved wrongs > 0)
  const scoredCats = categories.filter((c) => c.attempted > 0);
  let weakestCategory: CategoryStat | null = null;
  if (scoredCats.length > 0) {
    weakestCategory = [...scoredCats].sort((a, b) => {
      const accA = a.accuracyPercent ?? 100;
      const accB = b.accuracyPercent ?? 100;
      if (accA !== accB) return accA - accB;
      return b.unresolvedWrongs - a.unresolvedWrongs;
    })[0];
  } else {
    const withWrongs = categories.filter((c) => c.unresolvedWrongs > 0);
    if (withWrongs.length > 0) {
      weakestCategory = [...withWrongs].sort(
        (a, b) => b.unresolvedWrongs - a.unresolvedWrongs
      )[0];
    }
  }

  // Reading error-tag distribution across wrong reading questions
  const tagCounts = new Map<string, number>();
  let totalTaggedReadingWrongs = 0;
  let totalTagMarks = 0;
  for (const w of allWrongs) {
    if (w.partType !== "reading") continue;
    const tags = parseErrorTags(w.errorTags);
    if (tags.length === 0) continue;
    totalTaggedReadingWrongs += 1;
    for (const tag of tags) {
      totalTagMarks += 1;
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const readingErrorTagStats: ErrorTagStat[] = Array.from(tagCounts.entries())
    .map(([tag, count]) => ({
      tag,
      count,
      percent:
        totalTagMarks > 0 ? Math.round((count / totalTagMarks) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  let recommendedPracticeHref = `/practice/${defaultPaperId}?part=reading`;
  let recommendedPracticeLabel = "去最新真题刷一篇阅读";
  if (weakestCategory) {
    if (weakestCategory.key === "listening") {
      recommendedPracticeHref = `/practice/${defaultPaperId}?part=listening`;
      recommendedPracticeLabel = "去专项强化听力理解";
    } else if (weakestCategory.key === "banked_cloze") {
      recommendedPracticeHref = `/practice/${defaultPaperId}?part=reading&unit=r-sec-a`;
      recommendedPracticeLabel = "去专项攻克选词填空";
    } else if (weakestCategory.key === "long_reading") {
      recommendedPracticeHref = `/practice/${defaultPaperId}?part=reading&unit=r-sec-b`;
      recommendedPracticeLabel = "去专项攻克长篇阅读";
    } else {
      recommendedPracticeHref = `/practice/${defaultPaperId}?part=reading&unit=r-sec-c-1`;
      recommendedPracticeLabel = "去专项攻克仔细阅读";
    }
  }

  return {
    totalAttempts: allAttempts.length,
    totalDurationMinutes: Math.round(totalDurationSec / 60),
    practicedPapersCount: practicedPapers.size,
    bestEstimatedScore,
    latestEstimatedScore,
    totalUnresolvedWrongs,
    totalVocab: allVocab.length,
    masteredVocab: allVocab.filter((v) => v.mastered === 1).length,
    categories,
    weakestCategory,
    recommendedPracticeHref,
    recommendedPracticeLabel,
    scoreTrend: scoreTrend.slice(-10),
    readingErrorTagStats,
    totalTaggedReadingWrongs,
  };
}
