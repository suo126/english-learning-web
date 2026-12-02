import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getCachedOrChatCompletion } from "@/lib/ai/client";
import { ensureDbReady } from "@/lib/db";
import { aiCache } from "@/lib/db/schema";
import { loadPaperById } from "@/lib/papers/loader";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim();
  const questionId = url.searchParams.get("questionId")?.trim();
  if (!paperId || !questionId) {
    return NextResponse.json({ cached: false, content: null, model: "" });
  }

  const db = await ensureDbReady();
  const rows = await db
    .select()
    .from(aiCache)
    .where(eq(aiCache.cacheKey, `explain:${paperId}:${questionId}`))
    .limit(1);

  if (rows.length === 0) {
    return NextResponse.json({ cached: false, content: null, model: "" });
  }

  let text = rows[0].contentJson;
  try {
    const parsed = JSON.parse(rows[0].contentJson) as { text?: string };
    if (typeof parsed.text === "string") text = parsed.text;
  } catch {
    // keep raw fallback
  }

  return NextResponse.json({
    cached: true,
    content: text,
    model: rows[0].model,
  });
}

const ExplainRequestSchema = z.object({
  paperId: z.string().min(1),
  unitId: z.string().min(1),
  questionId: z.string().min(1),
  userAnswer: z.string().optional(),
  forceRefresh: z.boolean().optional(),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = ExplainRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { paperId, unitId, questionId, userAnswer, forceRefresh } = parsed.data;
  const paper = loadPaperById(paperId);
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  // Locate unit & question across listening / reading
  const listeningUnit = paper.parts.listening?.units.find((u) => u.id === unitId);
  const readingUnit = paper.parts.reading?.units.find((u) => u.id === unitId);
  const unit = listeningUnit ?? readingUnit;
  if (!unit) {
    return NextResponse.json({ error: "Unit not found" }, { status: 404 });
  }

  const question = unit.questions.find((q) => q.id === questionId);
  if (!question) {
    return NextResponse.json({ error: "Question not found" }, { status: 404 });
  }

  const paragraphs = listeningUnit ? listeningUnit.transcript : readingUnit!.paragraphs;
  const passageText = paragraphs
    .map((p) =>
      `${p.label ? `[${p.label}] ` : ""}${p.sentences.map((s) => `(${s.id}) ${s.en}`).join(" ")}`
    )
    .join("\n\n");

  const optionsText = question.options
    ? question.options.map((o) => `${o.key}. ${o.text}`).join("\n")
    : readingUnit?.type === "banked_cloze"
      ? readingUnit.wordBank.map((w) => `${w.key}. ${w.text}`).join(" | ")
      : "(段落匹配题，选项为文章段落标签)";

  const result = await getCachedOrChatCompletion({
    cacheKey: `explain:${paperId}:${questionId}`,
    kind: "explain",
    forceRefresh,
    systemPrompt:
      "你是资深大学英语四级（CET-4）辅导老师。即使试卷仅包含 Core 英文原文（无预置中文翻译和定位句），也请用简洁清晰的中文输出：1) 原文出题定位句（引述关键英文片段并附准确中文翻译）；2) 正确答案依据与干扰项（尤其是学生误选项）排除原因；3) 核心高频词或句法考点。控制在 280 字以内。",
    userPrompt: [
      `题型：${unit.sectionLabel} - ${unit.title}`,
      `题号：第 ${question.number} 题`,
      question.prompt ? `题干：${question.prompt}` : "",
      `选项：\n${optionsText}`,
      `标准答案：${question.answer}`,
      userAnswer ? `学生选择：${userAnswer}` : "",
      `原文：\n${passageText}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  });

  return NextResponse.json(result);
}
