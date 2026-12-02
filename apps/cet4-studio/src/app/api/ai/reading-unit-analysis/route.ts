import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { chatCompletionRaw, getLlmConfig } from "@/lib/ai/client";
import {
  ReadingClozeGapSchema,
  ReadingCutFluffItemSchema,
  ReadingOptionCoachAnalysisSchema,
  ReadingParaphrasePairSchema,
  ReadingPassageMapItemSchema,
  ReadingSentenceAnatomySchema,
  ReadingUnitAnalysisSchema,
  ReadingWordBeadSchema,
  type ReadingUnitAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import { getBuiltinReadingAnalysis } from "@/lib/ai/reading-analysis-demo";
import { ensureDbReady } from "@/lib/db";
import { aiCache } from "@/lib/db/schema";
import { loadPaperById } from "@/lib/papers/loader";
import type { ObjectiveQuestion, ReadingUnit } from "@/lib/schema/paper";

export const dynamic = "force-dynamic";

const CACHE_VERSION = "v2";

function buildCacheKey(paperId: string, unitId: string): string {
  return `reading-analysis:${CACHE_VERSION}:${paperId}:${unitId}`;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("Invalid JSON from LLM");
  }
}

function sanitizeAnalysisForUnit(
  paperId: string,
  unit: ReadingUnit,
  raw: ReadingUnitAnalysis
): ReadingUnitAnalysis {
  const validSentenceIds = new Set(
    unit.paragraphs.flatMap((p) => p.sentences.map((s) => s.id))
  );
  const validParagraphIds = new Set(unit.paragraphs.map((p) => p.id));
  const qById = new Map(unit.questions.map((q) => [q.id, q]));
  const qByNum = new Map(unit.questions.map((q) => [q.number, q]));

  const cleanTranslations: Record<string, string> = {};
  for (const [sid, zh] of Object.entries(raw.sentenceTranslations ?? {})) {
    if (validSentenceIds.has(sid) && typeof zh === "string" && zh.trim()) {
      cleanTranslations[sid] = zh.trim();
    }
  }

  const cleanPassageMap = raw.passageMap
    .filter((item) => validParagraphIds.has(item.paragraphId))
    .map((item) => ({
      ...item,
      paragraphLabel: item.paragraphLabel || item.paragraphId,
    }));

  const cleanAnatomy = raw.sentenceAnatomy
    .filter((item) => validSentenceIds.has(item.sentenceId))
    .map((item) => ({
      ...item,
      referents: item.referents
        .filter(
          (ref) =>
            !ref.targetSentenceId ||
            validSentenceIds.has(ref.targetSentenceId)
        )
        .map((ref) => ({
          ...ref,
          targetSentenceId: ref.targetSentenceId
            ? validSentenceIds.has(ref.targetSentenceId)
              ? ref.targetSentenceId
              : undefined
            : undefined,
        })),
    }));

  const cleanQuestions = raw.questions
    .map((item) => {
      const targetQ =
        qById.get(item.questionId) ?? qByNum.get(item.questionNumber);
      if (!targetQ) return null;
      const evidenceIds = item.evidenceSentenceIds.filter((id) =>
        validSentenceIds.has(id)
      );

      const officialKey = targetQ.answer.trim().toUpperCase();

      // Normalize per-option coach analysis: uppercase labels, drop hallucinated
      // labels not in targetQ.options, dedupe trapTags, and force isCorrect to
      // agree with the official answer so the AI can never contradict the key.
      const validOptionKeys = new Set(
        (targetQ.options ?? []).map((o) => o.key.trim().toUpperCase())
      );
      const optionMap = new Map<
        string,
        (typeof item.optionsAnalysis)[number]
      >();
      for (const opt of item.optionsAnalysis) {
        const label = opt.label.trim().toUpperCase();
        if (!label) continue;
        if (validOptionKeys.size > 0 && !validOptionKeys.has(label)) continue;
        const dedupedTags = Array.from(
          new Set(opt.trapTags.map((t) => t.trim()).filter(Boolean))
        );
        optionMap.set(label, {
          ...opt,
          label,
          trapTags: dedupedTags,
          isCorrect: label === officialKey,
        });
      }
      // Preserve every official option of careful reading (A/B/C/D), filling
      // in placeholders if the model skipped one.
      for (const opt of targetQ.options ?? []) {
        const label = opt.key.trim().toUpperCase();
        if (!optionMap.has(label)) {
          optionMap.set(label, {
            label,
            optionZh: "",
            polarity: "neutral",
            trapTags: [],
            isCorrect: label === officialKey,
            whyPickedPsych: "",
            oneLineKill: "",
          });
        }
      }
      const optionsAnalysis = [...optionMap.values()].sort((a, b) =>
        a.label.localeCompare(b.label)
      );

      // Keep paraphrasePairs (v2 coach) and synonymPairs (legacy) in sync:
      // whichever side is missing is backfilled from the other.
      let paraphrasePairs = item.paraphrasePairs;
      let synonymPairs = item.synonymPairs;
      if (paraphrasePairs.length === 0 && synonymPairs.length > 0) {
        paraphrasePairs = synonymPairs.map((pair) => ({
          original: pair.passagePhrase,
          optionText: pair.optionPhrase,
          meaningZh: "",
        }));
      } else if (synonymPairs.length === 0 && paraphrasePairs.length > 0) {
        synonymPairs = paraphrasePairs.map((pair) => ({
          passagePhrase: pair.original,
          optionPhrase: pair.optionText,
        }));
      }

      return {
        ...item,
        questionId: targetQ.id,
        questionNumber: targetQ.number,
        correctKey: targetQ.answer,
        evidenceSentenceIds:
          evidenceIds.length > 0
            ? evidenceIds
            : (targetQ.evidenceSentenceIds ?? []).filter((id) =>
                validSentenceIds.has(id)
              ),
        optionsAnalysis,
        paraphrasePairs,
        synonymPairs,
      };
    })
    .filter((q): q is NonNullable<typeof q> => q !== null);

  return {
    paperId,
    unitId: unit.id,
    unitType: unit.type,
    passageMap: cleanPassageMap,
    questionZones: raw.questionZones,
    corePitfalls: raw.corePitfalls,
    sentenceTranslations: cleanTranslations,
    sentenceAnatomy: cleanAnatomy,
    questions: cleanQuestions,
  };
}

function tryParseCachedRow(contentJson: string): ReadingUnitAnalysis | null {
  try {
    const outer = JSON.parse(contentJson) as {
      text?: string;
      analysis?: unknown;
    };
    const payload =
      outer.analysis !== undefined
        ? outer.analysis
        : typeof outer.text === "string"
          ? extractJsonObject(outer.text)
          : outer;
    const valid = ReadingUnitAnalysisSchema.safeParse(payload);
    return valid.success ? valid.data : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim();
  const unitId = url.searchParams.get("unitId")?.trim();

  if (!paperId || !unitId) {
    return NextResponse.json(
      { error: "paperId and unitId are required" },
      { status: 400 }
    );
  }

  const configured = Boolean(getLlmConfig());
  const cacheKey = buildCacheKey(paperId, unitId);
  const db = await ensureDbReady();
  const rows = await db
    .select()
    .from(aiCache)
    .where(eq(aiCache.cacheKey, cacheKey))
    .limit(1);

  if (rows.length > 0) {
    const parsed = tryParseCachedRow(rows[0].contentJson);
    if (parsed) {
      return NextResponse.json({
        configured,
        cached: true,
        source: "ai_cache",
        model: rows[0].model,
        analysis: parsed,
      });
    }
    // Self-heal corrupted/incompatible cached row so subsequent GETs don't stay stuck
    await db.delete(aiCache).where(eq(aiCache.cacheKey, cacheKey));
  }

  // Fallback to built-in rich static demo for sample-cet4
  const demo = getBuiltinReadingAnalysis(paperId, unitId);
  if (demo) {
    return NextResponse.json({
      configured,
      cached: true,
      source: "builtin-demo",
      model: "builtin-demo",
      analysis: demo,
    });
  }

  return NextResponse.json({
    configured,
    cached: false,
    source: null,
    model: "",
    analysis: null,
  });
}

const PostSchema = z.object({
  paperId: z.string().min(1),
  unitId: z.string().min(1),
  forceRefresh: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Parallel sub-call contracts
// ---------------------------------------------------------------------------

const ReadingQuestionZoneSchema = z.object({
  questionRange: z.string().min(1),
  paragraphHint: z.string().min(1),
  focus: z.string().default(""),
});

/** Track A1 output: sentence translations only (small, fast). */
const TranslationsOutputSchema = z.object({
  sentenceTranslations: z.record(z.string(), z.string()).default({}),
});

/** Track A2 output: passage structure + key sentence anatomy only (small, fast). */
const PassageStructureOutputSchema = z.object({
  passageMap: z.array(ReadingPassageMapItemSchema).default([]),
  questionZones: z.array(ReadingQuestionZoneSchema).default([]),
  corePitfalls: z.array(z.string()).default([]),
  sentenceAnatomy: z.array(ReadingSentenceAnatomySchema).default([]),
});

/** Merged passage output. */
type PassageAnalysisOutput = z.infer<typeof PassageStructureOutputSchema> &
  z.infer<typeof TranslationsOutputSchema>;

/**
 * Call B1..Bk output: Coach v2 question fields only.
 * Legacy duplicate bloat (distractors / synonymPairs / prePrediction /
 * correctReasoning) is intentionally NOT requested from the LLM — synonymPairs
 * are derived from paraphrasePairs during sanitization.
 */
const safeStr = z.preprocess(
  (v) => (v === null || v === undefined ? "" : String(v)),
  z.string()
);
const safeStrArr = z.preprocess(
  (v) =>
    Array.isArray(v)
      ? v.map((x) => (x == null ? "" : String(x).trim())).filter(Boolean)
      : typeof v === "string" && v.trim()
        ? [v.trim()]
        : [],
  z.array(z.string())
);

const QuestionBatchItemSchema = z.object({
  questionId: z.coerce.string().min(1),
  questionNumber: z.coerce.number().int().positive(),
  questionType: safeStr.default("阅读理解"),
  stemKeywords: safeStrArr.default([]),
  paragraphRange: safeStr.default(""),
  evidenceSentenceIds: safeStrArr.default([]),
  trapTags: safeStrArr.default([]),
  stemZh: safeStr.default(""),
  locateMethod: safeStr.default(""),
  cutFluff: z.preprocess(
    (v) =>
      Array.isArray(v)
        ? v.filter(
            (x) =>
              x &&
              typeof x === "object" &&
              typeof (x as { text?: unknown }).text === "string" &&
              (x as { text: string }).text.trim().length > 0
          )
        : [],
    z.array(ReadingCutFluffItemSchema)
  ).default([]),
  wordBeads: z.preprocess(
    (v) =>
      Array.isArray(v)
        ? v.filter(
            (x) =>
              x &&
              typeof x === "object" &&
              typeof (x as { text?: unknown }).text === "string" &&
              (x as { text: string }).text.trim().length > 0
          )
        : [],
    z.array(ReadingWordBeadSchema)
  ).default([]),
  sentenceSignalSummary: safeStr.default(""),
  paraphrasePairs: z.preprocess(
    (v) =>
      Array.isArray(v)
        ? v.filter(
            (x) =>
              x &&
              typeof x === "object" &&
              typeof (x as { original?: unknown }).original === "string" &&
              (x as { original: string }).original.trim().length > 0 &&
              typeof (x as { optionText?: unknown }).optionText === "string" &&
              (x as { optionText: string }).optionText.trim().length > 0
          )
        : [],
    z.array(ReadingParaphrasePairSchema)
  ).default([]),
  optionsAnalysis: z.array(ReadingOptionCoachAnalysisSchema).default([]),
  clozeGap: ReadingClozeGapSchema.optional(),
});

const QuestionBatchOutputSchema = z.object({
  questions: z.array(QuestionBatchItemSchema).default([]),
});

type QuestionBatchItem = z.infer<typeof QuestionBatchItemSchema>;

type MergedQuestion = QuestionBatchItem & {
  correctKey: string;
  correctReasoning: string;
};

const EMPTY_PASSAGE_OUTPUT: PassageAnalysisOutput = {
  passageMap: [],
  questionZones: [],
  corePitfalls: [],
  sentenceTranslations: {},
  sentenceAnatomy: [],
};

const JSON_RETRY_HINT =
  "\n\n【重试提醒】上一次输出不是合法 JSON 或不符合约定结构。请只输出一个合法 JSON 对象：不要 markdown 代码块、不要任何解释文字、不要遗漏必填字段。";

async function callJsonWithRetry<S extends z.ZodTypeAny>(
  systemPrompt: string,
  userPrompt: string,
  schema: S,
  label: string,
  retries = 1
): Promise<z.infer<S> | null> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const result = await chatCompletionRaw({
        systemPrompt,
        userPrompt: attempt === 0 ? userPrompt : userPrompt + JSON_RETRY_HINT,
        responseFormatJson: true,
        temperature: attempt === 0 ? 0.25 : 0.1,
      });

      if (!result.configured) {
        console.warn(`[api/ai/reading-unit-analysis] ${label}: LLM 未配置`);
        return null;
      }
      if (!result.content) {
        console.warn(
          `[api/ai/reading-unit-analysis] ${label}: 空内容（第 ${attempt + 1} 次）`
        );
        continue;
      }

      const parsed = extractJsonObject(result.content);
      const valid = schema.safeParse(parsed);
      if (valid.success) return valid.data;

      console.warn(
        `[api/ai/reading-unit-analysis] ${label}: JSON 结构不符（第 ${attempt + 1} 次）`,
        valid.error.flatten()
      );
    } catch (err) {
      console.warn(
        `[api/ai/reading-unit-analysis] ${label}: 调用或解析失败（第 ${attempt + 1} 次）`,
        err
      );
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Prompt builders (token-dieted, Coach v2 fields only)
// ---------------------------------------------------------------------------

const COACH_PERSONA =
  "你是一对一四级阅读教练，此刻就坐在学生旁边，拿着这篇真题逐题复盘。说话必须短、直、说人话：像教练敲着桌子讲重点，严禁「本题考查考生对文章细节的理解」这类官话套话。";

function buildPassageTypeGuidance(unit: ReadingUnit): string {
  if (unit.type === "banked_cloze") {
    return [
      "本篇为「选词填空（banked_cloze）」：",
      "- passageMap 覆盖全部段落，概括每段语境走向（观点/转折/举例/结论）。",
      "- sentenceAnatomy 优先精析含空句（最多 8 句），modifiers 中可包含含 {{n}} 占位符的原文片段；简单背景句不要浪费篇幅。",
      "- corePitfalls 重点写词性误判、单复数/可数性、固定搭配、语境极性反转等通病。",
    ].join("\n");
  }
  if (unit.type === "long_reading") {
    return [
      "本篇为「长篇阅读/段落信息匹配（long_reading）」：",
      "- passageMap 必须覆盖全部段落，mainIdea 概括该段在全文中的功能（观点/例证/转折/结论），便于按题干回段匹配。",
      "- sentenceAnatomy 优先精析各题匹配到的证据句（最多 8 句），特别标注转折、否定与指代。",
      "- corePitfalls 重点写「原词锁段」「跨句改写漏看」「数字/主体归属」等长篇匹配通病。",
    ].join("\n");
  }
  return [
    "本篇为「仔细阅读（careful_reading）」：",
    "- passageMap 按段概括论证走向，标出转折与态度变化。",
    "- sentenceAnatomy 优先精析每道题对应的证据句（最多 8 句），特别标注 however / yet / while / whereas / not ... but 等转折与否定词，以及 it / this / that / such 等指代。",
    "- corePitfalls 重点写原词诱饵、极性反转、主体/时间错位、绝对词秒杀等细节题通病。",
  ].join("\n");
}

function buildTranslationsSystemPrompt(): string {
  return `你是专业英语四级翻译。请把所给英文短文的每一句翻译成简洁、准确、自然的中文。
只返回一个合法 JSON 对象（不要 markdown 代码块，不要任何解释）：
{
  "sentenceTranslations": {
    "<sentence.id>": "简洁准确的中文翻译"
  }
}
要求：
1. key 必须严格使用原文方括号里的 sentence.id，覆盖全部句子。
2. 每句只写一句简洁准确的中文，不扩写、不点评。`;
}

function buildPassageSystemPrompt(unit: ReadingUnit): string {
  return `${COACH_PERSONA}

本次你只负责「全文结构 + 关键句解剖」，不要输出逐句翻译，也不要输出题目选项分析。

只返回一个合法 JSON 对象（不要 markdown 代码块，不要任何额外解释），结构如下：
{
  "passageMap": [
    { "paragraphId": "<原文段落 id>", "paragraphLabel": "第 1 段 / A", "mainIdea": "15-35 个中文字，口语化概括这段在干嘛", "toneShift": "引出现象/转折批判/实验佐证/对策展望", "polarity": "positive|negative|contrast|neutral" }
  ],
  "questionZones": [
    { "questionRange": "第 46–50 题", "paragraphHint": "第 2–4 段", "focus": "这组题怎么定位、怎么预判，一句话说透" }
  ],
  "corePitfalls": ["本篇最容易踩的坑 1", "坑 2", "坑 3"],
  "sentenceAnatomy": [
    {
      "sentenceId": "<sentence.id>",
      "subject": "原句逐字连续的核心主语（找不到就填 ""，禁止填 null）",
      "predicate": "原句逐字连续的核心谓语（禁止填 null）",
      "object": "原句逐字连续的核心宾语/表语（没有就填 ""，禁止填 null）",
      "modifiers": ["原句逐字连续的修饰成分"],
      "turnWords": ["原句逐字连续的转折/否定/让步词"],
      "polarity": "positive|negative|contrast|neutral",
      "polarityNote": "极性判断与语气说明",
      "referents": [
        { "pronoun": "it/this/that 等原句逐字片段", "refersTo": "指代对象说明", "targetSentenceId": "被指代句的 sentence.id（没有就填 ""）" }
      ],
      "backboneZh": "主干一句话中文"
    }
  ]
}

【省 token 硬性约束】
1. sentenceAnatomy 只精析 4-6 个最关键的句子（优先证据句 + 含 however / yet / while / whereas / not ... but 转折否定、或 it / this / that / such 指代的复杂句）；简单背景句不要拆。
2. 所有字符串字段绝不允许返回 null，没有内容一律返回空字符串 ""。
3. passageMap.mainIdea 控制在 15-35 个中文字，口语化、一针见血。
4. subject / predicate / object / modifiers / turnWords / referents.pronoun 必须是所给英文原句的逐字连续子串（区分大小写）。
5. sentenceId 与 referents.targetSentenceId 必须严格使用原文方括号中的 sentence.id；passageMap 覆盖全部段落，paragraphId 严格使用原文段落 id。

${buildPassageTypeGuidance(unit)}`;
}

function buildQuestionTypeGuidance(unit: ReadingUnit): string {
  if (unit.type === "banked_cloze") {
    return [
      "7. 每题必须输出 clozeGap：requiredPos（词性）、syntaxRole（语法角色）、contextPolarity（语境正负极性）与 samePosCandidates。",
      "8. samePosCandidates 必须从词库中挑同词性词，至少覆盖 2 个干扰候选 + 正确项，讲清可数性、单复数、固定搭配等硬约束；正确项 verdict 以「✔ 正确」开头，一句话说死。",
      "9. wordBeads 把含空句的主干串成 4-6 颗珠子，答案词标 vocab_blank 脱敏；sentenceSignalSummary 用 🟢/🔴/🟡/➡️ 给出整句信号。",
      "10. optionsAnalysis 一律输出空数组 []。",
    ].join("\n");
  }
  if (unit.type === "long_reading") {
    return [
      "7. questionType 统一为「段落信息匹配」，paragraphRange 填写匹配到的段落字母（如「C 段」），evidenceSentenceIds 必须取自该段落的 sentence.id。",
      "8. paraphrasePairs 写 1-2 组题干与原文的跨句同义改写，这是长篇匹配的锁分核心。",
      "9. locateMethod 要写出「先用哪个独特词锁段、再用哪两条信息核对」的完整夹逼路径，明确提醒「原词锁段」陷阱。",
      "10. optionsAnalysis 一律输出空数组 []。",
    ].join("\n");
  }
  return [
    "7. 每道题必须为 A/B/C/D 四项全部输出 optionsAnalysis：label 大写；isCorrect 必须与官方答案一致（有且仅有一个 true）。",
    "8. 错误项必须写第二人称 whyPickedPsych（≤45字，直白点破手滑心理）和 oneLineKill（≤35字，一句话秒杀）；正确项的 whyPickedPsych 与 oneLineKill 必须是空字符串，trapTags 可为空数组。",
    "9. paraphrasePairs 写清「原文表达 ↔ 正确项改写 ↔ 中文含义」的锁分链条，1-2 组。",
  ].join("\n");
}

function buildQuestionBatchSystemPrompt(
  unit: ReadingUnit,
  batchSize: number
): string {
  const optionsSchema =
    unit.type === "careful_reading"
      ? `,
      "optionsAnalysis": [
        {
          "label": "A",
          "optionZh": "选项准确中文翻译",
          "polarity": "positive|negative|neutral",
          "trapTags": ["原词诱饵", "过度绝对化", "极性冲突", "时间/主体错位", "因果倒置", "无中生有", "绝对词秒杀"],
          "isCorrect": false,
          "whyPickedPsych": "≤45字，第二人称直白点破手滑心理（仅错误项填写；正确项必须是空字符串）",
          "oneLineKill": "≤35字，一句话避坑秒杀结论（仅错误项填写；正确项必须是空字符串）"
        }
      ]`
      : "";

  const clozeSchema =
    unit.type === "banked_cloze"
      ? `,
      "clozeGap": {
        "requiredPos": "形容词 (adj.)",
        "syntaxRole": "系动词 feels 后作表语",
        "contextPolarity": "positive|negative|contrast|neutral",
        "samePosCandidates": [
          { "key": "C", "word": "constant", "pos": "adj.", "verdict": "排除理由或 ✔ 正确理由（教练口吻，一句话说死）" }
        ]
      }`
      : "";

  return `${COACH_PERSONA}

本次你只解析指定的 ${batchSize} 道题。只返回一个合法 JSON 对象（不要 markdown 代码块，不要任何额外解释），结构如下：
{
  "questions": [
    {
      "questionId": "<原题 id>",
      "questionNumber": 46,
      "questionType": "细节事实题/原因细节题/段落对比题/态度推断题/段落信息匹配/选词填空·词性语境",
      "stemKeywords": ["题干中的定位词"],
      "paragraphRange": "第 2 段 / B 段",
      "evidenceSentenceIds": ["最精确的 1-2 个证据句 sentence.id，必须严格取自原文方括号 ID"],
      "trapTags": ["从 backbone_predicate / empty_subject_ref / polarity_negation / original_word_trap / logic_mismatch / long_matching_paraphrase / banked_cloze_pos 中选 1-3 个"],
      "stemZh": "题干准确中文翻译",
      "locateMethod": "一句话讲清怎么靠题干定位词 + 题号夹逼找到定位句",
      "cutFluff": [{ "text": "定位句中逐字连续的英文废话", "reason": "定语从句废话，直接划掉" }],
      "wordBeads": [{ "text": "定位句核心意群（英文原文）", "zh": "该意群中文", "type": "normal|vocab_blank|green_light|red_light|yellow_light" }],
      "sentenceSignalSummary": "用「🔴 负向否定：具体结论」或「🟢 正向肯定：具体结论」或「🟡 谨慎推测：具体结论」写出定位句核心信号（严禁写省略号）",
      "paraphrasePairs": [{ "original": "原文表达", "optionText": "选项/答案的改写表达", "meaningZh": "中文含义" }]${optionsSchema}${clozeSchema}
    }
  ]
}

【硬性约束】
1. 只输出本次指定的 ${batchSize} 道题，questionId 与 questionNumber 必须与所给题目一一对应，不得输出其他题。
2. 严禁输出 distractors / synonymPairs / prePrediction / correctReasoning / correctKey 等旧字段；这些字段已废弃，多写只会浪费 token。
3. evidenceSentenceIds 必须是最精确的 1-2 个证据句 sentence.id，严格取自原文方括号 ID，不得编造。
4. 每题必须输出 stemZh、locateMethod、cutFluff（0-2 条）、wordBeads（4-6 颗）、sentenceSignalSummary、paraphrasePairs（1-2 组）；cutFluff.text 必须是定位句的逐字英文片段。
5. wordBeads 按原文语序把定位句主干拆成 4-6 颗意群珠：四级较难生词标 vocab_blank（前端会脱敏成 _ (原词)）；肯定/促进/因果顺向词标 green_light；否定/转折/反向/缺失词（without / fail to / barely / but / however / far from / rarely / contrary to 等）标 red_light；猜测/保留/弱化语气（feels as if / seem / may / might / roughly 等）标 yellow_light；其余标 normal。
6. stemZh 必须准确翻译题干，不许糊弄。
${buildQuestionTypeGuidance(unit)}`;
}

function formatQuestionForPrompt(
  question: ObjectiveQuestion,
  includeOptions: boolean
): string {
  const lines = [
    `Question ${question.number} (id="${question.id}")${question.prompt ? `: ${question.prompt}` : ""}`,
  ];
  if (includeOptions) {
    for (const option of question.options ?? []) {
      lines.push(`  ${option.key}. ${option.text}`);
    }
  }
  lines.push(`Official Answer: ${question.answer}`);
  return lines.join("\n");
}

function buildPassageUserPrompt(
  paperTitle: string,
  unit: ReadingUnit,
  passageText: string,
  wordBankLines: string
): string {
  return [
    `试卷：${paperTitle}`,
    `篇目：${unit.sectionLabel} - ${unit.title}（unitId=${unit.id}, type=${unit.type}）`,
    `阅读原文（每句前 [id] 为唯一句号）：\n${passageText}`,
    wordBankLines
      ? `选词填空词库（判断语境时参考，不要逐词分析）：\n${wordBankLines}`
      : "",
    `本篇题目速览（只用于判断哪些句子是证据句，不要输出任何题目解析）：\n${unit.questions
      .map((q) => formatQuestionForPrompt(q, false))
      .join("\n\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildQuestionBatchUserPrompt(params: {
  paperTitle: string;
  unit: ReadingUnit;
  passageText: string;
  wordBankLines: string;
  batch: ObjectiveQuestion[];
}): string {
  const { paperTitle, unit, passageText, wordBankLines, batch } = params;
  return [
    `试卷：${paperTitle}`,
    `篇目：${unit.sectionLabel} - ${unit.title}（unitId=${unit.id}, type=${unit.type}）`,
    `阅读原文（每句前 [id] 为唯一句号，定位与 evidenceSentenceIds 必须使用这些 id）：\n${passageText}`,
    wordBankLines ? `选词填空词库：\n${wordBankLines}` : "",
    `本次只需解析以下 ${batch.length} 道题（其他题一律不要输出）：\n${batch
      .map((q) => formatQuestionForPrompt(q, unit.type === "careful_reading"))
      .join("\n\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Small batches so every batch streams in parallel and finishes in ~15-22s. */
function chunkQuestions(
  questions: ObjectiveQuestion[],
  unitType: ReadingUnit["type"]
): ObjectiveQuestion[][] {
  const batchSize = unitType === "careful_reading" ? 1 : 3;
  const batches: ObjectiveQuestion[][] = [];
  for (let i = 0; i < questions.length; i += batchSize) {
    batches.push(questions.slice(i, i + batchSize));
  }
  return batches;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = PostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { paperId, unitId, forceRefresh } = parsed.data;
  const paper = loadPaperById(paperId);
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const unit = paper.parts.reading?.units.find((u) => u.id === unitId);
  if (!unit) {
    return NextResponse.json(
      { error: "Reading unit not found" },
      { status: 404 }
    );
  }

  const llmConfig = getLlmConfig();
  const configured = Boolean(llmConfig);

  const demo = getBuiltinReadingAnalysis(paperId, unitId);
  if (demo && (!forceRefresh || !configured)) {
    return NextResponse.json({
      configured,
      cached: true,
      source: "builtin-demo",
      model: "builtin-demo",
      analysis: demo,
    });
  }

  const cacheKey = buildCacheKey(paperId, unitId);
  const db = await ensureDbReady();

  // Fast path: return the canonical cached analysis with zero LLM calls.
  if (!forceRefresh) {
    const rows = await db
      .select()
      .from(aiCache)
      .where(eq(aiCache.cacheKey, cacheKey))
      .limit(1);

    if (rows.length > 0) {
      const cachedAnalysis = tryParseCachedRow(rows[0].contentJson);
      if (cachedAnalysis) {
        return NextResponse.json({
          configured: true,
          cached: true,
          source: "ai_cache",
          model: rows[0].model,
          analysis: cachedAnalysis,
        });
      }
      // Corrupted/incompatible row: drop it and regenerate below.
      await db.delete(aiCache).where(eq(aiCache.cacheKey, cacheKey));
    }
  }

  // Unconfigured: friendly JSON before any prompt work / LLM traffic.
  if (!llmConfig) {
    return NextResponse.json({
      configured: false,
      cached: false,
      source: null,
      model: "",
      analysis: null,
      error:
        "尚未配置 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中填写 LLM_BASE_URL、LLM_API_KEY 与 LLM_MODEL 后重启服务；也可打开「2026 四级原创示例模拟卷」体验完整内置精析演示。",
    });
  }

  try {
    const passageText = unit.paragraphs
      .map((p) => {
        const header = p.label
          ? `Paragraph ${p.id} (${p.label})`
          : `Paragraph ${p.id}`;
        const sentences = p.sentences
          .map((s) => `  [${s.id}] ${s.en}`)
          .join("\n");
        return `${header}:\n${sentences}`;
      })
      .join("\n\n");

    const wordBankLines =
      unit.type === "banked_cloze"
        ? unit.wordBank.map((o) => `${o.key}. ${o.text}`).join("\n")
        : "";

    const translationsSystemPrompt = buildTranslationsSystemPrompt();
    const translationsUserPrompt = `请逐句翻译以下短文（保留原方括号里的 sentence.id 作为 key）：\n\n${passageText}`;
    const passageSystemPrompt = buildPassageSystemPrompt(unit);
    const passageUserPrompt = buildPassageUserPrompt(
      paper.title,
      unit,
      passageText,
      wordBankLines
    );

    const questionBatches = chunkQuestions(unit.questions, unit.type);
    const totalStartMs = Date.now();

    const timed = async <T>(
      name: string,
      fn: () => Promise<T>
    ): Promise<{ name: string; ms: number; value: T }> => {
      const t0 = Date.now();
      const value = await fn();
      return { name, ms: Date.now() - t0, value };
    };

    // Split into tiny parallel streams: translations + structure/anatomy + small question batches
    const [transRun, structRun, ...batchRuns] = await Promise.all([
      timed("trans", () =>
        callJsonWithRetry(
          translationsSystemPrompt,
          translationsUserPrompt,
          TranslationsOutputSchema,
          `${paperId}:${unit.id}:translations`
        )
      ),
      timed("struct", () =>
        callJsonWithRetry(
          passageSystemPrompt,
          passageUserPrompt,
          PassageStructureOutputSchema,
          `${paperId}:${unit.id}:structure`
        )
      ),
      ...questionBatches.map((batch, index) =>
        timed(`q${index + 1}`, () =>
          callJsonWithRetry(
            buildQuestionBatchSystemPrompt(unit, batch.length),
            buildQuestionBatchUserPrompt({
              paperTitle: paper.title,
              unit,
              passageText,
              wordBankLines,
              batch,
            }),
            QuestionBatchOutputSchema,
            `${paperId}:${unit.id}:questions-${index + 1}`
          )
        )
      ),
    ]);

    const timingSummary = [transRun, structRun, ...batchRuns]
      .map((r) => `${r.name}=${Math.round(r.ms / 100) / 10}s`)
      .join(", ");
    console.info(
      `[api/ai/reading-unit-analysis] ${paperId}:${unit.id} generated in ${Math.round((Date.now() - totalStartMs) / 100) / 10}s (${timingSummary})`
    );

    const passageResult: PassageAnalysisOutput | null =
      transRun.value || structRun.value
        ? {
            passageMap: structRun.value?.passageMap ?? [],
            questionZones: structRun.value?.questionZones ?? [],
            corePitfalls: structRun.value?.corePitfalls ?? [],
            sentenceAnatomy: structRun.value?.sentenceAnatomy ?? [],
            sentenceTranslations: transRun.value?.sentenceTranslations ?? {},
          }
        : null;
    const batchResults = batchRuns.map((r) => r.value);

    const successfulCalls =
      (passageResult ? 1 : 0) + batchResults.filter(Boolean).length;
    if (successfulCalls === 0) {
      return NextResponse.json(
        {
          configured: true,
          cached: false,
          source: null,
          model: llmConfig.model,
          analysis: null,
          error: "AI 精析生成失败（所有并行子请求均未返回有效 JSON），请稍后重试。",
        },
        { status: 502 }
      );
    }

    if (!passageResult) {
      console.warn(
        `[api/ai/reading-unit-analysis] passage sub-call failed for ${paperId}:${unit.id}, continuing with question batches only`
      );
    }

    const officialById = new Map(unit.questions.map((q) => [q.id, q]));
    const officialByNum = new Map(unit.questions.map((q) => [q.number, q]));
    const mergedQuestions: MergedQuestion[] = [];
    const seenQuestionIds = new Set<string>();

    for (const batchResult of batchResults) {
      if (!batchResult) continue;
      for (const item of batchResult.questions) {
        const official =
          officialById.get(item.questionId) ??
          officialByNum.get(item.questionNumber);
        if (!official || seenQuestionIds.has(official.id)) continue;
        seenQuestionIds.add(official.id);
        mergedQuestions.push({
          ...item,
          questionId: official.id,
          questionNumber: official.number,
          correctKey: official.answer,
          // Legacy consumer compatibility, filled for free from paper metadata.
          correctReasoning: official.explanation ?? "",
        });
      }
    }
    mergedQuestions.sort((a, b) => a.questionNumber - b.questionNumber);

    if (unit.questions.length > 0 && mergedQuestions.length === 0) {
      return NextResponse.json(
        {
          configured: true,
          cached: false,
          source: null,
          model: llmConfig.model,
          analysis: null,
          error: "AI 题目精析生成失败（题目子请求未返回有效 JSON），请稍后重试。",
        },
        { status: 502 }
      );
    }

    const merged = {
      paperId,
      unitId: unit.id,
      unitType: unit.type,
      ...(passageResult ?? EMPTY_PASSAGE_OUTPUT),
      questions: mergedQuestions,
    };

    const valid = ReadingUnitAnalysisSchema.safeParse(merged);
    if (!valid.success) {
      console.warn(
        "[api/ai/reading-unit-analysis] schema validation failed:",
        valid.error.flatten()
      );
      return NextResponse.json(
        {
          configured: true,
          cached: false,
          source: null,
          model: llmConfig.model,
          analysis: null,
          error: "AI 返回的精析 JSON 结构不符合约定，请点击重试。",
        },
        { status: 502 }
      );
    }

    const sanitized = sanitizeAnalysisForUnit(paperId, unit, valid.data);

    if (unit.questions.length > 0 && sanitized.questions.length === 0) {
      console.warn(
        "[api/ai/reading-unit-analysis] sanitized analysis matched 0 unit questions"
      );
      return NextResponse.json(
        {
          configured: true,
          cached: false,
          source: null,
          model: llmConfig.model,
          analysis: null,
          error: "AI 返回的题目精析与本篇题号不匹配，请点击重试。",
        },
        { status: 502 }
      );
    }

    if (sanitized.questions.length < unit.questions.length) {
      console.warn(
        `[api/ai/reading-unit-analysis] partial coverage (${sanitized.questions.length}/${unit.questions.length}) for ${paperId}:${unit.id}, backfilling missing questions`
      );
      const presentIds = new Set(sanitized.questions.map((q) => q.questionId));
      for (const uq of unit.questions) {
        if (presentIds.has(uq.id)) continue;
        sanitized.questions.push({
          questionId: uq.id,
          questionNumber: uq.number,
          questionType:
            unit.type === "banked_cloze"
              ? "选词填空·词性语境"
              : unit.type === "long_reading"
                ? "段落信息匹配"
                : "阅读理解",
          stemKeywords: [],
          paragraphRange: "",
          evidenceSentenceIds: uq.evidenceSentenceIds ?? [],
          trapTags: [],
          stemZh: "",
          locateMethod: "",
          cutFluff: [],
          wordBeads: [],
          sentenceSignalSummary: "",
          optionsAnalysis: [],
          paraphrasePairs: [],
          prePrediction: "",
          correctKey: uq.answer,
          synonymPairs: [],
          correctReasoning: uq.explanation ?? "",
          distractors: [],
        });
      }
      sanitized.questions.sort((a, b) => a.questionNumber - b.questionNumber);
    }

    // Write the single canonical `{ analysis }` envelope so future GET/POST
    // fast paths hit cleanly.
    await db
      .insert(aiCache)
      .values({
        cacheKey,
        kind: "reading_analysis",
        model: llmConfig.model,
        contentJson: JSON.stringify({ analysis: sanitized }),
        createdAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: aiCache.cacheKey,
        set: {
          model: llmConfig.model,
          contentJson: JSON.stringify({ analysis: sanitized }),
          createdAt: new Date().toISOString(),
        },
      });

    return NextResponse.json({
      configured: true,
      cached: false,
      source: "ai_cache",
      model: llmConfig.model,
      analysis: sanitized,
    });
  } catch (err) {
    console.warn("[api/ai/reading-unit-analysis] generation error:", err);
    return NextResponse.json(
      {
        configured: true,
        cached: false,
        source: null,
        model: llmConfig.model,
        analysis: null,
        error: "AI 精析生成失败，请稍后重试。",
      },
      { status: 502 }
    );
  }
}
