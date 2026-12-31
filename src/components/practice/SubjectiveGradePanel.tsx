"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import type { TranslationSection, WritingSection } from "@/lib/schema/paper";
import {
  analyzeTranslationOffline,
  analyzeWritingOffline,
  type SubjectiveGradeReport,
} from "@/lib/scoring/subjective";
import { TokenizedText } from "./TokenizedText";

interface ByokConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

const BYOK_STORAGE_KEY = "cet4-byok-llm:v1";

function readByokConfig(): ByokConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    if (
      typeof parsed.baseUrl === "string" &&
      parsed.baseUrl.trim() &&
      typeof parsed.apiKey === "string" &&
      parsed.apiKey.trim() &&
      typeof parsed.model === "string" &&
      parsed.model.trim()
    ) {
      return {
        baseUrl: parsed.baseUrl.trim(),
        apiKey: parsed.apiKey.trim(),
        model: parsed.model.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeByokConfig(cfg: ByokConfig | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!cfg) {
      window.localStorage.removeItem(BYOK_STORAGE_KEY);
    } else {
      window.localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore storage errors
  }
}

interface SubjectiveGradePanelProps {
  paperId: string;
  section: WritingSection | TranslationSection;
  kind: "writing" | "translation";
  text: string;
  disabled?: boolean;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onGraded?: (kind: "writing" | "translation", report: SubjectiveGradeReport) => void;
}

export function SubjectiveGradePanel({
  paperId,
  section,
  kind,
  text,
  disabled = false,
  onWordClick,
  onGraded,
}: SubjectiveGradePanelProps) {
  const [report, setReport] = useState<SubjectiveGradeReport | null>(null);
  const [gradedSnapshot, setGradedSnapshot] = useState<string>("");
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [serverAiConfigured, setServerAiConfigured] = useState<boolean | null>(
    null
  );

  // BYOK local settings drawer
  const [byok, setByok] = useState<ByokConfig | null>(null);
  const [byokOpen, setByokOpen] = useState(false);
  const [draftBaseUrl, setDraftBaseUrl] = useState("https://api.openai.com/v1");
  const [draftModel, setDraftModel] = useState("gpt-4o-mini");
  const [draftApiKey, setDraftApiKey] = useState("");

  useEffect(() => {
    const saved = readByokConfig();
    if (saved) {
      setByok(saved);
      setDraftBaseUrl(saved.baseUrl);
      setDraftModel(saved.model);
      setDraftApiKey(saved.apiKey);
    }
  }, []);

  // Load server AI availability & latest saved grade for this paper+kind
  useEffect(() => {
    let alive = true;
    fetch(
      `/api/grade/subjective?paperId=${encodeURIComponent(paperId)}&kind=${encodeURIComponent(kind)}`,
      { cache: "no-store" }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            serverAiConfigured?: boolean;
            latest?: SubjectiveGradeReport | null;
          } | null
        ) => {
          if (!alive || !data) return;
          setServerAiConfigured(Boolean(data.serverAiConfigured));
          if (data.latest && !report) {
            setReport(data.latest);
            onGraded?.(kind, data.latest);
          }
        }
      )
      .catch(() => {
        // ignore network errors
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId, kind]);

  const trimmed = text.trim();
  const tooShort = trimmed.length < 15;
  const draftChangedSinceGrade =
    report !== null && gradedSnapshot.length > 0 && trimmed !== gradedSnapshot;
  const hasAiReady = Boolean(byok) || Boolean(serverAiConfigured);

  const handleOfflineGrade = () => {
    if (tooShort || disabled || grading) return;
    setGradeError(null);
    const nextReport =
      kind === "writing"
        ? analyzeWritingOffline(section as WritingSection, trimmed)
        : analyzeTranslationOffline(section as TranslationSection, trimmed);
    setReport(nextReport);
    setGradedSnapshot(trimmed);
    onGraded?.(kind, nextReport);
  };

  const handleAiGrade = async (forceRefresh = false) => {
    if (tooShort || disabled || grading) return;
    setGrading(true);
    setGradeError(null);
    try {
      const res = await fetch("/api/grade/subjective", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId,
          kind,
          text: trimmed,
          preferAi: true,
          forceRefresh,
          ...(byok ? { byok } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        report?: SubjectiveGradeReport;
        serverAiConfigured?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.report) {
        throw new Error(json?.error?.message || `批改请求失败 (HTTP ${res.status})`);
      }

      if (typeof json.serverAiConfigured === "boolean") {
        setServerAiConfigured(json.serverAiConfigured);
      }
      setReport(json.report);
      setGradedSnapshot(trimmed);
      onGraded?.(kind, json.report);
    } catch (err) {
      // Fall back to instant browser offline report so the student always gets feedback
      const fallback =
        kind === "writing"
          ? analyzeWritingOffline(section as WritingSection, trimmed)
          : analyzeTranslationOffline(section as TranslationSection, trimmed);
      setReport(fallback);
      setGradedSnapshot(trimmed);
      onGraded?.(kind, fallback);
      const rawMsg = err instanceof Error ? err.message : "";
      setGradeError(
        /[\u4e00-\u9fff]/.test(rawMsg)
          ? `${rawMsg}，已先为你展示本地规则估分。`
          : "网络异常，已先为你展示本地规则估分。"
      );
    } finally {
      setGrading(false);
    }
  };

  const handleSaveByok = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBase = draftBaseUrl.trim().replace(/\/+$/, "");
    const cleanKey = draftApiKey.trim();
    const cleanModel = draftModel.trim();
    if (!cleanBase || !cleanKey || !cleanModel) return;
    const nextCfg: ByokConfig = {
      baseUrl: cleanBase,
      apiKey: cleanKey,
      model: cleanModel,
    };
    writeByokConfig(nextCfg);
    setByok(nextCfg);
    setByokOpen(false);
  };

  const handleClearByok = () => {
    writeByokConfig(null);
    setByok(null);
    setDraftApiKey("");
    setByokOpen(false);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-xs font-bold text-[var(--ink)]">
            {kind === "writing"
              ? "四级作文 15 分制 AI 精批"
              : "四级翻译 15 分制 AI 精批"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setByokOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
              byok
                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
            title="配置自己的 OpenAI 兼容 API Key（仅存本机浏览器）"
          >
            <KeyRound className="h-3 w-3" />
            <span>{byok ? "已配自用 Key" : "AI 接口设置"}</span>
          </button>

          <button
            type="button"
            disabled={disabled || tooShort || grading}
            onClick={handleOfflineGrade}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--accent)]/50 hover:text-[var(--ink)] disabled:opacity-50"
            title="不耗额度，浏览器本地即时规则估分"
          >
            <Cpu className="h-3 w-3" />
            <span>离线秒估</span>
          </button>

          <button
            type="button"
            disabled={disabled || tooShort || grading}
            onClick={() => handleAiGrade(false)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
          >
            {grading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>AI 精批中…</span>
              </>
            ) : (
              <>
                <Wand2 className="h-3.5 w-3.5" />
                <span>
                  {draftChangedSinceGrade
                    ? "草稿已改 · 重新精批"
                    : hasAiReady
                      ? "AI 逐句精批"
                      : "立即估分与诊断"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible BYOK Settings Drawer */}
      {byokOpen && (
        <form
          onSubmit={handleSaveByok}
          className="space-y-2.5 rounded-xl border border-[var(--accent)]/30 bg-white p-3.5 text-xs shadow-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-[var(--ink)]">
              自定义 OpenAI 兼容 AI 接口（BYOK）
            </span>
            <button
              type="button"
              onClick={() => setByokOpen(false)}
              className="rounded p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)]"
              aria-label="关闭设置"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
            支持 OpenAI、DeepSeek、硅基流动、OpenRouter 等兼容 `/chat/completions` 的接口。密钥仅保存在当前浏览器 `localStorage`，服务端不会落库。
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--ink)]">
                Base URL
              </span>
              <input
                type="url"
                required
                value={draftBaseUrl}
                onChange={(e) => setDraftBaseUrl(e.target.value)}
                placeholder="https://api.deepseek.com/v1"
                className="w-full rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--ink)]">
                Model 名称
              </span>
              <input
                type="text"
                required
                value={draftModel}
                onChange={(e) => setDraftModel(e.target.value)}
                placeholder="deepseek-chat / gpt-4o-mini"
                className="w-full rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--ink)]">
              API Key
            </span>
            <input
              type="password"
              required
              value={draftApiKey}
              onChange={(e) => setDraftApiKey(e.target.value)}
              placeholder="sk-..."
              className="w-full rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none"
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {byok ? (
              <button
                type="button"
                onClick={handleClearByok}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-[var(--wrong)] hover:bg-rose-50"
              >
                <Trash2 className="h-3 w-3" />
                <span>清除自用 Key</span>
              </button>
            ) : (
              <span className="text-[11px] text-[var(--ink-muted)]">
                {serverAiConfigured
                  ? "站点已配置默认 AI，可直接使用或覆盖。"
                  : "站点未配默认 Key，配置后即可解锁逐句精批。"}
              </span>
            )}
            <button
              type="submit"
              className="rounded-lg bg-[var(--ink)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--accent)]"
            >
              保存到本机
            </button>
          </div>
        </form>
      )}

      {gradeError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          {gradeError}
        </div>
      )}

      {disabled && (
        <p className="text-[11px] text-[var(--ink-muted)]">
          考试模式下已隐藏实时批改，请交卷或切换至「解析模式 / 精学模式」后查看估分与建议。
        </p>
      )}

      {!disabled && tooShort && !report && (
        <p className="text-[11px] text-[var(--ink-muted)]">
          在左侧输入英文{kind === "writing" ? "作文" : "译文"}草稿后，点击上方按钮即可获得四级 15 分档估分、逐句纠错与高分润色。
        </p>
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
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  report.source === "ai"
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "bg-white/80 text-[var(--ink-muted)]"
                }`}
              >
                <Award className="h-3 w-3" />
                {report.source === "ai"
                  ? `AI 精批${report.model ? ` · ${report.model}` : ""}${report.cached ? "（缓存）" : ""}`
                  : "本地规则诊断"}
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

          {/* Sentence-by-sentence AI Corrections (Inline Diff Cards) */}
          {report.sentenceFeedback && report.sentenceFeedback.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-[var(--ink)]">
                逐句精批与修改建议（{report.sentenceFeedback.length} 处）
              </div>
              <div className="space-y-2">
                {report.sentenceFeedback.map((item, idx) => (
                  <div
                    key={idx}
                    className="space-y-1.5 rounded-xl border border-[var(--paper-border)] bg-white p-3 text-xs"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-[var(--wrong)] ring-1 ring-rose-200">
                        {item.issueType}
                      </span>
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {item.reason}
                      </span>
                    </div>
                    <div className="font-reading rounded-lg bg-rose-50/60 px-2.5 py-1.5 text-[13px] text-rose-900/80 line-through decoration-rose-400">
                      {item.original}
                    </div>
                    <div className="flex items-start gap-1.5 rounded-lg bg-emerald-50/70 px-2.5 py-1.5">
                      <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--correct)]" />
                      <div className="font-reading text-[13px] leading-relaxed text-emerald-950">
                        <TokenizedText
                          text={item.revised}
                          allowWordLookup={true}
                          onWordClick={onWordClick}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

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

          {/* Polished reference version (with word lookup) */}
          {report.polishedVersion && (
            <div className="rounded-xl border border-[var(--accent)]/25 bg-white p-3.5">
              <div className="mb-1.5 text-xs font-semibold text-[var(--accent)]">
                14 分档高分润色参考（支持点词查词）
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
            <p className="rounded-lg bg-[var(--paper-subtle)]/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              提示：{report.llmNote}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
