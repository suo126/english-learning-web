export const ONE_LINE_WRONG_REASON_TAGS = [
  "生词没认出",
  "定位看偏",
  "长难句理解",
  "粗心/二选一",
] as const;

export type OneLineWrongReasonTag = (typeof ONE_LINE_WRONG_REASON_TAGS)[number];

export interface WrongReasonEntry {
  text: string;
  updatedAt: string;
}

export interface WrongReasonStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MarkdownWrongReasonItem {
  paperId: string;
  questionNumber: number;
  reason: string;
}

const MAX_WRONG_REASON_LENGTH = 60;

function resolveStorage(
  storage?: WrongReasonStorageLike | null
): WrongReasonStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getWrongReasonStorageKey(
  userId: string | null | undefined,
  paperId: string,
  questionId: string
): string {
  return `cet4-wrong-reason:v1:${userId || "guest"}:${paperId}:${questionId}`;
}

export function normalizeWrongReasonText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  return collapsed.length > MAX_WRONG_REASON_LENGTH
    ? collapsed.slice(0, MAX_WRONG_REASON_LENGTH).trim()
    : collapsed;
}

export function readWrongReason(
  userId: string | null | undefined,
  paperId: string,
  questionId: string,
  storage?: WrongReasonStorageLike | null
): WrongReasonEntry | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  const key = getWrongReasonStorageKey(userId, paperId, questionId);
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WrongReasonEntry> | null;
    if (!parsed || typeof parsed.text !== "string") return null;
    const text = normalizeWrongReasonText(parsed.text);
    if (!text) return null;
    return {
      text,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

export function writeWrongReason(
  userId: string | null | undefined,
  paperId: string,
  questionId: string,
  rawText: string,
  storage?: WrongReasonStorageLike | null
): WrongReasonEntry | null {
  const store = resolveStorage(storage);
  const key = getWrongReasonStorageKey(userId, paperId, questionId);
  const text = normalizeWrongReasonText(rawText);

  if (!text) {
    if (store) {
      try {
        store.removeItem(key);
      } catch {
        // Ignore storage quota or privacy-mode errors
      }
    }
    return null;
  }

  const entry: WrongReasonEntry = {
    text,
    updatedAt: new Date().toISOString(),
  };

  if (store) {
    try {
      store.setItem(key, JSON.stringify(entry));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }

  return entry;
}

export function clearWrongReason(
  userId: string | null | undefined,
  paperId: string,
  questionId: string,
  storage?: WrongReasonStorageLike | null
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(getWrongReasonStorageKey(userId, paperId, questionId));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Enrich Section 1 (`## 一、错题复盘本`) of exported review Markdown by inserting
 * `  - 一句话错因：<reason>` right after matching `  - 作答对比：...` lines.
 * Pure, idempotent, and leaves all other lines byte-identical.
 */
export function injectOneLineReasonsIntoMarkdown(
  markdown: string,
  items: MarkdownWrongReasonItem[]
): string {
  const reasonMap = new Map<string, string>();
  for (const item of items) {
    const normalized = normalizeWrongReasonText(item.reason);
    if (!normalized) continue;
    reasonMap.set(`${item.paperId}::${item.questionNumber}`, normalized);
  }

  if (reasonMap.size === 0) return markdown;

  const lines = markdown.split("\n");
  const out: string[] = [];
  let inWrongSection = false;
  let currentPaperId: string | null = null;
  let currentQuestionNumber: number | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    out.push(line);

    const trimmed = line.trim();
    if (trimmed === "## 一、错题复盘本") {
      inWrongSection = true;
      currentPaperId = null;
      currentQuestionNumber = null;
      continue;
    }

    if (inWrongSection && /^##\s+/.test(trimmed)) {
      inWrongSection = false;
      currentPaperId = null;
      currentQuestionNumber = null;
      continue;
    }

    if (!inWrongSection) continue;

    const paperMatch = line.match(/^###\s+.+\(([^()]+)\)\s*$/);
    if (paperMatch) {
      currentPaperId = paperMatch[1].trim();
      currentQuestionNumber = null;
      continue;
    }

    const questionMatch = line.match(/^- \*\*第\s*(\d+)\s*题\*\*/);
    if (questionMatch) {
      currentQuestionNumber = Number(questionMatch[1]);
      continue;
    }

    if (
      currentPaperId !== null &&
      currentQuestionNumber !== null &&
      line.startsWith("  - 作答对比：")
    ) {
      const reason = reasonMap.get(
        `${currentPaperId}::${currentQuestionNumber}`
      );
      const nextLine = lines[i + 1];
      if (reason && !(nextLine && nextLine.startsWith("  - 一句话错因："))) {
        out.push(`  - 一句话错因：${reason}`);
      }
      currentQuestionNumber = null;
    }
  }

  return out.join("\n");
}
