import type { PaperUnitSubType } from "@/lib/papers/types";
import type { StudyMode } from "@/lib/practice/modes";

export type DrillTopicId =
  | "banked_cloze"
  | "long_reading"
  | "careful_reading"
  | "listening_a"
  | "listening_b"
  | "listening_c"
  | "writing"
  | "translation";

export interface DrillTopicMeta {
  id: DrillTopicId;
  group: "reading" | "listening" | "subjective";
  part: "reading" | "listening" | "writing" | "translation";
  subType: PaperUnitSubType;
  label: string;
  shortLabel: string;
  subtitle: string;
  scoreHint: string;
  statsCategoryKey?:
    | "listening"
    | "banked_cloze"
    | "long_reading"
    | "careful_reading";
}

export const DRILL_TOPICS: DrillTopicMeta[] = [
  {
    id: "banked_cloze",
    group: "reading",
    part: "reading",
    subType: "banked_cloze",
    label: "选词填空",
    shortLabel: "选词填空",
    subtitle: "Section A · 15 选 10 词性与语境判断",
    scoreHint: "每题 3.55 分 · 共 35.5 分",
    statsCategoryKey: "banked_cloze",
  },
  {
    id: "long_reading",
    group: "reading",
    part: "reading",
    subType: "long_reading",
    label: "长篇段落匹配",
    shortLabel: "长篇匹配",
    subtitle: "Section B · 10 句快速扫读与同义定位",
    scoreHint: "每题 7.1 分 · 共 71 分",
    statsCategoryKey: "long_reading",
  },
  {
    id: "careful_reading",
    group: "reading",
    part: "reading",
    subType: "careful_reading",
    label: "仔细阅读",
    shortLabel: "仔细阅读",
    subtitle: "Section C · 深度精读、推断与排错提分大户",
    scoreHint: "每题 14.2 分 · 共 142 分",
    statsCategoryKey: "careful_reading",
  },
  {
    id: "listening_a",
    group: "listening",
    part: "listening",
    subType: "section_a",
    label: "听力短篇新闻",
    shortLabel: "短篇新闻",
    subtitle: "Section A · 3 篇新闻导语与关键事实捕捉",
    scoreHint: "每题 7.1 分 · 共 7 题",
    statsCategoryKey: "listening",
  },
  {
    id: "listening_b",
    group: "listening",
    part: "listening",
    subType: "section_b",
    label: "听力长对话",
    shortLabel: "长对话",
    subtitle: "Section B · 2 段校园/职场问答与转折定位",
    scoreHint: "每题 7.1 分 · 共 8 题",
    statsCategoryKey: "listening",
  },
  {
    id: "listening_c",
    group: "listening",
    part: "listening",
    subType: "section_c",
    label: "听力篇章",
    shortLabel: "听力篇章",
    subtitle: "Section C · 3 篇高权重短文精听与细节复盘",
    scoreHint: "每题 14.2 分 · 共 10 题",
    statsCategoryKey: "listening",
  },
  {
    id: "writing",
    group: "subjective",
    part: "writing",
    subType: "writing",
    label: "四级写作专项",
    shortLabel: "写作",
    subtitle: "Part I · 议论文/应用文审题立意与范文仿写",
    scoreHint: "15 分档 · 折合 106.5 分",
  },
  {
    id: "translation",
    group: "subjective",
    part: "translation",
    subType: "translation",
    label: "段落汉译英专项",
    shortLabel: "翻译",
    subtitle: "Part IV · 中国文化/社会经济高频表达训练",
    scoreHint: "15 分档 · 折合 106.5 分",
  },
];

export interface DrillQueueItem {
  paperId: string;
  paperTitle: string;
  year: number;
  month: number;
  part: "reading" | "listening" | "writing" | "translation";
  unitId: string;
  label: string;
  questionCount: number;
}

export interface DrillQueueState {
  topicId: DrillTopicId;
  topicLabel: string;
  mode: StudyMode;
  items: DrillQueueItem[];
  currentIndex: number;
  createdAt: string;
}

const DRILL_QUEUE_STORAGE_KEY = "cet4-drill-queue:v1";

export function isValidDrillTopicId(value: string | null | undefined): value is DrillTopicId {
  return DRILL_TOPICS.some((t) => t.id === value);
}

export function getDrillTopicMeta(id: DrillTopicId): DrillTopicMeta {
  return DRILL_TOPICS.find((t) => t.id === id) ?? DRILL_TOPICS[0];
}

export function buildDrillItemHref(item: DrillQueueItem, mode: StudyMode): string {
  const params = new URLSearchParams();
  params.set("part", item.part);
  params.set("unit", item.unitId);
  params.set("mode", mode);
  params.set("drill", "1");
  return `/practice/${encodeURIComponent(item.paperId)}?${params.toString()}`;
}

export function writeDrillQueue(queue: DrillQueueState): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      DRILL_QUEUE_STORAGE_KEY,
      JSON.stringify(queue)
    );
  } catch {
    // ignore storage errors
  }
}

export function readDrillQueue(): DrillQueueState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(DRILL_QUEUE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DrillQueueState>;
    if (
      !parsed ||
      !isValidDrillTopicId(parsed.topicId) ||
      !Array.isArray(parsed.items) ||
      parsed.items.length === 0
    ) {
      return null;
    }
    return {
      topicId: parsed.topicId,
      topicLabel:
        typeof parsed.topicLabel === "string"
          ? parsed.topicLabel
          : getDrillTopicMeta(parsed.topicId).label,
      mode: parsed.mode ?? "study",
      items: parsed.items,
      currentIndex:
        typeof parsed.currentIndex === "number" &&
        parsed.currentIndex >= 0 &&
        parsed.currentIndex < parsed.items.length
          ? parsed.currentIndex
          : 0,
      createdAt:
        typeof parsed.createdAt === "string"
          ? parsed.createdAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearDrillQueue(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(DRILL_QUEUE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
