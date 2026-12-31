import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { applySessionCookies, peekIdentity, resolveIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { subjectiveGrades } from "@/lib/db/schema";
import { apiErrorResponse, verifySameOrigin } from "@/lib/http/origin";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";
import { createRateLimiter, extractClientIp } from "@/lib/http/rate-limit";
import { loadPaperById } from "@/lib/papers/loader";
import type { TranslationSection, WritingSection } from "@/lib/schema/paper";
import {
  analyzeTranslationOffline,
  analyzeWritingOffline,
  computeTextMetrics,
  getCet4BandLabel,
  projectScore106,
  type SubjectiveGradeReport,
} from "@/lib/scoring/subjective";
import { computeSubjectiveTextHash } from "@/lib/scoring/subjective-hash";

export const dynamic = "force-dynamic";

const serverAiLimiter = createRateLimiter({
  maxRequests: 10,
  windowMs: 60 * 60 * 1000, // 10 server-funded AI gradings per hour per IP/user
});

const byokAiLimiter = createRateLimiter({
  maxRequests: 40,
  windowMs: 60 * 60 * 1000,
});

const SAFE_PAPER_ID_RE = /^[a-z0-9-]+$/;

const ByokSchema = z.object({
  baseUrl: z.string().trim().min(8).max(300),
  apiKey: z.string().trim().min(4).max(300),
  model: z.string().trim().min(1).max(120),
});

const GradeRequestSchema = z.object({
  paperId: z.string().regex(SAFE_PAPER_ID_RE),
  kind: z.enum(["writing", "translation"]),
  text: z.string().trim().min(10).max(8000),
  preferAi: z.boolean().optional().default(true),
  forceRefresh: z.boolean().optional().default(false),
  byok: ByokSchema.optional(),
});

const LlmGradeOutputSchema = z.object({
  score15: z.number().min(0).max(15),
  summary: z.string().min(1),
  dimensions: z
    .array(
      z.object({
        label: z.string().min(1),
        score: z.number().min(0).max(5),
        maxScore: z.number().min(1).max(5).default(5),
        comment: z.string().default(""),
      })
    )
    .min(1)
    .max(4),
  strengths: z.array(z.string()).default([]),
  improvements: z.array(z.string()).default([]),
  sentenceFeedback: z
    .array(
      z.object({
        original: z.string().min(1),
        revised: z.string().min(1),
        issueType: z.string().default("表达优化"),
        reason: z.string().min(1),
      })
    )
    .max(8)
    .default([]),
  polishedVersion: z.string().optional(),
});

/**
 * Validates BYOK LLM base URLs to prevent SSRF against private/metadata ranges.
 */
function isSafeLlmBaseUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  // Allow HTTPS public hosts; only allow plain HTTP for explicit local dev
  if (parsed.protocol === "http:" && host !== "localhost" && host !== "127.0.0.1") {
    return false;
  }
  if (
    host === "169.254.169.254" ||
    host === "metadata.google.internal" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    return false;
  }
  return true;
}

function getServerLlmConfig(): {
  baseUrl: string;
  apiKey: string;
  model: string;
} | null {
  const baseUrl = process.env.LLM_BASE_URL?.trim() ?? "";
  const apiKey = process.env.LLM_API_KEY?.trim() ?? "";
  const model = process.env.LLM_MODEL?.trim() || "gpt-4o-mini";
  if (!baseUrl || !apiKey) return null;
  return { baseUrl: baseUrl.replace(/\/+$/, ""), apiKey, model };
}

async function callLlmSubjectiveGrader(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  kind: "writing" | "translation";
  section: WritingSection | TranslationSection;
  text: string;
}): Promise<SubjectiveGradeReport> {
  const { baseUrl, apiKey, model, kind, section, text } = params;
  const metrics = computeTextMetrics(text);

  const taskContext =
    kind === "writing"
      ? {
          task: "CET-4 Writing (15-point rubric)",
          directions: (section as WritingSection).directions,
          wordRange: `${(section as WritingSection).minWords}-${(section as WritingSection).maxWords} words`,
          outlinePoints: (section as WritingSection).outlinePoints ?? [],
          studentText: text,
        }
      : {
          task: "CET-4 Chinese-to-English Paragraph Translation (15-point rubric)",
          sourceZh: (section as TranslationSection).sourceZh,
          referenceEn: (section as TranslationSection).referenceEn ?? "",
          studentText: text,
        };

  const dimensionLabels =
    kind === "writing"
      ? ["切题与结构", "语法与准确度", "词汇与衔接"]
      : ["信息完整度", "选词准确度", "句法与地道度"];

  const systemPrompt = [
    "You are a senior CET-4 exam grader and English writing/translation coach for Chinese university students.",
    "Grade strictly according to the official CET-4 15-point band standard (14=优秀, 11=良好, 8=及格, 5=偏弱, 2=极差; off-topic or severely short essays must be penalized honestly).",
    "Return ONLY valid JSON with these exact keys:",
    "{",
    '  "score15": number (0 to 15, integer or 0.5 step),',
    '  "summary": "2-sentence concise Chinese diagnosis",',
    `  "dimensions": [ { "label": "${dimensionLabels[0]}", "score": 0-5, "maxScore": 5, "comment": "concise Chinese" }, { "label": "${dimensionLabels[1]}", ... }, { "label": "${dimensionLabels[2]}", ... } ],`,
    '  "strengths": ["2-3 concise Chinese bullet points"],',
    '  "improvements": ["2-4 actionable Chinese bullet points"],',
    '  "sentenceFeedback": [ { "original": "exact flawed sentence or clause from student text", "revised": "corrected & natural English", "issueType": "语法错误|中式英语|拼写规范|用词升级|漏译错译", "reason": "concise Chinese explanation" } ],',
    '  "polishedVersion": "complete Band-14 high-scoring rewritten English version preserving the student ideas (or accurate idiomatic translation)"',
    "}",
    "Limit sentenceFeedback to the 3-6 highest-impact errors/upgrades. Always respond in valid JSON only.",
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 22_000);
  try {
    const endpoint = baseUrl.endsWith("/chat/completions")
      ? baseUrl
      : `${baseUrl.replace(/\/+$/, "")}/chat/completions`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.25,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify(taskContext) },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`LLM HTTP ${res.status}: ${errBody.slice(0, 180)}`);
    }

    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    let rawContent = payload.choices?.[0]?.message?.content?.trim() ?? "";
    if (rawContent.startsWith("```")) {
      rawContent = rawContent
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
    }
    if (!rawContent) {
      throw new Error("Empty LLM response");
    }

    const parsed = LlmGradeOutputSchema.parse(JSON.parse(rawContent));
    const score15 = Math.round(Math.max(0, Math.min(15, parsed.score15)) * 2) / 2;

    return {
      source: "ai",
      model,
      cached: false,
      score15,
      score106: projectScore106(score15),
      bandLabel: getCet4BandLabel(score15),
      summary: parsed.summary,
      dimensions: parsed.dimensions.slice(0, 3).map((d) => ({
        label: d.label,
        score: Math.round(Math.max(0, Math.min(d.maxScore, d.score)) * 10) / 10,
        maxScore: d.maxScore,
        comment: d.comment,
      })),
      strengths: parsed.strengths.slice(0, 5),
      improvements: parsed.improvements.slice(0, 6),
      sentenceFeedback: parsed.sentenceFeedback.slice(0, 6),
      polishedVersion: parsed.polishedVersion?.trim() || undefined,
      metrics,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function persistGrade(
  userId: string,
  paperId: string,
  kind: "writing" | "translation",
  textHash: string,
  report: SubjectiveGradeReport
): Promise<void> {
  try {
    const db = await ensureDbReady();
    const now = new Date().toISOString();
    await db
      .insert(subjectiveGrades)
      .values({
        userId,
        paperId,
        kind,
        textHash,
        source: report.source,
        model: report.model ?? "",
        score15: report.score15,
        score106: report.score106,
        reportJson: JSON.stringify(report),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          subjectiveGrades.userId,
          subjectiveGrades.paperId,
          subjectiveGrades.kind,
          subjectiveGrades.textHash,
        ],
        set: {
          source: report.source,
          model: report.model ?? "",
          score15: report.score15,
          score106: report.score106,
          reportJson: JSON.stringify(report),
          updatedAt: now,
        },
      });
  } catch (err) {
    console.error("[subjective-grade] Failed to persist grade:", err);
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paperId")?.trim() ?? "";
  const kind = url.searchParams.get("kind")?.trim() ?? "";

  const serverAiConfigured = Boolean(getServerLlmConfig());

  if (
    !SAFE_PAPER_ID_RE.test(paperId) ||
    (kind !== "writing" && kind !== "translation")
  ) {
    return NextResponse.json(
      { serverAiConfigured, latest: null },
      { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
    );
  }

  const identity = await peekIdentity(req);
  if (!identity) {
    return NextResponse.json(
      { serverAiConfigured, latest: null },
      { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
    );
  }

  const db = await ensureDbReady();
  const rows = await db
    .select()
    .from(subjectiveGrades)
    .where(
      and(
        eq(subjectiveGrades.userId, identity.userId),
        eq(subjectiveGrades.paperId, paperId),
        eq(subjectiveGrades.kind, kind)
      )
    )
    .orderBy(desc(subjectiveGrades.updatedAt))
    .limit(1);

  let latestReport: SubjectiveGradeReport | null = null;
  if (rows[0]?.reportJson) {
    try {
      latestReport = JSON.parse(rows[0].reportJson) as SubjectiveGradeReport;
    } catch {
      latestReport = null;
    }
  }

  return NextResponse.json(
    {
      serverAiConfigured,
      latest: latestReport
        ? {
            ...latestReport,
            cached: true,
            textHash: rows[0].textHash,
            updatedAt: rows[0].updatedAt,
          }
        : null,
    },
    { status: 200, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } }
  );
}

export async function POST(req: Request) {
  const originError = verifySameOrigin(req);
  if (originError) return originError;

  const identity = await resolveIdentity(req);
  const body = await req.json().catch(() => null);
  const parsed = GradeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return applySessionCookies(
      apiErrorResponse(400, "INVALID_INPUT", "提交的批改参数不完整或文本长度超限"),
      identity
    );
  }

  const { paperId, kind, text, preferAi, forceRefresh, byok } = parsed.data;
  const paper = await loadPaperById(paperId);
  const section =
    kind === "writing" ? paper?.parts.writing : paper?.parts.translation;
  if (!paper || !section) {
    return applySessionCookies(
      apiErrorResponse(404, "NOT_FOUND", "未找到对应的写作或翻译题目"),
      identity
    );
  }

  const serverConfig = getServerLlmConfig();
  const serverAiConfigured = Boolean(serverConfig);
  const textHash = computeSubjectiveTextHash(paperId, kind, text);

  // 1) Check exact-text cache first (saves cost & responds instantly)
  if (!forceRefresh) {
    try {
      const db = await ensureDbReady();
      const cachedRows = await db
        .select()
        .from(subjectiveGrades)
        .where(
          and(
            eq(subjectiveGrades.userId, identity.userId),
            eq(subjectiveGrades.paperId, paperId),
            eq(subjectiveGrades.kind, kind),
            eq(subjectiveGrades.textHash, textHash)
          )
        )
        .limit(1);

      if (cachedRows[0]?.reportJson) {
        const cachedReport = JSON.parse(
          cachedRows[0].reportJson
        ) as SubjectiveGradeReport;
        if (!preferAi || cachedReport.source === "ai") {
          return applySessionCookies(
            NextResponse.json(
              {
                report: { ...cachedReport, cached: true },
                serverAiConfigured,
              },
              { headers: { "Cache-Control": "no-store" } }
            ),
            identity
          );
        }
      }
    } catch {
      // Cache lookup failure should not block grading
    }
  }

  const runOffline = (llmNote?: string): SubjectiveGradeReport => {
    const base =
      kind === "writing"
        ? analyzeWritingOffline(section as WritingSection, text)
        : analyzeTranslationOffline(section as TranslationSection, text);
    return llmNote ? { ...base, llmNote } : base;
  };

  // 2) Offline-only mode requested
  if (!preferAi) {
    const offlineReport = runOffline();
    await persistGrade(identity.userId, paperId, kind, textHash, offlineReport);
    return applySessionCookies(
      NextResponse.json({ report: offlineReport, serverAiConfigured }),
      identity
    );
  }

  // 3) Resolve LLM target (BYOK overrides server config)
  let llmTarget: { baseUrl: string; apiKey: string; model: string; isByok: boolean } | null =
    null;
  if (byok) {
    if (!isSafeLlmBaseUrl(byok.baseUrl)) {
      return applySessionCookies(
        apiErrorResponse(
          400,
          "INVALID_INPUT",
          "自定义 API Base URL 不合法（仅支持公开 HTTPS 接口或本机 localhost）"
        ),
        identity
      );
    }
    llmTarget = { ...byok, isByok: true };
  } else if (serverConfig) {
    llmTarget = { ...serverConfig, isByok: false };
  }

  if (!llmTarget) {
    const offlineReport = runOffline(
      "站点暂未配置服务端 LLM 密钥，已自动切换为本地四级规则估分。你也可以点击右上角「AI 接口设置」填入自己的 OpenAI 兼容 API Key（仅存本机浏览器）体验逐句精批与高分润色。"
    );
    await persistGrade(identity.userId, paperId, kind, textHash, offlineReport);
    return applySessionCookies(
      NextResponse.json({ report: offlineReport, serverAiConfigured }),
      identity
    );
  }

  // 4) Rate limit AI requests
  const rateKey = `${extractClientIp(req)}::${identity.userId}`;
  const limitResult = llmTarget.isByok
    ? byokAiLimiter(rateKey)
    : serverAiLimiter(rateKey);
  if (!limitResult.allowed) {
    const offlineReport = runOffline(
      `AI 精批请求过于频繁，请 ${Math.ceil(limitResult.retryAfterSec / 60)} 分钟后再试（已先为你给出本地四级规则估分）。`
    );
    return applySessionCookies(
      NextResponse.json({ report: offlineReport, serverAiConfigured }),
      identity
    );
  }

  // 5) Call LLM with graceful fallback to offline heuristics on any upstream error
  try {
    const aiReport = await callLlmSubjectiveGrader({
      baseUrl: llmTarget.baseUrl,
      apiKey: llmTarget.apiKey,
      model: llmTarget.model,
      kind,
      section,
      text,
    });
    await persistGrade(identity.userId, paperId, kind, textHash, aiReport);
    return applySessionCookies(
      NextResponse.json(
        { report: aiReport, serverAiConfigured },
        { headers: { "Cache-Control": "no-store" } }
      ),
      identity
    );
  } catch (err) {
    const reason =
      err instanceof Error && err.name === "AbortError"
        ? "AI 批改响应超时"
        : err instanceof Error
          ? err.message
          : "上游模型调用异常";
    console.warn("[subjective-grade] AI grading failed, falling back:", reason);
    const fallbackReport = runOffline(
      `AI 精批暂不可用（${reason.slice(0, 80)}），已自动降级为本地四级规则估分。`
    );
    await persistGrade(identity.userId, paperId, kind, textHash, fallbackReport);
    return applySessionCookies(
      NextResponse.json({ report: fallbackReport, serverAiConfigured }),
      identity
    );
  }
}
