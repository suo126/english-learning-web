"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  Compass,
  Crosshair,
  History,
  Lightbulb,
  Loader2,
  Play,
  RefreshCw,
  Repeat,
  Sparkles,
  Star,
  Volume2,
  XCircle,
} from "lucide-react";
import type {
  ListeningQuestionAnalysis,
  ListeningUnitAnalysis,
} from "@/lib/ai/listening-analysis-schema";
import { matchListeningMethods } from "@/lib/knowledge/listening-methods";
import type { ListeningUnit, ObjectiveQuestion, Sentence } from "@/lib/schema/paper";
import { TokenizedText } from "./TokenizedText";

export interface UnitAttemptRecord {
  id: string;
  scope: string;
  mode: string;
  answersJson: string;
  objectiveCorrect: number;
  objectiveTotal: number;
  estimatedScore: number | null;
  submittedAt: string;
}

export type ReplayTier = "answer" | "context" | "stem";

interface ListeningAnalysisPanelProps {
  paperId: string;
  unit: ListeningUnit;
  allSentences: Sentence[];
  hasSentenceTimestamps: boolean;
  focusedQuestionId: string | null;
  paperAttempts: UnitAttemptRecord[];
  allowWordLookup: boolean;
  onFocusQuestion: (questionId: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onReplaySentences: (
    sentenceIds: string[],
    tier: "answer" | "context",
    loop: boolean
  ) => void;
  onReplayStem: (question: ObjectiveQuestion) => void;
  onAnalysisLoaded?: (analysis: ListeningUnitAnalysis | null) => void;
}

type PanelTab = "records" | "questions" | "strategy" | "methods";

function formatAttemptTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

export function ListeningAnalysisPanel({
  paperId,
  unit,
  allSentences,
  hasSentenceTimestamps,
  focusedQuestionId,
  paperAttempts,
  allowWordLookup,
  onFocusQuestion,
  onWordClick,
  onReplaySentences,
  onReplayStem,
  onAnalysisLoaded,
}: ListeningAnalysisPanelProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>("questions");
  const [selectedQId, setSelectedQId] = useState<string>(
    () =>
      (focusedQuestionId &&
      unit.questions.some((q) => q.id === focusedQuestionId)
        ? focusedQuestionId
        : unit.questions[0]?.id) ?? ""
  );

  // Analysis data state
  const [analysis, setAnalysis] = useState<ListeningUnitAnalysis | null>(null);
  const [analysisSource, setAnalysisSource] = useState<string | null>(null);
  const [analysisModel, setAnalysisModel] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [llmConfigured, setLlmConfigured] = useState<boolean>(true);

  // Lightbulb toggles & replay dropdown
  const [openPromptTip, setOpenPromptTip] = useState(false);
  const [openOptionTips, setOpenOptionTips] = useState<Record<string, boolean>>(
    {}
  );
  const [replayMenuOpen, setReplayMenuOpen] = useState(false);
  const [loopAnswerReplay, setLoopAnswerReplay] = useState(false);
  const replayMenuRef = useRef<HTMLDivElement | null>(null);

  // Single-question bookmark stars (persisted locally per paper)
  const starStorageKey = `cet4-starred-questions:${paperId}`;
  const [starredIds, setStarredIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(starStorageKey);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) setStarredIds(arr.map(String));
      }
    } catch {
      // ignore
    }
  }, [starStorageKey]);

  const toggleStar = (questionId: string) => {
    setStarredIds((prev) => {
      const next = prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId];
      try {
        localStorage.setItem(starStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Sync selected question when unit changes or parent focuses a question
  useEffect(() => {
    if (
      focusedQuestionId &&
      unit.questions.some((q) => q.id === focusedQuestionId)
    ) {
      setSelectedQId(focusedQuestionId);
    } else if (!unit.questions.some((q) => q.id === selectedQId)) {
      setSelectedQId(unit.questions[0]?.id ?? "");
    }
  }, [focusedQuestionId, unit.id, unit.questions, selectedQId]);

  // Reset lightbulb toggles when switching active question
  useEffect(() => {
    setOpenPromptTip(false);
    setOpenOptionTips({});
    setReplayMenuOpen(false);
  }, [selectedQId, unit.id]);

  // Close replay menu on outside click / Escape
  useEffect(() => {
    if (!replayMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        replayMenuRef.current &&
        !replayMenuRef.current.contains(e.target as Node)
      ) {
        setReplayMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setReplayMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [replayMenuOpen]);

  // Auto-check cached / builtin unit analysis on mount or unit change (0 LLM cost)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAnalysis(null);
    setAnalysisSource(null);
    setAnalysisModel("");

    fetch(
      `/api/ai/listening-unit-analysis?paperId=${encodeURIComponent(paperId)}&unitId=${encodeURIComponent(unit.id)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            cached?: boolean;
            source?: string | null;
            model?: string;
            analysis?: ListeningUnitAnalysis | null;
          } | null
        ) => {
          if (cancelled || !data) return;
          setLlmConfigured(data.configured ?? true);
          if (data.analysis) {
            setAnalysis(data.analysis);
            setAnalysisSource(data.source ?? "ai_cache");
            setAnalysisModel(data.model ?? "");
            onAnalysisLoaded?.(data.analysis);
          } else {
            onAnalysisLoaded?.(null);
          }
        }
      )
      .catch(() => {
        if (!cancelled) onAnalysisLoaded?.(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId, unit.id]);

  const handleGenerate = async (forceRefresh = false) => {
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/listening-unit-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paperId, unitId: unit.id, forceRefresh }),
      });
      const data = (await res.json()) as {
        configured?: boolean;
        source?: string | null;
        model?: string;
        analysis?: ListeningUnitAnalysis | null;
        error?: string;
      };
      if (data.configured === false) {
        setLlmConfigured(false);
        setError(
          data.error ??
            "尚未配置 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中配置后重启服务。"
        );
        return;
      }
      if (!res.ok || !data.analysis) {
        setError(data.error ?? "生成本篇精析失败，请稍后重试。");
        return;
      }
      setAnalysis(data.analysis);
      setAnalysisSource(data.source ?? "ai_cache");
      setAnalysisModel(data.model ?? "");
      onAnalysisLoaded?.(data.analysis);
    } catch {
      setError("网络请求失败，请检查本地服务状态。");
    } finally {
      setGenerating(false);
    }
  };

  const activeQuestion = useMemo(
    () =>
      unit.questions.find((q) => q.id === selectedQId) ??
      unit.questions[0] ??
      null,
    [unit.questions, selectedQId]
  );

  const activeQAnalysis = useMemo<ListeningQuestionAnalysis | null>(() => {
    if (!analysis || !activeQuestion) return null;
    return (
      analysis.questions.find(
        (qa) =>
          qa.questionId === activeQuestion.id ||
          qa.questionNumber === activeQuestion.number
      ) ?? null
    );
  }, [analysis, activeQuestion]);

  // Compute effective answerSentenceIds and contextSentenceIds (AI overrides heuristic fallback)
  const effectiveLocation = useMemo(() => {
    if (!activeQuestion) {
      return { answerIds: [] as string[], contextIds: [] as string[] };
    }
    const aiAns = activeQAnalysis?.location.answerSentenceIds ?? [];
    const fallbackAns = activeQuestion.evidenceSentenceIds ?? [];
    const answerIds = aiAns.length > 0 ? aiAns : fallbackAns;

    const aiCtx = activeQAnalysis?.location.contextSentenceIds ?? [];
    if (aiCtx.length > 0) {
      return { answerIds, contextIds: aiCtx };
    }

    // Build fallback context window: [firstIdx - 1 .. lastIdx + 1]
    if (answerIds.length > 0 && allSentences.length > 0) {
      const indices = answerIds
        .map((id) => allSentences.findIndex((s) => s.id === id))
        .filter((idx) => idx >= 0);
      if (indices.length > 0) {
        const minI = Math.max(0, Math.min(...indices) - 1);
        const maxI = Math.min(allSentences.length - 1, Math.max(...indices) + 1);
        const ctxIds = allSentences.slice(minI, maxI + 1).map((s) => s.id);
        return { answerIds, contextIds: ctxIds };
      }
    }

    return { answerIds, contextIds: answerIds };
  }, [activeQuestion, activeQAnalysis, allSentences]);

  // Compute per-unit historical records from paperAttempts
  const unitRecords = useMemo(() => {
    const unitQIds = new Set(unit.questions.map((q) => q.id));
    return paperAttempts
      .filter(
        (a) =>
          a.scope === "full" || a.scope === "listening" || a.scope === unit.id
      )
      .map((a) => {
        let objective: Record<string, string> = {};
        try {
          const parsed = JSON.parse(a.answersJson) as {
            objective?: Record<string, string>;
          };
          objective = parsed.objective ?? {};
        } catch {
          // ignore
        }
        let correct = 0;
        let attempted = 0;
        const wrongNumbers: Array<{ id: string; number: number }> = [];
        for (const q of unit.questions) {
          const picked = (objective[q.id] ?? "").trim().toUpperCase();
          if (picked) attempted += 1;
          if (picked && picked === q.answer.toUpperCase()) {
            correct += 1;
          } else if (picked) {
            wrongNumbers.push({ id: q.id, number: q.number });
          }
        }
        // Only include attempts where user actually attempted this unit or submitted this unit directly
        if (a.scope !== unit.id && attempted === 0) return null;
        return {
          id: a.id,
          submittedAt: a.submittedAt,
          mode: a.mode,
          scope: a.scope,
          correct,
          total: unit.questions.length,
          attempted,
          wrongNumbers,
          unitQCount: unitQIds.size,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [paperAttempts, unit.id, unit.questions]);

  // Matched static methodology topics (0 LLM cost)
  const matchedMethods = useMemo(() => {
    const tags = analysis
      ? analysis.questions.flatMap((q) => [
          q.questionType,
          q.typeJudgment.typeLabel,
          ...q.methodTags,
        ])
      : [];
    return matchListeningMethods(unit.section, tags);
  }, [analysis, unit.section]);

  const sentenceMap = useMemo(
    () => new Map(allSentences.map((s) => [s.id, s])),
    [allSentences]
  );

  const tabs: Array<{ id: PanelTab; label: string; icon: typeof History }> = [
    { id: "records", label: `本篇记录 (${unitRecords.length})`, icon: History },
    { id: "questions", label: "逐题解析", icon: BookOpenCheck },
    { id: "strategy", label: "解题思路", icon: Compass },
    { id: "methods", label: "通法专题", icon: Sparkles },
  ];

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
      {/* Header + 4 Tabs */}
      <div className="space-y-2.5 border-b border-[var(--paper-border)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[var(--ink)]">
              本篇解析
            </span>
            {analysisSource && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                {analysisSource === "builtin-demo"
                  ? "内置演示精析"
                  : `AI 精析已缓存${analysisModel ? ` · ${analysisModel}` : ""}`}
              </span>
            )}
          </div>

          {analysis && analysisSource !== "builtin-demo" && (
            <button
              type="button"
              disabled={generating}
              onClick={() => handleGenerate(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
              title="忽略缓存重新生成本篇 AI 精析"
            >
              <RefreshCw
                className={`h-3 w-3 ${generating ? "animate-spin" : ""}`}
              />
              <span>重生成</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-1 text-xs sm:grid-cols-4">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 font-semibold transition ${
                  active
                    ? "bg-[var(--accent)] text-white shadow-xs"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: 本篇记录 */}
      {activeTab === "records" && (
        <div className="space-y-2.5">
          {unitRecords.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-6 text-center text-xs text-[var(--ink-muted)]">
              本篇暂无提交记录。完成作答并点击底部「提交本篇」或「整卷交卷」后，每次成绩与错题号将沉淀于此。
            </div>
          ) : (
            unitRecords.map((rec) => {
              const acc = Math.round((rec.correct / Math.max(1, rec.total)) * 100);
              return (
                <div
                  key={rec.id}
                  className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--ink)]">
                        {formatAttemptTime(rec.submittedAt)}
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] ring-1 ring-[var(--paper-border)]">
                        {rec.mode === "exam" ? "考试/错题重考" : "精学提交"}
                      </span>
                    </div>
                    <span
                      className={`font-bold ${
                        acc >= 80
                          ? "text-[var(--correct)]"
                          : acc >= 50
                            ? "text-amber-700"
                            : "text-[var(--wrong)]"
                      }`}
                    >
                      {rec.correct} / {rec.total} 题（{acc}%）
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {rec.wrongNumbers.length === 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--correct)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>本篇已作答题目全部答对</span>
                      </span>
                    ) : (
                      <>
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          错题号（点击看解析）：
                        </span>
                        {rec.wrongNumbers.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => {
                              setSelectedQId(w.id);
                              onFocusQuestion(w.id);
                              setActiveTab("questions");
                            }}
                            className="rounded-md border border-rose-200 bg-[var(--wrong-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--wrong)] hover:brightness-95"
                          >
                            第 {w.number} 题
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: 逐题解析 */}
      {activeTab === "questions" && activeQuestion && (
        <div className="space-y-4">
          {/* Question Number Pill Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {unit.questions.map((q) => {
                const isSelected = q.id === activeQuestion.id;
                const isStarred = starredIds.includes(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setSelectedQId(q.id);
                      onFocusQuestion(q.id);
                    }}
                    className={`relative inline-flex h-8 min-w-9 items-center justify-center rounded-lg border px-2.5 text-xs font-bold transition ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                    }`}
                  >
                    {q.number}
                    {isStarred && (
                      <span
                        className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber-400 ring-1 ring-white"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {activeQAnalysis && (
              <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                {activeQAnalysis.questionType}
              </span>
            )}
          </div>

          {/* Question Header + 3-Level Precision Replay + Lightbulb + Star */}
          <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <span className="mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-[var(--correct-soft)] px-1.5 text-xs font-bold text-[var(--correct)]">
                  {activeQuestion.number}
                </span>
                <div className="min-w-0 flex-1">
                  {activeQuestion.prompt ? (
                    <p className="font-reading text-sm font-semibold leading-snug text-[var(--ink)]">
                      <TokenizedText
                        text={activeQuestion.prompt}
                        allowWordLookup={allowWordLookup}
                        onWordClick={onWordClick}
                      />
                    </p>
                  ) : (
                    <p className="text-xs font-medium text-[var(--ink-muted)]">
                      第 {activeQuestion.number} 题（真题卷面仅印选项，题干在录音末尾口头读出）
                    </p>
                  )}
                  {openPromptTip && (
                    <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-xs text-amber-950">
                      <span className="font-semibold">题干提示：</span>
                      {activeQAnalysis?.promptTip ||
                        activeQuestion.promptZh ||
                        `标准答案 ${activeQuestion.answer}，结合下方预读与定位模块核对出题方向。`}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {/* 3-Level Precision Replay Dropdown */}
                <div ref={replayMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setReplayMenuOpen((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>回听</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>

                  {replayMenuOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-full z-30 mt-1.5 w-52 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1.5 text-xs shadow-xl ring-1 ring-black/5"
                    >
                      <button
                        type="button"
                        disabled={effectiveLocation.answerIds.length === 0}
                        onClick={() => {
                          onReplaySentences(
                            effectiveLocation.answerIds,
                            "answer",
                            loopAnswerReplay
                          );
                          setReplayMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[var(--ink)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:opacity-40"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Crosshair className="h-3.5 w-3.5 text-[var(--accent)]" />
                          <span>回听答案句</span>
                        </span>
                        <span className="text-[10px] text-[var(--ink-muted)]">
                          {hasSentenceTimestamps ? "精准跳转" : "高亮定位"}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={effectiveLocation.contextIds.length === 0}
                        onClick={() => {
                          onReplaySentences(
                            effectiveLocation.contextIds,
                            "context",
                            false
                          );
                          setReplayMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[var(--ink)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:opacity-40"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Play className="h-3.5 w-3.5 text-emerald-700" />
                          <span>回听答案范围</span>
                        </span>
                        <span className="text-[10px] text-[var(--ink-muted)]">
                          含上下文
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onReplayStem(activeQuestion);
                          setReplayMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[var(--ink)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Volume2 className="h-3.5 w-3.5 text-sky-700" />
                          <span>回听题干</span>
                        </span>
                        <span className="text-[10px] text-[var(--ink-muted)]">
                          TTS 朗读
                        </span>
                      </button>

                      {hasSentenceTimestamps && (
                        <label className="mt-1 flex cursor-pointer items-center justify-between border-t border-[var(--paper-border)] px-2.5 pt-2 pb-1 text-[11px] text-[var(--ink-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Repeat className="h-3 w-3" />
                            <span>答案句自动循环</span>
                          </span>
                          <input
                            type="checkbox"
                            checked={loopAnswerReplay}
                            onChange={(e) =>
                              setLoopAnswerReplay(e.target.checked)
                            }
                            className="accent-[var(--accent)]"
                          />
                        </label>
                      )}
                    </div>
                  )}
                </div>

                {/* Stem Lightbulb */}
                <button
                  type="button"
                  onClick={() => setOpenPromptTip((v) => !v)}
                  className={`rounded-lg border p-1.5 transition ${
                    openPromptTip
                      ? "border-amber-300 bg-amber-100 text-amber-800"
                      : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:text-amber-700"
                  }`}
                  title="展开/收起题干提示与译文"
                  aria-label="展开或收起题干提示"
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                </button>

                {/* Bookmark Star */}
                <button
                  type="button"
                  onClick={() => toggleStar(activeQuestion.id)}
                  className={`rounded-lg border p-1.5 transition ${
                    starredIds.includes(activeQuestion.id)
                      ? "border-amber-300 bg-amber-50 text-amber-500"
                      : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:text-amber-500"
                  }`}
                  title={
                    starredIds.includes(activeQuestion.id)
                      ? "取消收藏此题"
                      : "收藏此题"
                  }
                  aria-label="收藏此题"
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      starredIds.includes(activeQuestion.id)
                        ? "fill-amber-400"
                        : ""
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Options with Correct Highlight & Per-Option Lightbulb */}
            {activeQuestion.options && (
              <div className="mt-3 space-y-1.5">
                {activeQuestion.options.map((opt) => {
                  const isCorrect = opt.key === activeQuestion.answer;
                  const tipOpen = Boolean(openOptionTips[opt.key]);
                  const tipText =
                    activeQAnalysis?.optionTips?.[opt.key] ||
                    opt.zh ||
                    (isCorrect
                      ? "本题标准答案，建议对照下方同义替换精读。"
                      : "干扰项，可对照下方排除通法核对设坑点。");

                  return (
                    <div
                      key={opt.key}
                      className={`rounded-xl border px-3 py-2 text-xs transition ${
                        isCorrect
                          ? "border-[var(--correct)] bg-[var(--correct-soft)]/80"
                          : "border-[var(--paper-border)] bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2">
                          <span
                            className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                              isCorrect
                                ? "bg-[var(--correct)] text-white"
                                : "bg-[var(--paper-subtle)] text-[var(--ink)]"
                            }`}
                          >
                            {opt.key}
                          </span>
                          <span className="font-reading text-[13px] leading-relaxed text-[var(--ink)]">
                            <TokenizedText
                              text={opt.text}
                              allowWordLookup={allowWordLookup}
                              onWordClick={onWordClick}
                            />
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenOptionTips((prev) => ({
                              ...prev,
                              [opt.key]: !prev[opt.key],
                            }))
                          }
                          className={`shrink-0 rounded-md p-1 transition ${
                            tipOpen
                              ? "bg-amber-100 text-amber-800"
                              : "text-[var(--ink-muted)]/70 hover:bg-[var(--paper-subtle)] hover:text-amber-700"
                          }`}
                          title="展开/收起选项关键词提示或中文译文"
                          aria-label={`选项 ${opt.key} 提示`}
                        >
                          <Lightbulb className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {tipOpen && (
                        <div className="mt-1.5 ml-7 rounded-md bg-amber-50/90 px-2.5 py-1 text-[11px] text-amber-950">
                          {tipText}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Structured 5-Module Deep Analysis OR Generate CTA */}
          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-8 text-xs text-[var(--ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>正在读取本篇精析缓存...</span>
            </div>
          ) : activeQAnalysis ? (
            <div className="space-y-3">
              {/* 1. 考查能力 */}
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/60 p-3.5">
                <div className="mb-1.5 text-xs font-bold text-[var(--ink)]">
                  1. 考查能力
                </div>
                <ul className="space-y-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {activeQAnalysis.testedAbilities.map((ab, i) => (
                    <li key={i}>• {ab}</li>
                  ))}
                </ul>
              </div>

              {/* 2. 预读 */}
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/60 p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-[var(--ink)]">
                  2. 预读（圈词与考点预判）
                </div>
                {activeQAnalysis.preread.keywords.length > 0 && (
                  <div className="space-y-1.5">
                    {activeQAnalysis.preread.keywords.map((kw, i) => (
                      <div
                        key={i}
                        className="rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-[var(--paper-border)]"
                      >
                        <span className="font-reading font-bold text-[var(--accent)]">
                          {kw.word}
                        </span>
                        <span className="mx-1.5 text-[var(--ink-muted)]">—</span>
                        <span className="text-[var(--ink-muted)]">
                          {kw.reason}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {activeQAnalysis.preread.prediction && (
                  <div className="rounded-lg border-l-2 border-[var(--accent)] bg-[var(--accent-soft)]/50 px-3 py-2 text-xs leading-relaxed text-[var(--ink)]">
                    <strong className="text-[var(--accent)]">考点预判：</strong>
                    {activeQAnalysis.preread.prediction}
                  </div>
                )}
              </div>

              {/* 3. 题型 */}
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/60 p-3.5 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[var(--ink)]">3. 题型</span>
                  <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                    {activeQAnalysis.typeJudgment.typeLabel}
                  </span>
                </div>
                {activeQAnalysis.typeJudgment.rule && (
                  <p className="leading-relaxed text-[var(--ink-muted)]">
                    <strong className="text-[var(--ink)]">判型通法：</strong>
                    {activeQAnalysis.typeJudgment.rule}
                  </p>
                )}
                {activeQAnalysis.typeJudgment.basisAndLoopback && (
                  <p className="leading-relaxed text-[var(--ink-muted)]">
                    <strong className="text-[var(--ink)]">
                      依据与预读闭环：
                    </strong>
                    {activeQAnalysis.typeJudgment.basisAndLoopback}
                  </p>
                )}
              </div>

              {/* 4. 定位 */}
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[var(--ink)]">
                    4. 定位（答案句与信号词）
                  </span>
                  {effectiveLocation.answerIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onReplaySentences(
                          effectiveLocation.answerIds,
                          "answer",
                          loopAnswerReplay
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                    >
                      <Crosshair className="h-3 w-3" />
                      <span>一键定位并回听</span>
                    </button>
                  )}
                </div>

                {effectiveLocation.answerIds.length > 0 && (
                  <div className="space-y-1">
                    {effectiveLocation.answerIds.map((sid) => {
                      const s = sentenceMap.get(sid);
                      if (!s) return null;
                      return (
                        <div
                          key={sid}
                          className="font-reading rounded-lg border border-amber-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-[var(--ink)]"
                        >
                          “{s.en}”
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeQAnalysis.location.locatingRule && (
                  <p className="leading-relaxed text-[var(--ink-muted)]">
                    <strong className="text-[var(--ink)]">定位通法：</strong>
                    {activeQAnalysis.location.locatingRule}
                  </p>
                )}

                {activeQAnalysis.location.signalWords.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[var(--ink)]">
                      答案信号：
                    </span>
                    {activeQAnalysis.location.signalWords.map((sw, i) => (
                      <span
                        key={i}
                        className="rounded-md bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-900"
                      >
                        {sw}
                      </span>
                    ))}
                  </div>
                )}

                {activeQAnalysis.location.signalExplanation && (
                  <p className="leading-relaxed text-[var(--ink-muted)]">
                    {activeQAnalysis.location.signalExplanation}
                  </p>
                )}
              </div>

              {/* 5. 选项解析 */}
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/60 p-3.5 space-y-3 text-xs">
                <div className="font-bold text-[var(--ink)]">5. 选项解析</div>

                {/* Correct Option */}
                <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-[var(--correct)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      正确项 {activeQAnalysis.optionAnalysis.correctKey} · 同义替换与推理
                    </span>
                  </div>
                  {activeQAnalysis.optionAnalysis.synonymPairs.length > 0 && (
                    <div className="space-y-1">
                      {activeQAnalysis.optionAnalysis.synonymPairs.map(
                        (pair, i) => (
                          <div
                            key={i}
                            className="flex flex-wrap items-center gap-1.5 rounded-md bg-[var(--correct-soft)]/50 px-2.5 py-1 text-[11px]"
                          >
                            <span className="font-reading font-medium text-[var(--ink)]">
                              {pair.audioPhrase}
                            </span>
                            <span className="font-bold text-[var(--correct)]">
                              →
                            </span>
                            <span className="font-reading font-semibold text-[var(--correct)]">
                              {pair.optionPhrase}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}
                  <p className="leading-relaxed text-[var(--ink-muted)]">
                    {activeQAnalysis.optionAnalysis.reasoning}
                  </p>
                </div>

                {/* Distractors */}
                {activeQAnalysis.optionAnalysis.distractors.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--wrong)]">
                      <XCircle className="h-3.5 w-3.5" />
                      <span>排除项拆解</span>
                    </div>
                    {activeQAnalysis.optionAnalysis.distractors.map((dist) => (
                      <div
                        key={dist.key}
                        className="rounded-xl border border-rose-200/70 bg-white p-2.5 space-y-1"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--wrong-soft)] text-[11px] font-bold text-[var(--wrong)]">
                            {dist.key}
                          </span>
                          {dist.source && (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                              {dist.source}
                            </span>
                          )}
                        </div>
                        {dist.reason && (
                          <p className="leading-relaxed text-[var(--ink-muted)]">
                            <strong className="text-[var(--ink)]">错因：</strong>
                            {dist.reason}
                          </p>
                        )}
                        {dist.rule && (
                          <p className="leading-relaxed text-[var(--ink-muted)]">
                            <strong className="text-[var(--ink)]">通法：</strong>
                            {dist.rule}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Not Yet Generated: Show Generate CTA + Static Fallback */
            <div className="space-y-3 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-xs">
              {activeQuestion.explanation && (
                <p className="rounded-lg bg-white p-3 leading-relaxed text-[var(--ink)]">
                  <strong className="text-[var(--accent)]">基础解析：</strong>
                  {activeQuestion.explanation}
                </p>
              )}

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--ink)]">
                    一键生成整篇 AI 深度精析（5 模块 + 逐句译文 + 精准定位句）
                  </div>
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    整篇听力仅调用 1 次模型并永久缓存至本地，后续零成本秒开。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerate(false)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{generating ? "正在生成精析..." : "生成本篇精析"}</span>
                </button>
              </div>

              {(!llmConfigured || error) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                  {error ||
                    "提示：当前未检测到 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中配置 LLM_BASE_URL、LLM_API_KEY 与 LLM_MODEL 后重启服务即可启用；你也可以直接打开卷库末尾的「2026 四级原创示例模拟卷」体验完整内置深度精析与三级精准回听。"}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: 解题思路 */}
      {activeTab === "strategy" && (
        <div className="space-y-3 text-xs">
          {analysis?.unitStrategy ? (
            <>
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 space-y-1">
                <div className="font-bold text-[var(--accent)]">篇章脉络</div>
                <p className="leading-relaxed text-[var(--ink)]">
                  {analysis.unitStrategy.structureSummary}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 space-y-1">
                <div className="font-bold text-[var(--accent)]">出题节奏</div>
                <p className="leading-relaxed text-[var(--ink)]">
                  {analysis.unitStrategy.questionRhythm}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 space-y-1">
                <div className="font-bold text-[var(--accent)]">
                  听前预读策略
                </div>
                <p className="leading-relaxed text-[var(--ink)]">
                  {analysis.unitStrategy.prereadStrategy}
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-3 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-5 text-center">
              <p className="text-[var(--ink-muted)]">
                尚未生成本篇整体解题思路。点击下方按钮一次性生成整篇精析（同步解锁逐句译文与 5 模块逐题解析）。
              </p>
              <button
                type="button"
                disabled={generating}
                onClick={() => handleGenerate(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-95 disabled:opacity-50"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>生成本篇解题思路与精析</span>
              </button>
              {error && (
                <p className="text-[11px] text-amber-900">{error}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: 通法专题 (0 LLM Cost Static Knowledge Base) */}
      {activeTab === "methods" && (
        <div className="space-y-3">
          <div className="rounded-lg bg-[var(--paper-subtle)]/70 px-3 py-2 text-[11px] text-[var(--ink-muted)]">
            已根据本篇题型自动匹配 {matchedMethods.length} 项四级听力核心通法（本地离线知识库，无需消耗 AI 额度）。
          </div>
          {matchedMethods.map((topic) => (
            <article
              key={topic.id}
              className="space-y-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs"
            >
              <div className="font-bold text-[var(--ink)]">{topic.title}</div>
              <p className="leading-relaxed text-[var(--ink-muted)]">
                {topic.summary}
              </p>
              <div>
                <div className="mb-1 font-semibold text-[var(--accent)]">
                  实战步骤
                </div>
                <ol className="space-y-1 text-[var(--ink-muted)]">
                  {topic.coreSteps.map((step, i) => (
                    <li key={i} className="leading-relaxed">
                      {i + 1}. {step}
                    </li>
                  ))}
                </ol>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[var(--ink)]">
                  高频信号词：
                </span>
                {topic.signalWords.map((sw) => (
                  <span
                    key={sw}
                    className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-[var(--accent)] ring-1 ring-[var(--paper-border)]"
                  >
                    {sw}
                  </span>
                ))}
              </div>
              <div className="rounded-lg bg-rose-50/70 px-2.5 py-2 text-[11px] text-rose-900">
                <span className="font-semibold">常见设坑：</span>
                {topic.commonTraps.join("；")}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
