"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";

interface AiExplainBoxProps {
  paperId: string;
  unitId: string;
  questionId: string;
  userAnswer?: string;
  staticExplanation?: string;
}

export function AiExplainBox({
  paperId,
  unitId,
  questionId,
  userAnswer,
  staticExplanation,
}: AiExplainBoxProps) {
  const [loading, setLoading] = useState(false);
  const [aiContent, setAiContent] = useState<string | null>(null);
  const [aiMeta, setAiMeta] = useState<{ cached: boolean; model: string } | null>(
    null
  );
  const [notice, setNotice] = useState<string | null>(null);

  // Auto-load previously cached AI explanation from SQLite (zero LLM cost)
  useEffect(() => {
    let cancelled = false;
    fetch(
      `/api/ai/explain?paperId=${encodeURIComponent(paperId)}&questionId=${encodeURIComponent(questionId)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { cached?: boolean; content?: string | null; model?: string } | null) => {
        if (!cancelled && json?.cached && json.content) {
          setAiContent(json.content);
          setAiMeta({ cached: true, model: json.model || "cached" });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [paperId, questionId]);

  const requestAiExplain = async (forceRefresh = false) => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId,
          unitId,
          questionId,
          userAnswer,
          forceRefresh,
        }),
      });
      const json = (await res.json()) as {
        configured: boolean;
        cached: boolean;
        model: string;
        content: string | null;
        error?: string;
      };

      if (json.content) {
        setAiContent(json.content);
        setAiMeta({ cached: json.cached, model: json.model });
      } else {
        setNotice(json.error ?? "暂时无法生成 AI 精讲");
      }
    } catch {
      setNotice("网络或服务端异常，请稍后再试。");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3 text-xs">
      {staticExplanation && (
        <div>
          <span className="font-semibold text-[var(--ink)]">解析：</span>
          <span className="leading-relaxed text-[var(--ink-muted)]">
            {staticExplanation}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          disabled={loading}
          onClick={() => requestAiExplain(false)}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Sparkles className="h-3 w-3" />
          )}
          <span>{aiContent ? "已加载 AI 精讲" : "AI 精讲（带本地缓存）"}</span>
        </button>

        {aiContent && (
          <button
            type="button"
            disabled={loading}
            onClick={() => requestAiExplain(true)}
            className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            title="强制重新请求 LLM"
          >
            <RefreshCw className="h-3 w-3" />
            <span>
              {aiMeta?.cached ? `缓存 · ${aiMeta.model}` : aiMeta?.model}
            </span>
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-md bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900">
          {notice}
        </div>
      )}

      {aiContent && (
        <div className="whitespace-pre-wrap rounded-md border border-[var(--accent)]/20 bg-white p-2.5 text-xs leading-relaxed text-[var(--ink)]">
          {aiContent}
        </div>
      )}
    </div>
  );
}
