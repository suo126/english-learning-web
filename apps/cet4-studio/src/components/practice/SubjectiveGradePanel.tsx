"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type { SubjectiveGradeReport } from "@/lib/scoring/subjective";
import { TokenizedText } from "./TokenizedText";

interface SubjectiveGradePanelProps {
  paperId: string;
  kind: "writing" | "translation";
  text: string;
  disabled?: boolean;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
}

export function SubjectiveGradePanel({
  paperId,
  kind,
  text,
  disabled = false,
  onWordClick,
}: SubjectiveGradePanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<SubjectiveGradeReport | null>(null);
  const [gradedSnapshot, setGradedSnapshot] = useState<string>("");

  const trimmed = text.trim();
  const tooShort = trimmed.length < 15;
  const draftChangedSinceGrade =
    report !== null && trimmed !== gradedSnapshot;

  const handleGrade = async (forceRefresh = false) => {
    if (tooShort || disabled) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId,
          kind,
          text: trimmed,
          forceRefresh,
        }),
      });
      const data = (await res.json()) as {
        report?: SubjectiveGradeReport;
        error?: string;
      };
      if (!res.ok || !data.report) {
        setError(data.error ?? "批改请求失败，请稍后重试。");
        return;
      }
      setReport(data.report);
      setGradedSnapshot(trimmed);
    } catch {
      setError("网络请求失败，请检查本地服务状态。");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-xs font-bold text-[var(--ink)]">
            {kind === "writing" ? "四级作文 15 分制智能批改" : "四级翻译 15 分制智能批改"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {report && report.source === "ai" && (
            <button
              type="button"
              disabled={loading || disabled || tooShort}
              onClick={() => handleGrade(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
              title="忽略缓存重新生成 AI 批改"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重评</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading || disabled || tooShort}
            onClick={() => handleGrade(false)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Award className="h-3.5 w-3.5" />
            )}
            <span>
              {loading
                ? "正在批改..."
                : draftChangedSinceGrade
                  ? "草稿已改 · 重新估分"
                  : report
                    ? "再次批改"
                    : "立即估分与诊断"}
            </span>
          </button>
        </div>
      </div>

      {disabled && (
        <p className="text-[11px] text-[var(--ink-muted)]">
          考试模式下已隐藏实时批改，请交卷或切换至「复盘态 / 做题态」后查看估分与建议。
        </p>
      )}

      {!disabled && tooShort && !report && (
        <p className="text-[11px] text-[var(--ink-muted)]">
          在左侧输入英文{kind === "writing" ? "作文" : "译文"}草稿后，点击上方按钮即可获得四级 15 分档估分、3 维度诊断与提分建议。
        </p>
      )}

      {error && (
        <div className="rounded-lg bg-[var(--wrong-soft)] px-3 py-2 text-xs text-[var(--wrong)]">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-3.5 border-t border-[var(--paper-border)] pt-3.5">
          {/* Score Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-[var(--correct-soft)]/70 px-3.5 py-3">
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-extrabold text-[var(--correct)]">
                {report.score15}
                <span className="text-xs font-semibold text-[var(--ink-muted)]">
                  {" "}
                  / 15 分
                </span>
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[var(--correct)]">
                {report.bandLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-medium text-emerald-900">
                折合 710 分制约 <strong>{report.score106}</strong> / 106.5
              </span>
              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                {report.source === "ai"
                  ? `AI 精批${report.cached ? " · 命中缓存" : ""}`
                  : "本地四级规则诊断"}
              </span>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[var(--ink)]">
            {report.summary}
          </p>

          {/* 3-Dimension Bars */}
          <div className="grid gap-2 sm:grid-cols-3">
            {report.dimensions.map((d) => {
              const pct = Math.min(100, Math.round((d.score / d.maxScore) * 100));
              return (
                <div
                  key={d.label}
                  className="rounded-xl border border-[var(--paper-border)] bg-white p-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--ink)]">
                      {d.label}
                    </span>
                    <span className="font-mono font-bold text-[var(--accent)]">
                      {d.score}/{d.maxScore}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {d.comment && (
                    <div className="mt-1.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                      {d.comment}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Metrics Strip */}
          <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--ink-muted)]">
            <span className="rounded-md bg-white px-2 py-1 ring-1 ring-[var(--paper-border)]">
              词数 <strong className="text-[var(--ink)]">{report.metrics.wordCount}</strong>
            </span>
            <span className="rounded-md bg-white px-2 py-1 ring-1 ring-[var(--paper-border)]">
              句数 <strong className="text-[var(--ink)]">{report.metrics.sentenceCount}</strong>
            </span>
            <span className="rounded-md bg-white px-2 py-1 ring-1 ring-[var(--paper-border)]">
              均句长 <strong className="text-[var(--ink)]">{report.metrics.avgSentenceLength}</strong> 词
            </span>
            <span className="rounded-md bg-white px-2 py-1 ring-1 ring-[var(--paper-border)]">
              词汇丰富度 <strong className="text-[var(--ink)]">{report.metrics.lexicalDiversity}%</strong>
            </span>
            {report.metrics.connectorCount > 0 && (
              <span className="rounded-md bg-white px-2 py-1 ring-1 ring-[var(--paper-border)]">
                衔接词 <strong className="text-[var(--ink)]">{report.metrics.connectorCount}</strong> 处
              </span>
            )}
          </div>

          {/* Strengths & Improvements */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            {report.strengths.length > 0 && (
              <div className="rounded-xl border border-emerald-200/80 bg-white p-3">
                <div className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-[var(--correct)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>得分亮点</span>
                </div>
                <ul className="space-y-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {report.strengths.map((s, idx) => (
                    <li key={idx}>• {s}</li>
                  ))}
                </ul>
              </div>
            )}

            {report.improvements.length > 0 && (
              <div className="rounded-xl border border-amber-200/80 bg-white p-3">
                <div className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>提分建议</span>
                </div>
                <ul className="space-y-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {report.improvements.map((s, idx) => (
                    <li key={idx}>• {s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* AI Polished Version (with word lookup!) */}
          {report.polishedVersion && (
            <div className="rounded-xl border border-[var(--accent)]/25 bg-white p-3.5">
              <div className="mb-1.5 text-xs font-semibold text-[var(--accent)]">
                高分润色参考（支持点词查词）
              </div>
              <p className="font-reading whitespace-pre-wrap text-sm leading-relaxed text-[var(--ink)]">
                <TokenizedText
                  text={report.polishedVersion}
                  allowWordLookup={true}
                  onWordClick={onWordClick}
                />
              </p>
            </div>
          )}

          {report.llmNote && (
            <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              提示：{report.llmNote}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
