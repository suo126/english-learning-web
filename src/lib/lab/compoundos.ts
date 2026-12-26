export interface LabExportCardInput {
  id?: number;
  deck: string;
  expression: string;
  meaning: string;
  sentenceEn: string;
  sentenceZh?: string;
  paperId: string;
  paperTitle?: string;
  unitId?: string;
  sentenceId?: string;
  sourceKind?: string;
  startMs?: number | null;
  endMs?: number | null;
  note?: string;
  state?: string;
  stability?: number;
  difficulty?: number;
  reps?: number;
  lapses?: number;
  nextReviewAt?: string | null;
}

export interface CompoundOsVocabCard {
  deck: string;
  word: string;
  meaning: string;
  example: string;
  translation?: string;
  paperId?: string;
  sentenceId?: string;
  audioTimestampMs?: { startMs: number; endMs: number };
  fsrs?: {
    state: string;
    stability: number;
    difficulty: number;
    reps: number;
    lapses: number;
    nextReviewAt: string | null;
  };
  note?: string;
}

export interface CompoundOsVocabImportPayload {
  schema: "compoundos.vocab.import.v1";
  source: "cet4-studio-lab";
  exportedAt: string;
  deck: string;
  cards: CompoundOsVocabCard[];
}

export interface PromptTargetItem {
  expression: string;
  meaning?: string;
  sentenceEn: string;
  paperId?: string;
  note?: string;
}

export const DEFAULT_COMPOUNDOS_URL = "https://compoundos.suobai.dpdns.org";

export const AI_COACH_PLATFORMS = [
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com/app" },
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "deepseek", label: "DeepSeek", url: "https://chat.deepseek.com/" },
] as const;

/**
 * Validates and normalizes a user-configured CompoundOS URL.
 * Only permits http: or https: URLs to prevent javascript:/data: injection.
 */
export function normalizeCompoundOsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Builds the CompoundOS vocab/import JSON payload matching CompoundOS fields
 * (`deck`, `word`, `meaning`, `example` + rich optional CET-4 context & FSRS metadata).
 */
export function buildCompoundOsImportPayload(
  items: LabExportCardInput[],
  options: { deck?: string; exportedAt?: string } = {}
): CompoundOsVocabImportPayload {
  const defaultDeck = options.deck?.trim() || "CET-4 Lab";
  const exportedAt = options.exportedAt ?? new Date().toISOString();

  const cards: CompoundOsVocabCard[] = items.map((item) => {
    const card: CompoundOsVocabCard = {
      deck: item.deck?.trim() || defaultDeck,
      word: item.expression.trim(),
      meaning: item.meaning.trim() || "（待补释义）",
      example: item.sentenceEn.trim(),
    };

    if (item.sentenceZh?.trim()) {
      card.translation = item.sentenceZh.trim();
    }
    if (item.paperId?.trim()) {
      card.paperId = item.paperId.trim();
    }
    if (item.sentenceId?.trim()) {
      card.sentenceId = item.sentenceId.trim();
    }
    if (
      typeof item.startMs === "number" &&
      typeof item.endMs === "number" &&
      item.endMs > item.startMs
    ) {
      card.audioTimestampMs = {
        startMs: item.startMs,
        endMs: item.endMs,
      };
    }
    if (typeof item.stability === "number" && typeof item.difficulty === "number") {
      card.fsrs = {
        state: item.state || "new",
        stability: item.stability,
        difficulty: item.difficulty,
        reps: item.reps ?? 0,
        lapses: item.lapses ?? 0,
        nextReviewAt: item.nextReviewAt ?? null,
      };
    }
    if (item.note?.trim()) {
      card.note = item.note.trim();
    }

    return card;
  });

  return {
    schema: "compoundos.vocab.import.v1",
    source: "cet4-studio-lab",
    exportedAt,
    deck: defaultDeck,
    cards,
  };
}

/**
 * Compact array format for endpoints expecting a bare JSON array of
 * `{ deck, word, meaning, example }` objects.
 */
export function buildCompoundOsCompactCards(
  items: LabExportCardInput[],
  deck = "CET-4 Lab"
): Array<{ deck: string; word: string; meaning: string; example: string }> {
  return items.map((item) => ({
    deck: item.deck?.trim() || deck,
    word: item.expression.trim(),
    meaning: item.meaning.trim() || "（待补释义）",
    example: item.sentenceEn.trim(),
  }));
}

/**
 * Formats mined context cards as clean Markdown for CompoundOS journal or Obsidian notes.
 */
export function buildLabMarkdownExport(
  items: LabExportCardInput[],
  title = "CET-4 语境挖句本导出"
): string {
  const dateLabel = new Date().toISOString().slice(0, 10);
  const lines: string[] = [
    `# ${title} (${dateLabel})`,
    "",
    `> 共 ${items.length} 条真题语境卡 · 来源：CET-4 Studio Lab`,
    "",
  ];

  items.forEach((item, idx) => {
    const timeTag =
      typeof item.startMs === "number" && typeof item.endMs === "number"
        ? ` · 音频 ${(item.startMs / 1000).toFixed(1)}s–${(item.endMs / 1000).toFixed(1)}s`
        : "";
    lines.push(
      `## ${idx + 1}. ${item.expression}${item.meaning ? ` — ${item.meaning}` : ""}`
    );
    lines.push(`- **原句**：${item.sentenceEn}`);
    if (item.sentenceZh?.trim()) {
      lines.push(`- **译文**：${item.sentenceZh.trim()}`);
    }
    lines.push(
      `- **来源**：\`${item.paperId}\`${item.paperTitle ? ` (${item.paperTitle})` : ""}${timeTag}`
    );
    if (item.note?.trim()) {
      lines.push(`- **笔记**：${item.note.trim()}`);
    }
    lines.push("");
  });

  return lines.join("\n").trim() + "\n";
}

/**
 * Builds the strict "Anti-Fluency-Illusion" AI sentence-making interrogation prompt
 * with CompoundOS `/api/checkout` JSON checkout protocol.
 */
export function buildAntiFluencyPrompt(
  items: PromptTargetItem[],
  options: { date?: string; deck?: string } = {}
): string {
  const date = options.date ?? new Date().toISOString().slice(0, 10);
  const deck = options.deck?.trim() || "CET-4 Lab";
  const selected = items.slice(0, 5);

  const listBlock =
    selected.length > 0
      ? selected
          .map((item, idx) => {
            const parts = [
              `${idx + 1}. **${item.expression}**${item.meaning ? `（参考线索：${item.meaning}）` : ""}`,
              `   - 真题原句：${item.sentenceEn}`,
            ];
            if (item.paperId) {
              parts.push(`   - 来源套卷：${item.paperId}`);
            }
            if (item.note?.trim()) {
              parts.push(`   - 个人主干/备注：${item.note.trim()}`);
            }
            return parts.join("\n");
          })
          .join("\n")
      : "（请先在 /lab 选择 3–5 个今日练过的表达）";

  return [
    "# 角色与铁律：反「流畅性错觉」英语输出拷问官",
    "",
    "你现在是我的严格英语输出教练（配合我的个人复利台 CompoundOS 工作）。请严格遵守以下规则：",
    "1. **严禁全文翻译**：绝对不要直接把真题原句翻译成中文，也不要替我把所有词一次性讲完。",
    "2. **严禁被动喂饭**：每次只拷问 **1 个**目标表达。先逼我用中文说出它在这句真题语境里的准确含义与搭配边界，并要求我结合自己的真实生活/工作场景造 1 个全新英文句子。",
    "3. **严厉纠错 + 地道替换**：我交出造句后，先挑出中式英语、搭配错误、时态/介词硬伤（不要客套夸奖），然后给出 2 个更自然地道的母语者替代表达，最后追问 1 个变体情境才进入下一个词。",
    "4. **全轮结束结账**：等全部目标表达拷问完毕（或我回复「结账 / checkout」），立刻输出下方标准 CompoundOS `/api/checkout` JSON，放在单个 ```json 代码块中，方便我一键回写复利台。",
    "",
    `## 今日待拷问清单（${date} · Deck: ${deck}）`,
    listBlock,
    "",
    "## CompoundOS `/api/checkout` 标准结账协议（全部考完后输出）",
    "```json",
    JSON.stringify(
      {
        endpoint: "/api/checkout",
        schema: "compoundos.checkout.v1",
        source: "cet4-studio-lab",
        date,
        deck,
        focus: "active-sentence-production",
        items: [
          {
            deck,
            word: "<目标表达>",
            meaning: "<语境核心释义>",
            example: "<真题原句或纠错后最佳例句>",
            userSentence: "<学习者原造句>",
            correctedSentence: "<纠错后的地道版本>",
            nativeUpgrades: ["<地道替换1>", "<地道替换2>"],
            masteryScore: 4,
            weakPoint: "<暴露出的薄弱点：搭配/介词/语域>",
          },
        ],
        summary: "<30字以内复盘结论与下次重点>",
        completedCount: selected.length,
      },
      null,
      2
    ),
    "```",
    "",
    "现在请直接从第 1 个表达开始向我发问，不要废话，也不要提前剧透答案。",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Active Cloze Recall evaluation (case, punctuation, and minor typo tolerant)
// ---------------------------------------------------------------------------

export interface ClozeEvaluationResult {
  status: "empty" | "exact" | "close" | "miss";
  feedback: string;
  normalizedInput: string;
  normalizedExpected: string;
}

/**
 * Resolves the active set of CompoundOS AI-interrogation keys:
 * - Before manual customization: preserves explicit picks (e.g. saved/pushed cards)
 *   and auto-fills in pool priority order (custom -> saved cards -> warm-up) up to
 *   `minDefault` (default 3), capped at `maxLimit` (default 5).
 * - After manual customization: strictly reflects the user's chosen `manualKeys`.
 */
export function resolveBridgeSelectedKeys(options: {
  poolKeys: string[];
  manualKeys: ReadonlySet<string>;
  customized: boolean;
  minDefault?: number;
  maxLimit?: number;
}): string[] {
  const {
    poolKeys,
    manualKeys,
    customized,
    minDefault = 3,
    maxLimit = 5,
  } = options;
  const poolSet = new Set(poolKeys);
  const picked: string[] = [];
  const seen = new Set<string>();

  for (const key of poolKeys) {
    if (manualKeys.has(key) && poolSet.has(key) && !seen.has(key)) {
      picked.push(key);
      seen.add(key);
      if (picked.length >= maxLimit) return picked;
    }
  }

  if (customized) {
    return picked;
  }

  const target = Math.min(minDefault, poolKeys.length, maxLimit);
  for (const key of poolKeys) {
    if (picked.length >= target) break;
    if (!seen.has(key)) {
      picked.push(key);
      seen.add(key);
    }
  }

  return picked;
}

function normalizeClozeText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "")
    .replace(/\s+/g, " ");
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function evaluateClozeAttempt(
  input: string,
  expected: string
): ClozeEvaluationResult {
  const normalizedInput = normalizeClozeText(input);
  const normalizedExpected = normalizeClozeText(expected);

  if (!normalizedInput) {
    return {
      status: "empty",
      feedback: "先凭刚才听到的声音试着拼出关键表达，再点核对；或直接点击「先口头回忆再揭示」。",
      normalizedInput,
      normalizedExpected,
    };
  }

  if (normalizedInput === normalizedExpected) {
    return {
      status: "exact",
      feedback: "拼写准确！声音与词形已成功对齐，点下方进入跟读节奏。",
      normalizedInput,
      normalizedExpected,
    };
  }

  // Tolerate minor spelling slip (edit distance 1 for >=5 chars, or 2 for >=9 chars)
  const dist = levenshteinDistance(normalizedInput, normalizedExpected);
  const maxMinorDist =
    normalizedExpected.length >= 9 ? 2 : normalizedExpected.length >= 5 ? 1 : 0;

  if (maxMinorDist > 0 && dist <= maxMinorDist) {
    return {
      status: "close",
      feedback: `差一点就全对！正确拼写是 “${expected}”，注意字母细节。`,
      normalizedInput,
      normalizedExpected,
    };
  }

  return {
    status: "miss",
    feedback: `参考原词是 “${expected}”，建议立刻重听 1 遍把音形连起来。`,
    normalizedInput,
    normalizedExpected,
  };
}
