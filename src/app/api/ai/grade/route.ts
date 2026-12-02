import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCachedOrChatCompletion } from "@/lib/ai/client";
import { loadPaperById } from "@/lib/papers/loader";
import {
  analyzeTranslationOffline,
  analyzeWritingOffline,
  getCet4BandLabel,
  projectScore106,
  type SubjectiveDimensionScore,
  type SubjectiveGradeReport,
} from "@/lib/scoring/subjective";

export const dynamic = "force-dynamic";

const GradeRequestSchema = z.object({
  paperId: z.string().min(1),
  kind: z.enum(["writing", "translation"]),
  text: z.string().trim().min(10, "作答内容过短，请至少输入 10 个字符后再批改").max(8000),
  forceRefresh: z.boolean().optional(),
});

const AiGradeJsonSchema = z.object({
  score15: z.number().min(0).max(15),
  bandLabel: z.string().optional(),
  summary: z.string().min(1),
  dimensions: z
    .array(
      z.object({
        label: z.string().min(1),
        score: z.number().min(0).max(5),
        maxScore: z.number().default(5),
        comment: z.string().default(""),
      })
    )
    .min(1)
    .max(5),
  strengths: z.array(z.string()).default([]),
  improvements: z.array(z.string()).default([]),
  polishedVersion: z.string().optional(),
});

const GRADE_PROMPT_VERSION = "v1";

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fencedMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("Unable to parse AI JSON");
  }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = GradeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  const { paperId, kind, text, forceRefresh } = parsed.data;
  const paper = loadPaperById(paperId);
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  if (kind === "writing" && !paper.parts.writing) {
    return NextResponse.json({ error: "Writing section not found" }, { status: 404 });
  }
  if (kind === "translation" && !paper.parts.translation) {
    return NextResponse.json(
      { error: "Translation section not found" },
      { status: 404 }
    );
  }

  const offlineReport =
    kind === "writing"
      ? analyzeWritingOffline(paper.parts.writing!, text)
      : analyzeTranslationOffline(paper.parts.translation!, text);

  // Short-circuit pure-Chinese / gibberish / non-English input before calling LLM
  if (offlineReport.metrics.wordCount < 5) {
    return NextResponse.json({ report: offlineReport });
  }

  const normalizedHash = crypto
    .createHash("sha256")
    .update(text.replace(/\s+/g, " ").trim())
    .digest("hex")
    .slice(0, 16);

  const cacheKey = `grade:${GRADE_PROMPT_VERSION}:${kind}:${paperId}:${normalizedHash}`;

  const systemPrompt =
    kind === "writing"
      ? `你是大学英语四级（CET-4）阅卷组专家。请严格按四级作文 15 分档评分标准（2/5/8/11/14分档）批改学生作文，并且只输出合法 JSON（不要 Markdown 代码块外的多余文字）：
{
  "score15": 0-15整数或一位小数,
  "bandLabel": "如 11分档（良好）",
  "summary": "60字内总评",
  "dimensions": [
    { "label": "切题与内容", "score": 0-5, "maxScore": 5, "comment": "简评" },
    { "label": "词汇与衔接", "score": 0-5, "maxScore": 5, "comment": "简评" },
    { "label": "语法与句式", "score": 0-5, "maxScore": 5, "comment": "简评" }
  ],
  "strengths": ["亮点1", "亮点2"],
  "improvements": ["指出具体语法/表达错误并给改法1", "建议2", "建议3"],
  "polishedVersion": "在保留学生原意基础上的四级高分润色英文版"
}`
      : `你是大学英语四级（CET-4）翻译阅卷组专家。请严格按四级汉译英 15 分档评分标准（2/5/8/11/14分档）批改学生译文，并且只输出合法 JSON（不要 Markdown 代码块外的多余文字）：
{
  "score15": 0-15整数或一位小数,
  "bandLabel": "如 11分档（良好）",
  "summary": "60字内总评",
  "dimensions": [
    { "label": "忠实与完整", "score": 0-5, "maxScore": 5, "comment": "简评" },
    { "label": "词汇与搭配", "score": 0-5, "maxScore": 5, "comment": "简评" },
    { "label": "句法与地道度", "score": 0-5, "maxScore": 5, "comment": "简评" }
  ],
  "strengths": ["亮点1", "亮点2"],
  "improvements": ["指出错译/漏译/中式英语并给修改句1", "建议2", "建议3"],
  "polishedVersion": "四级高分地道英文润色版"
}`;

  const userPrompt =
    kind === "writing"
      ? [
          `题目要求（建议 ${paper.parts.writing!.minWords}-${paper.parts.writing!.maxWords} 词）：\n${paper.parts.writing!.directions}`,
          `学生作文（${offlineReport.metrics.wordCount} 词）：\n${text}`,
        ].join("\n\n")
      : [
          `中文原段：\n${paper.parts.translation!.sourceZh}`,
          paper.parts.translation!.referenceEn
            ? `参考译文：\n${paper.parts.translation!.referenceEn}`
            : "",
          `学生英文译文：\n${text}`,
        ]
          .filter(Boolean)
          .join("\n\n");

  const aiResult = await getCachedOrChatCompletion({
    cacheKey,
    kind: kind === "writing" ? "grade_writing" : "grade_translation",
    systemPrompt,
    userPrompt,
    forceRefresh,
  });

  if (aiResult.content) {
    try {
      const rawObj = extractJsonObject(aiResult.content);
      const valid = AiGradeJsonSchema.safeParse(rawObj);
      if (valid.success) {
        const s15 = Math.round(valid.data.score15 * 10) / 10;
        const dimensions: SubjectiveDimensionScore[] = valid.data.dimensions.map(
          (d) => {
            const maxScore = d.maxScore > 0 ? d.maxScore : 5;
            const bounded = Math.max(0, Math.min(maxScore, d.score));
            return {
              label: d.label,
              score: Math.round(bounded * 10) / 10,
              maxScore,
              comment: d.comment,
            };
          }
        );
        const report: SubjectiveGradeReport = {
          source: "ai",
          model: aiResult.model,
          cached: aiResult.cached,
          score15: s15,
          score106: projectScore106(s15),
          bandLabel: valid.data.bandLabel || getCet4BandLabel(s15),
          summary: valid.data.summary,
          dimensions,
          strengths: valid.data.strengths,
          improvements: valid.data.improvements,
          polishedVersion: valid.data.polishedVersion,
          metrics: offlineReport.metrics,
        };
        return NextResponse.json({ report });
      }
      console.warn(
        "[api/ai/grade] AI JSON schema validation failed:",
        valid.error.flatten()
      );
    } catch (err) {
      console.warn("[api/ai/grade] Failed to parse AI grade JSON:", err);
    }
  }

  // Graceful offline fallback with actionable rule-based diagnostics
  const report: SubjectiveGradeReport = {
    ...offlineReport,
    llmNote: aiResult.configured
      ? aiResult.error || "AI 返回格式异常，已自动回退为本地四级规则诊断。"
      : "当前为本地四级规则诊断模式；在 apps/cet4-studio/.env.local 配置 LLM_API_KEY 后可升级为 AI 逐句语法纠错与高分范文润色。",
  };

  return NextResponse.json({ report });
}
