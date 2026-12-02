import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { aiCache } from "@/lib/db/schema";

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export function getLlmConfig(): LlmConfig | null {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = (
    process.env.LLM_BASE_URL?.trim() || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model = process.env.LLM_MODEL?.trim() || "gpt-4o-mini";
  return { baseUrl, apiKey, model };
}

export interface AiGenerateResult {
  configured: boolean;
  cached: boolean;
  model: string;
  content: string | null;
  error?: string;
}

export interface RawChatResult {
  configured: boolean;
  model: string;
  content: string | null;
  error?: string;
}

export async function chatCompletionRaw(params: {
  systemPrompt: string;
  userPrompt: string;
  responseFormatJson?: boolean;
  temperature?: number;
  maxTokens?: number;
}): Promise<RawChatResult> {
  const config = getLlmConfig();
  if (!config) {
    return {
      configured: false,
      model: "",
      content: null,
      error:
        "尚未配置 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中填写 LLM_BASE_URL、LLM_API_KEY 与 LLM_MODEL 后重启服务即可启用 AI 精讲。",
    };
  }

  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: params.temperature ?? 0.25,
      ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
      ...(params.responseFormatJson
        ? { response_format: { type: "json_object" } }
        : {}),
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    return {
      configured: true,
      model: config.model,
      content: null,
      error: `LLM 请求失败 (${res.status}): ${body.slice(0, 200)}`,
    };
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim() ?? "";

  if (!content) {
    return {
      configured: true,
      model: config.model,
      content: null,
      error: "LLM 返回为空内容。",
    };
  }

  return {
    configured: true,
    model: config.model,
    content,
  };
}

export async function getCachedOrChatCompletion(params: {
  cacheKey: string;
  kind:
    | "explain"
    | "grade_writing"
    | "grade_translation"
    | "word_context"
    | "listening_analysis"
    | "reading_analysis";
  systemPrompt: string;
  userPrompt: string;
  forceRefresh?: boolean;
  responseFormatJson?: boolean;
}): Promise<AiGenerateResult> {
  const db = await ensureDbReady();

  if (!params.forceRefresh) {
    const rows = await db
      .select()
      .from(aiCache)
      .where(eq(aiCache.cacheKey, params.cacheKey))
      .limit(1);

    if (rows.length > 0) {
      let text = rows[0].contentJson;
      try {
        const parsed = JSON.parse(rows[0].contentJson) as { text?: string };
        if (typeof parsed.text === "string") text = parsed.text;
      } catch {
        // raw text fallback
      }
      return {
        configured: true,
        cached: true,
        model: rows[0].model,
        content: text,
      };
    }
  }

  const config = getLlmConfig();
  if (!config) {
    return {
      configured: false,
      cached: false,
      model: "",
      content: null,
      error:
        "尚未配置 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中填写 LLM_BASE_URL、LLM_API_KEY 与 LLM_MODEL 后重启服务即可启用 AI 精讲。",
    };
  }

  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.25,
      ...(params.responseFormatJson
        ? { response_format: { type: "json_object" } }
        : {}),
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    return {
      configured: true,
      cached: false,
      model: config.model,
      content: null,
      error: `LLM 请求失败 (${res.status}): ${body.slice(0, 200)}`,
    };
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim() ?? "";

  if (!content) {
    return {
      configured: true,
      cached: false,
      model: config.model,
      content: null,
      error: "LLM 返回为空内容。",
    };
  }

  await db
    .insert(aiCache)
    .values({
      cacheKey: params.cacheKey,
      kind: params.kind,
      model: config.model,
      contentJson: JSON.stringify({ text: content }),
      createdAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: aiCache.cacheKey,
      set: {
        model: config.model,
        contentJson: JSON.stringify({ text: content }),
        createdAt: new Date().toISOString(),
      },
    });

  return {
    configured: true,
    cached: false,
    model: config.model,
    content,
  };
}
