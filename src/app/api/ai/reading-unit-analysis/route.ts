import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getCachedOrChatCompletion, getLlmConfig } from "@/lib/ai/client";
import {
  ReadingUnitAnalysisSchema,
  type ReadingUnitAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import { getBuiltinReadingAnalysis } from "@/lib/ai/reading-analysis-demo";
import { ensureDbReady } from "@/lib/db";
import { aiCache } from "@/lib/db/schema";
import { loadPaperById } from "@/lib/papers/loader";
import type { ReadingUnit } from "@/lib/schema/paper";

export const dynamic = "force-dynamic";

const CACHE_VERSION = "v1";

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

/**
 * Accept both a bare analysis object and the canonical cached envelope
 * `{ analysis: ... }` (or a legacy `{ text: "..." }` wrapper).
 */
function extractAnalysisPayload(raw: string): unknown {
  const parsed = extractJsonObject(raw);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const outer = parsed as { analysis?: unknown; text?: unknown };
    if (outer.analysis !== undefined) return outer.analysis;
    if (typeof outer.text === "string") return extractJsonObject(outer.text);
  }
  return parsed;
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

function buildUnitTypeGuidance(unit: ReadingUnit): string {
  if (unit.type === "banked_cloze") {
    return [
      "本篇为「选词填空（banked_cloze）」：",
      "- 必须为每一题输出 clozeGap，包含 requiredPos（词性）、syntaxRole（语法角色）、contextPolarity（语境正负极性）与 samePosCandidates（同词性候选词及排除/入选理由，正确项 verdict 以「✔ 正确」开头）。",
      "- samePosCandidates 必须从词库中挑选同词性词，覆盖至少 2 个干扰候选，并说明可数性、单复数、固定搭配等硬约束。",
      "- questions 的 distractors 一律输出空数组 []；synonymPairs 用于记录「语境线索 → 答案词」的对应关系。",
      "- sentenceAnatomy 必须覆盖每一个含空的句子，modifiers 中可包含含 {{n}} 占位符的原文片段。",
    ].join("\n");
  }
  if (unit.type === "long_reading") {
    return [
      "本篇为「长篇阅读/段落信息匹配（long_reading）」：",
      "- questions 的 questionType 统一为「段落信息匹配」，paragraphRange 填写匹配到的段落字母（如「C 段」），evidenceSentenceIds 必须取自该段落的 sentence.id。",
      "- 每题至少给出 2 组 synonymPairs，体现题干与原文的跨句同义改写；distractors 一律输出空数组 []。",
      "- passageMap 必须覆盖全部段落（paragraphId 严格使用原文段落 id），mainIdea 用中文概括该段在全文中的功能。",
      "- corePitfalls 重点写「原词锁段」「跨句改写漏看」「数字/主体归属」等长篇匹配通病。",
    ].join("\n");
  }
  return [
    "本篇为「仔细阅读（careful_reading）」：",
    "- 每题必须给出 correctReasoning，并为其余 3 个错误选项逐一输出 distractors，包含 key、isOriginalWordTrap、trapLabel（原词诱饵/时间/主体错位/因果倒置/极性反转/指代错位/无中生有）与 reason。",
    "- isOriginalWordTrap 为 true 仅当该干扰项直接复现了原文原词却偷换主体、时间、程度或因果。",
    "- evidenceSentenceIds 必须是最精确的 1-2 个证据句 sentence.id，不得编造。",
    "- sentenceAnatomy 必须覆盖每个题干对应的证据句，特别标注 however / yet / while / whereas / not ... but 等转折与否定词，以及 it / this / that / such 等指代。",
  ].join("\n");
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

  const configured = Boolean(getLlmConfig());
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

  const paragraphLines = unit.paragraphs
    .map((p) => {
      const sentences = p.sentences
        .map((s) => `  [${s.id}] ${s.en}`)
        .join("\n");
      return `Paragraph ${p.id}:\n${sentences}`;
    })
    .join("\n\n");

  const wordBankLines =
    unit.type === "banked_cloze"
      ? unit.wordBank.map((o) => `${o.key}. ${o.text}`).join("\n")
      : "";

  const questionLines = unit.questions
    .map((q) => {
      const opts = (q.options ?? [])
        .map((o) => `  ${o.key}. ${o.text}`)
        .join("\n");
      return [
        `Question ${q.number} (id="${q.id}")${q.prompt ? `: ${q.prompt}` : ""}`,
        opts,
        `Official Answer: ${q.answer}`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  const systemPrompt = `你是资深大学英语四级（CET-4）阅读教研专家。请针对整篇阅读材料和全部题目，严格按以下 JSON Schema 一次性输出深度结构化中文精析（只返回合法 JSON 对象，不要额外解释）：

{
  "paperId": "${paperId}",
  "unitId": "${unit.id}",
  "unitType": "${unit.type}",
  "passageMap": [
    { "paragraphId": "<原文段落 id>", "paragraphLabel": "第 1 段 / A", "mainIdea": "段落主旨（中文 20-60 字）", "toneShift": "引出现象/转折批判/实验佐证/对策展望", "polarity": "positive|negative|contrast|neutral" }
  ],
  "questionZones": [
    { "questionRange": "第 46–50 题", "paragraphHint": "第 2–4 段", "focus": "该题组的定位与预判要点" }
  ],
  "corePitfalls": ["本篇最容易踩的坑 1", "坑 2", "坑 3"],
  "sentenceTranslations": {
    "<sentence.id>": "对应原文句准确中文翻译（必须覆盖全部句子）"
  },
  "sentenceAnatomy": [
    {
      "sentenceId": "<sentence.id>",
      "subject": "原文中逐字连续的核心主语",
      "predicate": "原文中逐字连续的核心谓语",
      "object": "原文中逐字连续的核心宾语/表语",
      "modifiers": ["原文中逐字连续的修饰成分"],
      "turnWords": ["原文中逐字连续的转折/否定/让步词"],
      "polarity": "positive|negative|contrast|neutral",
      "polarityNote": "极性判断与语气说明",
      "referents": [
        { "pronoun": "it/this/that drop 等原文逐字片段", "refersTo": "指代对象说明", "targetSentenceId": "被指代句的 sentence.id（可选）" }
      ],
      "backboneZh": "主干一句话中文"
    }
  ],
  "questions": [
    {
      "questionId": "<原题 id>",
      "questionNumber": 46,
      "questionType": "细节事实题/原因细节题/段落对比题/态度推断题/段落信息匹配/选词填空·词性语境",
      "stemKeywords": ["题干中的定位词"],
      "paragraphRange": "第 2 段 / B 段",
      "evidenceSentenceIds": ["最精确的 1-2 个证据句 sentence.id，必须严格取自原文方括号 ID"],
      "trapTags": ["从 backbone_predicate / empty_subject_ref / polarity_negation / original_word_trap / logic_mismatch / long_matching_paraphrase / banked_cloze_pos 中选 1-3 个"],
      "prePrediction": "看选项前仅凭题干做出的预判",
      "correctKey": "<标准答案字母>",
      "synonymPairs": [{ "passagePhrase": "原文表达", "optionPhrase": "选项同义替换表达" }],
      "correctReasoning": "正确项完整推理",
      "distractors": [
        { "key": "干扰项字母", "isOriginalWordTrap": true, "trapLabel": "原词诱饵/时间/主体错位/因果倒置/极性反转/指代错位/无中生有", "reason": "错因分析" }
      ],
      "clozeGap": {
        "requiredPos": "形容词 (adj.)",
        "syntaxRole": "系动词 feels 后作表语",
        "contextPolarity": "positive|negative|contrast|neutral",
        "samePosCandidates": [{ "key": "C", "word": "constant", "pos": "adj.", "verdict": "排除理由或 ✔ 正确理由" }]
      }
    }
  ]
}

【硬性约束】
1. sentenceAnatomy 中 subject / predicate / object / modifiers / turnWords / referents.pronoun 必须是所给英文原句的逐字连续子串（区分大小写，不得改写、翻译或补词）。
2. sentenceTranslations 的 key 与 evidenceSentenceIds、sentenceAnatomy.sentenceId 必须严格使用原文方括号中的 sentence.id；passageMap.paragraphId 必须使用原文段落 id。
3. correctKey 必须与题目官方答案一致；每题的 questionId 与 questionNumber 必须与所给题目对应。
4. 不得编造原文没有的句子 id、段落 id 或选项字母。

${buildUnitTypeGuidance(unit)}`;

  const userPrompt = [
    `试卷：${paper.title}`,
    `篇目：${unit.sectionLabel} - ${unit.title}（unitId=${unit.id}, type=${unit.type}）`,
    `阅读原文（每句前 [id] 为唯一句号）：\n${paragraphLines}`,
    wordBankLines ? `选词填空词库：\n${wordBankLines}` : "",
    `本篇全部题目：\n${questionLines}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const aiResult = await getCachedOrChatCompletion({
    cacheKey,
    kind: "reading_analysis",
    systemPrompt,
    userPrompt,
    forceRefresh,
    responseFormatJson: true,
  });

  if (!aiResult.configured) {
    return NextResponse.json({
      configured: false,
      cached: false,
      source: null,
      model: "",
      analysis: null,
      error:
        aiResult.error ||
        "尚未配置 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中填写 LLM_BASE_URL、LLM_API_KEY 与 LLM_MODEL 后重启服务；也可打开「2026 四级原创示例模拟卷」体验完整内置精析演示。",
    });
  }

  if (!aiResult.content) {
    return NextResponse.json(
      {
        configured: true,
        cached: false,
        source: null,
        model: aiResult.model,
        analysis: null,
        error: aiResult.error || "AI 精析生成失败，请稍后重试。",
      },
      { status: 502 }
    );
  }

  try {
    const rawJson = extractAnalysisPayload(aiResult.content);
    const valid = ReadingUnitAnalysisSchema.safeParse(rawJson);
    if (!valid.success) {
      console.warn(
        "[api/ai/reading-unit-analysis] schema validation failed:",
        valid.error.flatten()
      );
      const db = await ensureDbReady();
      await db.delete(aiCache).where(eq(aiCache.cacheKey, cacheKey));
      return NextResponse.json(
        {
          configured: true,
          cached: false,
          source: null,
          model: aiResult.model,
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
      const db = await ensureDbReady();
      await db.delete(aiCache).where(eq(aiCache.cacheKey, cacheKey));
      return NextResponse.json(
        {
          configured: true,
          cached: false,
          source: null,
          model: aiResult.model,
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
          prePrediction: "",
          correctKey: uq.answer,
          synonymPairs: [],
          correctReasoning: uq.explanation ?? "",
          distractors: [],
        });
      }
      sanitized.questions.sort((a, b) => a.questionNumber - b.questionNumber);
    }

    // Overwrite cache entry with sanitized canonical JSON so future GET hits cleanly
    const db = await ensureDbReady();
    await db
      .insert(aiCache)
      .values({
        cacheKey,
        kind: "reading_analysis",
        model: aiResult.model,
        contentJson: JSON.stringify({ analysis: sanitized }),
        createdAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: aiCache.cacheKey,
        set: {
          model: aiResult.model,
          contentJson: JSON.stringify({ analysis: sanitized }),
          createdAt: new Date().toISOString(),
        },
      });

    return NextResponse.json({
      configured: true,
      cached: aiResult.cached,
      source: "ai_cache",
      model: aiResult.model,
      analysis: sanitized,
    });
  } catch (err) {
    console.warn("[api/ai/reading-unit-analysis] JSON parse error:", err);
    const db = await ensureDbReady();
    await db.delete(aiCache).where(eq(aiCache.cacheKey, cacheKey));
    return NextResponse.json(
      {
        configured: true,
        cached: false,
        source: null,
        model: aiResult.model,
        analysis: null,
        error: "AI 返回内容未能解析为有效 JSON，请稍后重试。",
      },
      { status: 502 }
    );
  }
}
