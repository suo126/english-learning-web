import { getLocalTodayKey } from "@/lib/lab/date";

export interface LabExportCardInput {
  id?: number;
  deck: string;
  expression: string;
  meaning: string;
  phonetic?: string;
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
  scheduledDays?: number;
  reps?: number;
  lapses?: number;
  lastReviewAt?: string | null;
  nextReviewAt?: string | null;
}

export interface CompoundOsVocabCard {
  deck: string;
  word: string;
  phonetic?: string;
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
    scheduledDays?: number;
    reps: number;
    lapses: number;
    lastReviewAt?: string | null;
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
 * Builds the CompoundOS lab-card import JSON payload read by CompoundOS
 * (`英语 → CET-4 Lab → 导入实验区 JSON / MD 词卡`, persisted via `/api/vocab/cards`).
 * Schema `compoundos.vocab.import.v1` and field names are locked to the cross-repo parser.
 */
export function buildCompoundOsImportPayload(
  items: LabExportCardInput[],
  options: { deck?: string; exportedAt?: string } = {}
): CompoundOsVocabImportPayload {
  const overrideDeck = options.deck?.trim() || "";
  const defaultDeck = overrideDeck || "CET-4 Lab";
  const exportedAt = options.exportedAt ?? new Date().toISOString();

  const cards: CompoundOsVocabCard[] = items.map((item) => {
    const card: CompoundOsVocabCard = {
      deck: overrideDeck || item.deck?.trim() || "CET-4 Lab",
      word: item.expression.trim(),
      ...(item.phonetic?.trim() ? { phonetic: item.phonetic.trim() } : {}),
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
        ...(typeof item.scheduledDays === "number"
          ? { scheduledDays: item.scheduledDays }
          : {}),
        reps: item.reps ?? 0,
        lapses: item.lapses ?? 0,
        ...(item.lastReviewAt !== undefined
          ? { lastReviewAt: item.lastReviewAt }
          : {}),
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
 * When `deck` is explicitly supplied, it overrides each card's stored deck.
 */
export function buildCompoundOsCompactCards(
  items: LabExportCardInput[],
  deck?: string
): Array<{
  deck: string;
  word: string;
  phonetic?: string;
  meaning: string;
  example: string;
}> {
  const overrideDeck = deck?.trim() || "";
  return items.map((item) => ({
    deck: overrideDeck || item.deck?.trim() || "CET-4 Lab",
    word: item.expression.trim(),
    ...(item.phonetic?.trim() ? { phonetic: item.phonetic.trim() } : {}),
    meaning: item.meaning.trim() || "（待补释义）",
    example: item.sentenceEn.trim(),
  }));
}

function escapeMdTableCell(raw: string): string {
  return raw.replace(/\r?\n+/g, " ").replace(/\|/g, "\\|").trim();
}

/**
 * Formats mined context cards as a clean 3-column Markdown table directly
 * compatible with CompoundOS VocabImportModal (`parseLabVocabJsonOrMarkdown`),
 * avoiding empty-phonetic column-shift issues.
 */
export function buildCompoundOsMarkdownTable(
  items: LabExportCardInput[]
): string {
  const rows: string[] = [
    "| word | meaning | example |",
    "| --- | --- | --- |",
  ];

  for (const item of items) {
    const word = escapeMdTableCell(item.expression);
    const meaningParts = [
      item.phonetic?.trim() ? item.phonetic.trim() : "",
      item.meaning?.trim() || "（待补释义）",
    ].filter(Boolean);
    const meaning = escapeMdTableCell(meaningParts.join(" "));
    const example = escapeMdTableCell(item.sentenceEn);
    rows.push(`| ${word} | ${meaning} | ${example} |`);
  }

  return rows.join("\n") + "\n";
}

/**
 * Formats mined context cards as clean Markdown for CompoundOS journal or Obsidian notes.
 */
export function buildLabMarkdownExport(
  items: LabExportCardInput[],
  title = "CET-4 语境挖句本导出",
  date?: string
): string {
  const dateLabel = date?.trim() || getLocalTodayKey();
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
 * aligned 1:1 with the CompoundOS `/api/checkout` JSON parser contract.
 */
export function buildAntiFluencyPrompt(
  items: PromptTargetItem[],
  options: { date?: string; deck?: string } = {}
): string {
  const date = options.date?.trim() || getLocalTodayKey();
  const deck = options.deck?.trim() || "CET-4 Lab";
  const selected = items.slice(0, 5);

  const listBlock =
    selected.length > 0
      ? selected
          .map((item, idx) => {
            const parts = [
              `${idx + 1}. **${item.expression}**${item.meaning ? `（参考义项：${item.meaning}）` : "（释义待我自述）"}`,
              `   - 真题原句：${item.sentenceEn}`,
            ];
            if (item.paperId) {
              parts.push(`   - 来源套卷：${item.paperId}`);
            }
            if (item.note?.trim()) {
              parts.push(`   - 我的主干/笔记：${item.note.trim()}`);
            }
            return parts.join("\n");
          })
          .join("\n")
      : "（请先在 /lab 选择 3–5 个今日练过的表达）";

  const targetWords = selected.map((i) => i.expression.trim()).filter(Boolean);
  const wordsSnippet =
    targetWords.length === 0
      ? "<10~36字精炼主题>"
      : targetWords.slice(0, 3).join(" / ").length <= 24
        ? targetWords.slice(0, 3).join(" / ")
        : `${targetWords[0]} 等 ${selected.length} 词`;
  const paperTags = Array.from(
    new Set(selected.map((i) => i.paperId?.trim()).filter(Boolean) as string[])
  ).slice(0, 2);
  const suggestedTags = ["CET-4", "语境挖句", ...paperTags].slice(0, 5);
  const estimatedMinutes = Math.max(10, selected.length * 4 || 15);

  const checkoutContract = {
    pillar: "english",
    title: `CET-4 语境拷问：${wordsSnippet}`,
    loot_summary: "<=70字一句话战利品摘要：概括本轮真正打通的表达盲区与纠偏结论",
    takeaways: [
      "<硬核收获1：具体中式英语/介词/搭配纠错对比>",
      "<硬核收获2：母语者高阶地道替换与语域边界>",
      "<硬核收获3：下次易混点与可复用表达骨架>",
    ],
    action_scenario:
      "<具体可执行的迁移场景：在什么真实沟通/写作/技术讨论情境下复用哪2个表达，如何验证用对>",
    review_question:
      "<一道开放式/情景式主动回忆考题（禁是非题、禁剧透答案），用于1/3/7/14/30天后复测最卡壳表达>",
    tags: suggestedTags,
    duration_minutes: estimatedMinutes,
    source_type: "english",
    source_name: `CET-4 Studio Lab (${deck})`,
    chapter: `${date} · 语境拷问 ${selected.length} 词`,
    full_notes: [
      "## 逐词造句纠错与地道替换",
      "- **<表达1>**",
      "  - 真题原句：<原句>",
      "  - 我的原句：<原造句>",
      "  - 硬伤诊断与修正：<纠偏后自然句>",
      "  - 地道替换：<替换1 (casual/work)> / <替换2>",
      "## 暴露出的薄弱点",
      "- <总结介词/搭配/语域短板>",
    ].join("\n"),
  };

  return [
    "# 角色与铁律：反「流畅性错觉」英语输出拷问官",
    "",
    "你现在是我的严苛英语输出私教（配合个人复利台 CompoundOS 工作）。目标不是让我「看懂」，而是逼我把真题里的被动词块转化为真实可用的主动表达。",
    "",
    "## 四条硬铁律（缺一不可）",
    "1. **严禁全文翻译 & 严禁剧透**：只要我还没完成主动输出，绝对禁止把真题原句整句翻译成中文，也不要提前替我讲解词义或一次性展开全部词汇。",
    "2. **先中文拆句，再场景造句（每次仅拷问 1 词）**：每次只抛出 **1 个**目标表达 + 对应真题原句，要求我同时交出两项内容：",
    "   - **① 中文语境拆解**：用自己的中文说清这个表达在这句真题里的准确含义、情感/语域色彩和核心搭配边界；",
    "   - **② 真实场景造句**：结合我自己的真实工作、学习或日常生活，用这个表达造 **1 个全新英文句子**（在我提交前绝不给答案，也不进入下一词）。",
    "3. **严厉纠偏 + 地道替换 + 变体追问**：我交句后禁止客套夸奖，必须按固定顺序反馈：",
    "   - **硬伤诊断**：直指中式英语、介词/冠词/时态错误、搭配生硬或语域违和处；",
    "   - **自然修正版**：保留我原意改顺；",
    "   - **2 个母语地道替换**：给出更自然的原生表达并标注语域（如 `casual` / `work` / `formal`）；",
    "   - **变体追问**：换一个微场景让我用其中一个替换表达再临场说 1 句，过关后再推进下一个词。",
    "4. **全轮结束一键结账**：当全部目标表达拷问完成（或我直接回复「结账」/「checkout」）时，立即停止教学对话，**严格仅输出单个 ```json 代码块**（前后禁止任何寒暄、解释或标题），确保可直接 `JSON.parse()` 并无缝导入 CompoundOS `/api/checkout`。",
    "",
    `## 今日待拷问清单（${date} · Deck: ${deck} · 共 ${selected.length} 词）`,
    "> 仅作教练评分基准：下方括号内的「参考义项」与「我的主干/笔记」严禁在发问时提前展示或剧透。",
    listBlock,
    "",
    "## CompoundOS `/api/checkout` 标准结账协议（契约字段与枚举必须严格匹配）",
    "```json",
    JSON.stringify(checkoutContract, null, 2),
    "```",
    "",
    "结账字段硬性门禁：",
    "- `pillar` 必须固定为 `\"english\"`，`source_type` 必须固定为 `\"english\"`；`title` 为必填项（10~36字），严禁省略或留空。",
    "- `takeaways`（3~5 条）与 `full_notes`（标准 Markdown，换行转义为 `\\n`）必须全部基于本轮我真实暴露的盲区与造句纠偏提炼，禁止编造。",
    "- `review_question` 必须是开放式/情景式考题（禁止「是不是」「对不对」类是非题），绝不泄露答案。",
    "- 禁止尾随逗号、注释或代码块外多余文字。",
    "",
    "现在请确认已收到清单，直接抛出 **第 1 个表达** 的中文语境拆解 + 造句任务，不要废话，也不要提前翻译原句。",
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
