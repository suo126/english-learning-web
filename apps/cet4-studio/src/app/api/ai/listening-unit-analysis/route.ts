import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getCachedOrChatCompletion, getLlmConfig } from "@/lib/ai/client";
import {
  getBuiltinListeningAnalysis,
  ListeningUnitAnalysisSchema,
  type ListeningUnitAnalysis,
} from "@/lib/ai/listening-analysis-schema";
import { ensureDbReady } from "@/lib/db";
import { aiCache } from "@/lib/db/schema";
import { loadPaperById } from "@/lib/papers/loader";
import type { ListeningUnit } from "@/lib/schema/paper";

export const dynamic = "force-dynamic";

const CACHE_VERSION = "v1";

function buildCacheKey(paperId: string, unitId: string): string {
  return `listening-analysis:${CACHE_VERSION}:${paperId}:${unitId}`;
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
  unit: ListeningUnit,
  raw: ListeningUnitAnalysis
): ListeningUnitAnalysis {
  const validSentenceIds = new Set(
    unit.transcript.flatMap((p) => p.sentences.map((s) => s.id))
  );
  const qById = new Map(unit.questions.map((q) => [q.id, q]));
  const qByNum = new Map(unit.questions.map((q) => [q.number, q]));

  const cleanTranslations: Record<string, string> = {};
  for (const [sid, zh] of Object.entries(raw.sentenceTranslations ?? {})) {
    if (validSentenceIds.has(sid) && typeof zh === "string" && zh.trim()) {
      cleanTranslations[sid] = zh.trim();
    }
  }

  const cleanQuestions = raw.questions
    .map((item) => {
      const targetQ =
        qById.get(item.questionId) ?? qByNum.get(item.questionNumber);
      if (!targetQ) return null;
      const ansIds = item.location.answerSentenceIds.filter((id) =>
        validSentenceIds.has(id)
      );
      const ctxIds = item.location.contextSentenceIds.filter((id) =>
        validSentenceIds.has(id)
      );
      return {
        ...item,
        questionId: targetQ.id,
        questionNumber: targetQ.number,
        location: {
          ...item.location,
          answerSentenceIds:
            ansIds.length > 0 ? ansIds : targetQ.evidenceSentenceIds ?? [],
          contextSentenceIds:
            ctxIds.length > 0
              ? ctxIds
              : ansIds.length > 0
                ? ansIds
                : targetQ.evidenceSentenceIds ?? [],
        },
        optionAnalysis: {
          ...item.optionAnalysis,
          correctKey: targetQ.answer,
        },
      };
    })
    .filter((q): q is NonNullable<typeof q> => q !== null);

  return {
    paperId,
    unitId: unit.id,
    unitStrategy: raw.unitStrategy,
    sentenceTranslations: cleanTranslations,
    questions: cleanQuestions,
  };
}

function tryParseCachedRow(contentJson: string): ListeningUnitAnalysis | null {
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
    const valid = ListeningUnitAnalysisSchema.safeParse(payload);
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
  }

  // Fallback to built-in rich static demo for sample-cet4
  const demo = getBuiltinListeningAnalysis(paperId, unitId);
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

  const unit = paper.parts.listening?.units.find((u) => u.id === unitId);
  if (!unit) {
    return NextResponse.json(
      { error: "Listening unit not found" },
      { status: 404 }
    );
  }

  const configured = Boolean(getLlmConfig());
  const demo = getBuiltinListeningAnalysis(paperId, unitId);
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

  const transcriptLines = unit.transcript
    .flatMap((p) => p.sentences)
    .map(
      (s) =>
        `[${s.id}]${s.speaker ? ` (${s.speaker})` : ""} ${s.en}`
    )
    .join("\n");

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

  const systemPrompt = `你是资深大学英语四级（CET-4）听力教研专家。请针对整篇听力材料和全部题目，严格按以下 JSON Schema 一次性输出深度结构化中文精析（只返回合法 JSON 对象，不要额外解释）：
{
  "paperId": "${paperId}",
  "unitId": "${unit.id}",
  "unitStrategy": {
    "structureSummary": "整篇篇章脉络（60-120字）",
    "questionRhythm": "各题出题节奏与间隔分布",
    "prereadStrategy": "听前15秒快速预读策略"
  },
  "sentenceTranslations": {
    "<sentence.id>": "对应原文句准确中文翻译（覆盖全部句子）"
  },
  "questions": [
    {
      "questionId": "<原题id>",
      "questionNumber": 1,
      "questionType": "题型名称，如 原因/目的题、事实细节题、未来计划题、数字周期题、态度推断题、新闻主旨题",
      "methodTags": ["从 cause_effect / action_plan / detail_fact / number_time / news_main_idea / attitude_inference 中选1-2个"],
      "testedAbilities": ["考查能力1", "考查能力2"],
      "preread": {
        "keywords": [{ "word": "选项核心英文词", "reason": "圈词理由" }],
        "prediction": "仅凭选项反推的问题方向与考点预判"
      },
      "typeJudgment": {
        "typeLabel": "题型判定",
        "rule": "判型通法",
        "basisAndLoopback": "判型依据与听前预读闭环回看"
      },
      "location": {
        "answerSentenceIds": ["最精确的1-2个答案句 sentence.id，必须严格取自原文方括号ID"],
        "contextSentenceIds": ["包含答案句及前后上下文的2-3个连续 sentence.id"],
        "locatingRule": "答案句与定位通法",
        "signalWords": ["触发词或语气转折词"],
        "signalExplanation": "信号词如何引出答案"
      },
      "optionAnalysis": {
        "correctKey": "<标准答案字母>",
        "synonymPairs": [{ "audioPhrase": "原文表达", "optionPhrase": "选项同义替换表达" }],
        "reasoning": "正确项完整推理过程",
        "distractors": [
          { "key": "干扰项字母", "source": "干扰来源（原词复现/跨句嫁接/偷换主体/正反颠倒/无中生有）", "reason": "错因分析", "rule": "排除通法" }
        ]
      },
      "promptTip": "题干中文译文或一句话要点提示",
      "optionTips": { "A": "A项中文释义与关键词提示", "B": "...", "C": "...", "D": "..." }
    }
  ]
}`;

  const userPrompt = [
    `试卷：${paper.title}`,
    `篇目：${unit.sectionLabel} - ${unit.title}`,
    `听力原文（每句前 [id] 为唯一句号）：\n${transcriptLines}`,
    `本篇全部题目：\n${questionLines}`,
  ].join("\n\n");

  const aiResult = await getCachedOrChatCompletion({
    cacheKey,
    kind: "listening_analysis",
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
    const rawJson = extractJsonObject(aiResult.content);
    const valid = ListeningUnitAnalysisSchema.safeParse(rawJson);
    if (!valid.success) {
      console.warn(
        "[api/ai/listening-unit-analysis] schema validation failed:",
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

    // Overwrite cache entry with sanitized canonical JSON so future GET hits cleanly
    const db = await ensureDbReady();
    await db
      .insert(aiCache)
      .values({
        cacheKey,
        kind: "listening_analysis",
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
    console.warn("[api/ai/listening-unit-analysis] JSON parse error:", err);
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
