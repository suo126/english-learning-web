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

function buildUnitTypeGuidance(unit: ReadingUnit): string {
  if (unit.type === "banked_cloze") {
    return [
      "本篇为「选词填空（banked_cloze）」：",
      "- 每题必须输出 clozeGap：requiredPos（词性）、syntaxRole（语法角色）、contextPolarity（语境正负极性）与 samePosCandidates（同词性候选词及排除/入选理由，正确项 verdict 以「✔ 正确」开头，用教练口吻一句话说死）。",
      "- samePosCandidates 必须从词库中挑同词性词，至少覆盖 2 个干扰候选，讲清可数性、单复数、固定搭配等硬约束。",
      "- questions 的 distractors 与 optionsAnalysis 一律输出空数组 []；synonymPairs 用于记录「语境线索 → 答案词」的对应关系。",
      "- wordBeads 把含空句的主干串成 4-8 颗珠子，答案词标 vocab_blank 脱敏，证明不认识生词也能靠语法和语境做对；sentenceSignalSummary 用 🟢/🔴/🟡/➡️ 给出整句信号。",
      "- sentenceAnatomy 必须覆盖每一个含空的句子，modifiers 中可包含含 {{n}} 占位符的原文片段。",
    ].join("\n");
  }
  if (unit.type === "long_reading") {
    return [
      "本篇为「长篇阅读/段落信息匹配（long_reading）」：",
      "- questionType 统一为「段落信息匹配」，paragraphRange 填写匹配到的段落字母（如「C 段」），evidenceSentenceIds 必须取自该段落的 sentence.id。",
      "- 每题至少给出 2 组 paraphrasePairs / synonymPairs，写清题干与原文的跨句同义改写；distractors 与 optionsAnalysis 一律输出空数组 []。",
      "- locateMethod 要写出「先用哪个独特词锁段、再用哪两条信息核对」的完整夹逼路径，明确提醒「原词锁段」陷阱。",
      "- wordBeads 把匹配句主干串成 4-8 颗珠子：转折/否定/对照标 red_light，同义改写落点标 green_light，其余标 normal。",
      "- passageMap 必须覆盖全部段落（paragraphId 严格使用原文段落 id），mainIdea 用口语化中文概括该段在全文中的功能。",
      "- corePitfalls 重点写「原词锁段」「跨句改写漏看」「数字/主体归属」等长篇匹配通病。",
    ].join("\n");
  }
  return [
    "本篇为「仔细阅读（careful_reading）」：",
    "- 每题必须为 A/B/C/D 四项全部输出 optionsAnalysis（label / optionZh / polarity / trapTags / isCorrect / whyPickedPsych / oneLineKill），错误项三件套一个都不能少。",
    "- 错误项 whyPickedPsych 必须用第二人称，直白点破学生手滑心理（例如「我猜你看到正解里有个生词心里发慌，转头挑了全是熟词的这题，但它带了绝对词，1 秒就该杀掉」）；oneLineKill 必须一句话给出避坑秒杀结论。",
    "- 同时保留 correctReasoning 与 distractors（key / isOriginalWordTrap / trapLabel / reason），与 optionsAnalysis 口径一致。",
    "- evidenceSentenceIds 必须是最精确的 1-2 个证据句 sentence.id，不得编造。",
    "- sentenceAnatomy 必须覆盖每个题干对应的证据句，特别标注 however / yet / while / whereas / not ... but 等转折与否定词，以及 it / this / that / such 等指代。",
    "- wordBeads 必须把证据句主干拆成 4-8 颗意群珠，生词脱敏 + 红绿灯信号齐全；cutFluff.text 必须是定位句的逐字英文片段。",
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

  const systemPrompt = `你是一对一四级阅读教练，此刻就坐在学生旁边，拿着这篇真题逐题复盘。说话必须短、直、说人话：像教练敲着桌子讲重点，严禁「本题考查考生对文章细节的理解」这类官话套话。请针对整篇阅读材料和全部题目，严格按以下 JSON Schema 一次性输出（只返回合法 JSON 对象，不要任何额外解释）：

{
  "paperId": "${paperId}",
  "unitId": "${unit.id}",
  "unitType": "${unit.type}",
  "passageMap": [
    { "paragraphId": "<原文段落 id>", "paragraphLabel": "第 1 段 / A", "mainIdea": "这段到底在干嘛（中文 20-60 字，口语化）", "toneShift": "引出现象/转折批判/实验佐证/对策展望", "polarity": "positive|negative|contrast|neutral" }
  ],
  "questionZones": [
    { "questionRange": "第 46–50 题", "paragraphHint": "第 2–4 段", "focus": "这组题怎么定位、怎么预判，一句话说透" }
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
      "stemZh": "题干准确中文翻译",
      "locateMethod": "一句话讲清怎么靠题干定位词 + 题号夹逼找到定位句；若涉及空壳主语回溯或后句转折，明确写出来",
      "cutFluff": [
        { "text": "定位句中逐字连续的英文修饰废话", "reason": "定语从句废话，直接划掉" }
      ],
      "wordBeads": [
        { "text": "定位句核心主干的意群（英文原文，4-8 颗）", "zh": "该意群中文", "type": "normal|vocab_blank|green_light|red_light|yellow_light" }
      ],
      "sentenceSignalSummary": "🔴 负向否定：…… / 🟢 正向肯定：…… / 🟡 谨慎推测：…… / ➡️ 逻辑箭头：A → B",
      "optionsAnalysis": [
        {
          "label": "A",
          "optionZh": "选项准确中文翻译",
          "polarity": "positive|negative|neutral",
          "trapTags": ["原词诱饵", "过度绝对化", "极性冲突", "时间/主体错位", "因果倒置", "无中生有", "绝对词秒杀"],
          "isCorrect": false,
          "whyPickedPsych": "第二人称直白点破手滑心理（错误项必填）",
          "oneLineKill": "一句话避坑秒杀结论（错误项必填）"
        }
      ],
      "paraphrasePairs": [
        { "original": "原文表达", "optionText": "选项/答案的改写表达", "meaningZh": "中文含义" }
      ],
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
        "samePosCandidates": [{ "key": "C", "word": "constant", "pos": "adj.", "verdict": "排除理由或 ✔ 正确理由（教练口吻，一句话说死）" }]
      }
    }
  ]
}

【教练硬性约束】
1. sentenceAnatomy 中 subject / predicate / object / modifiers / turnWords / referents.pronoun 必须是所给英文原句的逐字连续子串（区分大小写，不得改写、翻译或补词）。
2. sentenceTranslations 的 key 与 evidenceSentenceIds、sentenceAnatomy.sentenceId 必须严格使用原文方括号中的 sentence.id；passageMap.paragraphId 必须使用原文段落 id。
3. correctKey 必须与题目官方答案一致；每题的 questionId 与 questionNumber 必须与所给题目对应。
4. 不得编造原文没有的句子 id、段落 id 或选项字母。
5. 每道题都必须输出 stemZh、locateMethod、cutFluff、wordBeads（4-8 颗）、sentenceSignalSummary、paraphrasePairs（至少 1 组）；cutFluff.text 必须是定位句的逐字英文片段。
6. wordBeads 按原文语序把定位句主干拆成 4-8 颗意群珠：四级较难生词标 vocab_blank（前端会脱敏成 _ (原词)）；肯定/促进/因果顺向词标 green_light；否定/转折/反向/缺失词（without / fail to / barely / but / however / far from / rarely / contrary to 等）标 red_light；猜测/保留/弱化语气（feels as if / seem / may / might / roughly 等）标 yellow_light；其余标 normal。
7. 仔细阅读每道题必须为 A/B/C/D 四项全部输出 optionsAnalysis：label 大写；isCorrect 与官方答案严格一致（有且仅有一个 true）；错误项必须写第二人称 whyPickedPsych（点破「你为什么会手滑选它」）和 oneLineKill（一句话秒杀）；正确项 trapTags 可为空数组。
8. stemZh 与 optionZh 必须准确翻译，不许糊弄；paraphrasePairs 写清「原文表达 ↔ 选项改写 ↔ 中文含义」的锁分链条。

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
