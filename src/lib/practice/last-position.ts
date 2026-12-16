export type PracticePart = "reading" | "listening" | "writing" | "translation";

export const LAST_PAPER_STORAGE_KEY = "cet4-last-paper";
export const LAST_POSITION_STORAGE_KEY = "cet4-last-position";

export interface LastPracticePosition {
  paperId: string;
  part: PracticePart | null;
  unitId: string | null;
  questionId: string | null;
  updatedAt: string | null;
}

export interface LastPracticePositionInput {
  paperId: string;
  part: PracticePart | null;
  unitId: string | null;
  questionId: string | null;
}

function isPracticePart(value: unknown): value is PracticePart {
  return (
    value === "reading" ||
    value === "listening" ||
    value === "writing" ||
    value === "translation"
  );
}

export function readLastPracticePosition(): LastPracticePosition | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_POSITION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LastPracticePosition>;
      if (typeof parsed.paperId === "string" && parsed.paperId) {
        return {
          paperId: parsed.paperId,
          part: isPracticePart(parsed.part) ? parsed.part : null,
          unitId: typeof parsed.unitId === "string" ? parsed.unitId : null,
          questionId:
            typeof parsed.questionId === "string" ? parsed.questionId : null,
          updatedAt:
            typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
        };
      }
    }
    const legacyPaperId = window.localStorage.getItem(LAST_PAPER_STORAGE_KEY);
    if (legacyPaperId) {
      return {
        paperId: legacyPaperId,
        part: null,
        unitId: null,
        questionId: null,
        updatedAt: null,
      };
    }
  } catch {
    // ignore malformed / unavailable storage
  }
  return null;
}

export function writeLastPracticePosition(
  position: LastPracticePositionInput
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LAST_PAPER_STORAGE_KEY,
      position.paperId
    );
    window.localStorage.setItem(
      LAST_POSITION_STORAGE_KEY,
      JSON.stringify({
        ...position,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function clearLastPracticePosition(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LAST_PAPER_STORAGE_KEY);
    window.localStorage.removeItem(LAST_POSITION_STORAGE_KEY);
    window.localStorage.removeItem("cet4-library-state");
  } catch {
    // ignore storage errors
  }
}

export function buildResumeHref(
  paperId: string,
  position: LastPracticePosition | null
): string {
  if (!position || position.paperId !== paperId) {
    return `/practice/${paperId}`;
  }
  const params = new URLSearchParams();
  if (position.part) params.set("part", position.part);
  if (position.unitId) params.set("unit", position.unitId);
  if (position.questionId) params.set("q", position.questionId);
  const query = params.toString();
  return `/practice/${paperId}${query ? `?${query}` : ""}`;
}

export function getQuestionNumberLabel(questionId: string | null): string | null {
  if (!questionId) return null;
  const match = questionId.match(/(\d+)/);
  return match ? match[1] : null;
}
