"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Compass,
  History,
  Loader2,
  MapPin,
  RefreshCw,
  Sparkles,
  Star,
  Tag,
} from "lucide-react";
import { CoachReviewCard } from "./CoachReviewCard";
import type { UnitAttemptRecord } from "./ListeningAnalysisPanel";
import { TokenizedText } from "./TokenizedText";
import type {
  ReadingOptionCoachAnalysis,
  ReadingOptionPolarity,
  ReadingPolarity,
  ReadingQuestionAnalysis,
  ReadingUnitAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import { READING_ERROR_TAGS } from "@/lib/knowledge/reading-error-tags";
import { matchReadingMethods } from "@/lib/knowledge/reading-methods";
import type {
  ObjectiveQuestion,
  Paragraph,
  ReadingUnit,
} from "@/lib/schema/paper";

export interface ReadingWrongRecord {
  id?: number;
  questionId: string;
  unitId: string;
  status: string;
  errorTags: string[];
}

export interface ReadingAnalysisPanelProps {
  paperId: string;
  unit: ReadingUnit;
  focusedQuestionId: string | null;
  paperAttempts: UnitAttemptRecord[];
  unitWrongs: ReadingWrongRecord[];
  allowWordLookup: boolean;
  analysis: ReadingUnitAnalysis | null;
  analysisLoading: boolean;
  analysisGenerating: boolean;
  analysisSource: string | null;
  analysisModel: string;
  analysisError: string | null;
  llmConfigured: boolean;
  onGenerateAnalysis: (forceRefresh?: boolean) => void;
  onFocusQuestion: (questionId: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onLocateAndDissect: (sentenceIds: string[]) => void;
  onLocateParagraph: (paragraphId: string) => void;
  onPinSentence?: (sentenceId: string) => void;
  onToggleErrorTag?: (questionId: string, tag: string) => void;
}

type PanelTab = "records" | "questions" | "strategy" | "methods";

const POLARITY_META: Record<
  ReadingPolarity,
  { label: string; badgeClass: string; dotClass: string }
> = {
  positive: {
    label: "正向",
    badgeClass:
      "border-emerald-200 bg-[var(--correct-soft)] text-[var(--correct)]",
    dotClass: "bg-[var(--correct)]",
  },
  negative: {
    label: "负向/否定",
    badgeClass: "border-rose-200 bg-[var(--wrong-soft)] text-[var(--wrong)]",
    dotClass: "bg-[var(--wrong)]",
  },
  contrast: {
    label: "转折",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
  },
  neutral: {
    label: "中性",
    badgeClass:
      "border-[var(--paper-border)] bg-[var(--paper-subtle)] text-[var(--ink-muted)]",
    dotClass: "bg-[var(--ink-muted)]",
  },
};

const OPTION_POLARITY_META: Record<
  ReadingOptionPolarity,
  { label: string; emoji: string; badgeClass: string }
> = {
  positive: {
    label: "正向",
    emoji: "🟢",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  negative: {
    label: "负向",
    emoji: "🔴",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
  },
  neutral: {
    label: "中性",
    emoji: "⚪",
    badgeClass:
      "border-[var(--paper-border)] bg-[var(--paper-subtle)] text-[var(--ink-muted)]",
  },
};

function formatAttemptTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedStemText({
  text,
  keywords,
  allowWordLookup,
  onWordClick,
}: {
  text: string;
  keywords: string[];
  allowWordLookup: boolean;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
}) {
  const cleanedKeywords = useMemo(() => {
    const uniq = Array.from(
      new Set(keywords.map((k) => k.trim()).filter((k) => k.length >= 2))
    );
    uniq.sort((a, b) => b.length - a.length);
    return uniq;
  }, [keywords]);

  if (cleanedKeywords.length === 0) {
    return (
      <TokenizedText
        text={text}
        allowWordLookup={allowWordLookup}
        onWordClick={onWordClick}
      />
    );
  }

  const pattern = new RegExp(
    `(${cleanedKeywords.map(escapeRegExp).join("|")})`,
    "gi"
  );
  const segments = text.split(pattern);
  const keywordLowerSet = new Set(cleanedKeywords.map((k) => k.toLowerCase()));

  return (
    <>
      {segments.map((seg, idx) => {
        if (!seg) return null;
        if (keywordLowerSet.has(seg.toLowerCase())) {
          return (
            <mark
              key={`kw-${idx}`}
              className="mx-0.5 rounded bg-amber-100 px-1 py-0.5 font-semibold text-amber-950 ring-1 ring-amber-300/80"
            >
              <TokenizedText
                text={seg}
                allowWordLookup={allowWordLookup}
                onWordClick={onWordClick}
              />
            </mark>
          );
        }
        return (
          <Fragment key={`seg-${idx}`}>
            <TokenizedText
              text={seg}
              allowWordLookup={allowWordLookup}
              onWordClick={onWordClick}
            />
          </Fragment>
        );
      })}
    </>
  );
}

function ClozeSentencePreview({
  text,
  activeNumber,
  allowWordLookup,
  onWordClick,
}: {
  text: string;
  activeNumber: number;
  allowWordLookup: boolean;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
}) {
  const parts = text.split(/(\{\{\d+\}\})/g);
  return (
    <>
      {parts.map((part, idx) => {
        const m = /^\{\{(\d+)\}\}$/.exec(part);
        if (m) {
          const num = Number(m[1]);
          const isTarget = num === activeNumber;
          return (
            <span
              key={`slot-${idx}`}
              className={`mx-1 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-sans text-xs font-bold align-baseline ${
                isTarget
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs"
                  : "border-[var(--paper-border)] bg-[var(--paper-subtle)] text-[var(--ink-muted)]"
              }`}
            >
              <span>{num}</span>
              <span>______</span>
            </span>
          );
        }
        return (
          <Fragment key={`txt-${idx}`}>
            <TokenizedText
              text={part}
              allowWordLookup={allowWordLookup}
              onWordClick={onWordClick}
            />
          </Fragment>
        );
      })}
    </>
  );
}

function PolarityBadge({
  polarity,
  note,
}: {
  polarity: ReadingPolarity;
  note?: string;
}) {
  const meta = POLARITY_META[polarity] ?? POLARITY_META.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      <span>{meta.label}</span>
      {note ? <span className="font-normal opacity-90">· {note}</span> : null}
    </span>
  );
}

function OptionPolarityBadge({ polarity }: { polarity: ReadingOptionPolarity }) {
  const meta = OPTION_POLARITY_META[polarity] ?? OPTION_POLARITY_META.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
    >
      <span aria-hidden="true">{meta.emoji}</span>
      <span>{meta.label}</span>
    </span>
  );
}

export function ReadingAnalysisPanel({
  paperId,
  unit,
  focusedQuestionId,
  paperAttempts,
  unitWrongs,
  allowWordLookup,
  analysis,
  analysisLoading,
  analysisGenerating,
  analysisSource,
  analysisModel,
  analysisError,
  llmConfigured,
  onGenerateAnalysis,
  onFocusQuestion,
  onWordClick,
  onLocateAndDissect,
  onLocateParagraph,
  onPinSentence,
  onToggleErrorTag,
}: ReadingAnalysisPanelProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>("questions");
  const [selectedQId, setSelectedQId] = useState<string>(
    () =>
      (focusedQuestionId &&
      unit.questions.some((q) => q.id === focusedQuestionId)
        ? focusedQuestionId
        : unit.questions[0]?.id) ?? ""
  );
  const [showStemZh, setShowStemZh] = useState(false);
  const [expandedOptionZh, setExpandedOptionZh] = useState<
    Record<string, boolean>
  >({});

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

  // Reset lightweight translation toggles when switching questions or units
  useEffect(() => {
    setShowStemZh(false);
    setExpandedOptionZh({});
  }, [selectedQId, unit.id]);

  // Fast lookups for paragraphs
  const { paragraphLookup } = useMemo(() => {
    const pMap = new Map<string, Paragraph>();
    unit.paragraphs.forEach((p) => {
      pMap.set(p.id, p);
    });
    return { paragraphLookup: pMap };
  }, [unit.paragraphs]);

  const activeQuestion: ObjectiveQuestion | null = useMemo(
    () =>
      unit.questions.find((q) => q.id === selectedQId) ??
      unit.questions[0] ??
      null,
    [unit.questions, selectedQId]
  );

  const activeQAnalysis: ReadingQuestionAnalysis | null = useMemo(() => {
    if (!analysis || !activeQuestion) return null;
    return (
      analysis.questions.find(
        (qa) =>
          qa.questionId === activeQuestion.id ||
          qa.questionNumber === activeQuestion.number
      ) ?? null
    );
  }, [analysis, activeQuestion]);

  const wrongByQuestionId = useMemo(() => {
    const map = new Map<string, ReadingWrongRecord>();
    for (const w of unitWrongs) {
      map.set(w.questionId, w);
    }
    return map;
  }, [unitWrongs]);

  const activeWrong = activeQuestion
    ? wrongByQuestionId.get(activeQuestion.id) ?? null
    : null;

  // Matched paragraph for long_reading
  const matchedLongParagraph = useMemo(() => {
    if (unit.type !== "long_reading" || !activeQuestion) return null;
    const targetKey = (
      activeQAnalysis?.correctKey ||
      activeQuestion.answer ||
      ""
    )
      .trim()
      .toUpperCase();
    if (!targetKey) return null;
    return (
      unit.paragraphs.find(
        (p) =>
          p.label?.toUpperCase() === targetKey ||
          p.id.toUpperCase() === targetKey
      ) ?? null
    );
  }, [unit.type, unit.paragraphs, activeQuestion, activeQAnalysis]);

  // Matched banked_cloze sentence containing {{N}}
  const bankedClozeSentence = useMemo(() => {
    if (unit.type !== "banked_cloze" || !activeQuestion) return null;
    const token = `{{${activeQuestion.number}}}`;
    for (const p of unit.paragraphs) {
      const hit = p.sentences.find((s) => s.en.includes(token));
      if (hit) return hit;
    }
    const fallbackSid =
      activeQAnalysis?.evidenceSentenceIds[0] ||
      activeQuestion.evidenceSentenceIds?.[0];
    if (fallbackSid) {
      for (const p of unit.paragraphs) {
        const hit = p.sentences.find((s) => s.id === fallbackSid);
        if (hit) return hit;
      }
    }
    return null;
  }, [unit.type, unit.paragraphs, activeQuestion, activeQAnalysis]);

  const optionAnalysisMap = useMemo(() => {
    const map = new Map<string, ReadingOptionCoachAnalysis>();
    for (const opt of activeQAnalysis?.optionsAnalysis ?? []) {
      map.set(opt.label.trim().toUpperCase(), opt);
    }
    return map;
  }, [activeQAnalysis]);

  const legacyDistractorMap = useMemo(() => {
    const map = new Map<
      string,
      { isOriginalWordTrap: boolean; trapLabel: string }
    >();
    for (const d of activeQAnalysis?.distractors ?? []) {
      map.set(d.key.trim().toUpperCase(), {
        isOriginalWordTrap: d.isOriginalWordTrap,
        trapLabel: d.trapLabel,
      });
    }
    return map;
  }, [activeQAnalysis]);

  // Tab 1: Historical attempts relevant to this unit
  const unitRecords = useMemo(() => {
    return paperAttempts
      .filter(
        (a) =>
          a.scope === unit.id || a.scope === "reading" || a.scope === "full"
      )
      .map((a) => {
        let objective: Record<string, string> = {};
        try {
          const parsed = JSON.parse(a.answersJson) as {
            objective?: Record<string, string>;
          };
          objective = parsed.objective ?? {};
        } catch {
          // ignore malformed json
        }
        let correct = 0;
        let attempted = 0;
        const questionOutcomes: Array<{
          id: string;
          number: number;
          status: "correct" | "wrong" | "unanswered";
        }> = [];
        for (const q of unit.questions) {
          const picked = (objective[q.id] ?? "").trim().toUpperCase();
          if (picked) {
            attempted += 1;
            if (picked === q.answer.toUpperCase()) {
              correct += 1;
              questionOutcomes.push({
                id: q.id,
                number: q.number,
                status: "correct",
              });
            } else {
              questionOutcomes.push({
                id: q.id,
                number: q.number,
                status: "wrong",
              });
            }
          } else {
            questionOutcomes.push({
              id: q.id,
              number: q.number,
              status: "unanswered",
            });
          }
        }
        if (a.scope !== unit.id && attempted === 0) return null;
        return {
          id: a.id,
          submittedAt: a.submittedAt,
          mode: a.mode,
          scope: a.scope,
          correct,
          total: unit.questions.length,
          attempted,
          questionOutcomes,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [paperAttempts, unit.id, unit.questions]);

  // Tab 1: Error-tag distribution across unitWrongs
  const errorTagDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    let totalTaggedMarks = 0;
    for (const w of unitWrongs) {
      for (const tag of w.errorTags) {
        const clean = tag.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
        totalTaggedMarks += 1;
      }
    }
    const items = Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
    const maxCount = items[0]?.count ?? 1;
    return { items, totalTaggedMarks, maxCount };
  }, [unitWrongs]);

  // Tab 4: Static methodology topics matched against AI trap tags (including optionsAnalysis[].trapTags) + user wrong tags
  const matchedMethods = useMemo(() => {
    const hitTags: string[] = [];
    if (analysis) {
      for (const q of analysis.questions) {
        hitTags.push(...q.trapTags);
        for (const opt of q.optionsAnalysis ?? []) {
          if (opt.trapTags?.length) {
            hitTags.push(...opt.trapTags);
          }
        }
        for (const d of q.distractors) {
          if (d.trapLabel) hitTags.push(d.trapLabel);
          if (d.isOriginalWordTrap) hitTags.push("原词诱饵");
        }
      }
    }
    for (const w of unitWrongs) {
      hitTags.push(...w.errorTags);
    }
    return matchReadingMethods(unit.type, hitTags);
  }, [analysis, unitWrongs, unit.type]);

  const wordBankMap = useMemo(() => {
    const map = new Map<string, string>();
    if (unit.type === "banked_cloze") {
      for (const opt of unit.wordBank) {
        map.set(opt.key.toUpperCase(), opt.text);
      }
    }
    return map;
  }, [unit]);

  const selectQuestion = (questionId: string) => {
    setSelectedQId(questionId);
    onFocusQuestion(questionId);
  };

  const renderGenerateCTA = (subtitle: string) => (
    <div className="space-y-3 rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-xs">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <div className="font-semibold text-[var(--ink)]">
            一键生成整篇阅读 AI 深度精析
          </div>
          <p className="text-[11px] text-[var(--ink-muted)]">{subtitle}</p>
        </div>
        <button
          type="button"
          disabled={analysisGenerating || analysisLoading}
          onClick={() => onGenerateAnalysis(false)}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
        >
          {analysisGenerating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>
            {analysisGenerating ? "正在生成精析..." : "一键生成整篇精析"}
          </span>
        </button>
      </div>

      {(!llmConfigured || analysisError) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
          {analysisError ||
            "尚未检测到 LLM_API_KEY。请在 apps/cet4-studio/.env.local 中配置 LLM_BASE_URL、LLM_API_KEY 与 LLM_MODEL 后重启服务；也可打开内置示例真题体验完整精析演示。"}
        </div>
      )}
    </div>
  );

  const tabs: Array<{ id: PanelTab; label: string; icon: typeof History }> = [
    { id: "records", label: `本篇记录 (${unitRecords.length})`, icon: History },
    { id: "questions", label: "逐题精析", icon: BookOpenCheck },
    { id: "strategy", label: "通关脉络", icon: Compass },
    { id: "methods", label: "防坑专题", icon: Sparkles },
  ];

  const isBusy = analysisLoading || analysisGenerating;

  const activeStemZh =
    activeQAnalysis?.stemZh || activeQuestion?.promptZh || "";
  const activeClozeSentenceZh = bankedClozeSentence
    ? analysis?.sentenceTranslations?.[bankedClozeSentence.id] ||
      bankedClozeSentence.zh ||
      ""
    : "";
  const activeAnswerKey = (
    activeQAnalysis?.correctKey ||
    activeQuestion?.answer ||
    ""
  )
    .trim()
    .toUpperCase();
  const activeClozeAnswerWord = wordBankMap.get(activeAnswerKey);

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs">
      {/* Header + Status/Action Bar + 4 Tabs */}
      <div className="space-y-2.5 border-b border-[var(--paper-border)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-[var(--ink)]">
              阅读深度精析
            </span>
            {analysisSource === "builtin-demo" ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
                内置精析演示
              </span>
            ) : analysis ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
                已缓存 AI 精析{analysisModel ? ` · ${analysisModel}` : ""}
              </span>
            ) : (
              <span className="rounded-full bg-[var(--paper-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                尚未生成
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {isBusy && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                <span>
                  {analysisGenerating ? "生成中..." : "读取缓存..."}
                </span>
              </span>
            )}
            {analysis ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onGenerateAnalysis(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                title="忽略缓存重新生成本篇 AI 精析"
              >
                <RefreshCw
                  className={`h-3 w-3 ${analysisGenerating ? "animate-spin" : ""}`}
                />
                <span>重新生成</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onGenerateAnalysis(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
              >
                {analysisGenerating ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                <span>一键生成整篇精析</span>
              </button>
            )}
          </div>
        </div>

        {(analysisError || (!llmConfigured && !analysis && !analysisLoading)) && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>
              {analysisError ||
                "未配置 LLM_API_KEY：可在 apps/cet4-studio/.env.local 中配置后重启，当前仍可使用本地防坑专题与基础解析。"}
            </span>
          </div>
        )}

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
        <div className="space-y-3">
          {/* 本篇错因标签分布 */}
          <div className="space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-[var(--ink)]">
                <Tag className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>本篇错因标签分布</span>
              </div>
              <span className="text-[11px] text-[var(--ink-muted)]">
                {unitWrongs.length > 0
                  ? `累计错题 ${unitWrongs.length} 题 · 已标 ${errorTagDistribution.totalTaggedMarks} 次`
                  : "暂无错题"}
              </span>
            </div>

            {errorTagDistribution.items.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--paper-border)] bg-white px-3 py-2.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {unitWrongs.length === 0
                  ? "本篇暂无错题记录。提交练习后，错题与错因标签将汇总于此。"
                  : "本篇已有错题，尚未标记错因标签。前往「逐题精析」为错题点击打标，即可在此定位自己的高频失分点。"}
              </p>
            ) : (
              <div className="space-y-2 pt-1">
                {errorTagDistribution.items.map(({ tag, count }) => {
                  const pct = Math.max(
                    12,
                    Math.round((count / errorTagDistribution.maxCount) * 100)
                  );
                  return (
                    <div key={tag} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[var(--ink)]">
                          {tag}
                        </span>
                        <span className="rounded-full bg-[var(--wrong-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--wrong)]">
                          {count} 次
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white ring-1 ring-[var(--paper-border)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 历史提交记录 */}
          {unitRecords.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-6 text-center text-xs text-[var(--ink-muted)]">
              本篇暂无提交记录。完成作答并提交后，每次正确率与逐题对错状态将沉淀于此。
            </div>
          ) : (
            <div className="space-y-2.5">
              {unitRecords.map((rec) => {
                const acc = Math.round(
                  (rec.correct / Math.max(1, rec.total)) * 100
                );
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

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {rec.questionOutcomes.map((item) => {
                        const pillCls =
                          item.status === "correct"
                            ? "border-emerald-200 bg-[var(--correct-soft)] text-[var(--correct)]"
                            : item.status === "wrong"
                              ? "border-rose-200 bg-[var(--wrong-soft)] text-[var(--wrong)]"
                              : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)]";
                        const suffix =
                          item.status === "correct"
                            ? "✓"
                            : item.status === "wrong"
                              ? "✗"
                              : "—";
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              selectQuestion(item.id);
                              setActiveTab("questions");
                            }}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold transition hover:brightness-95 ${pillCls}`}
                            title={`点击查看第 ${item.number} 题精析`}
                          >
                            <span>第 {item.number} 题</span>
                            <span>{suffix}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: 逐题精析 */}
      {activeTab === "questions" && activeQuestion && (
        <div className="space-y-3.5">
          {/* Question Number Pill Switcher + Star Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {unit.questions.map((q) => {
                const isSelected = q.id === activeQuestion.id;
                const isStarred = starredIds.includes(q.id);
                const isWrong = wrongByQuestionId.has(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => selectQuestion(q.id)}
                    className={`relative inline-flex h-8 min-w-9 items-center justify-center rounded-lg border px-2.5 text-xs font-bold transition ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs"
                        : isWrong
                          ? "border-rose-200 bg-[var(--wrong-soft)]/70 text-[var(--wrong)] hover:border-[var(--accent)]"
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

            <button
              type="button"
              onClick={() => toggleStar(activeQuestion.id)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                starredIds.includes(activeQuestion.id)
                  ? "border-amber-300 bg-amber-50 text-amber-700"
                  : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:border-amber-300 hover:text-amber-600"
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
                    ? "fill-amber-400 text-amber-500"
                    : ""
                }`}
              />
              <span>
                {starredIds.includes(activeQuestion.id) ? "已收藏" : "收藏"}
              </span>
            </button>
          </div>

          {/* Read-Only Question & Options Card (ALWAYS visible above CoachReviewCard) */}
          <div className="space-y-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
            {/* Stem / Statement / Cloze Sentence */}
            {unit.type === "banked_cloze" ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-[var(--accent-soft)] px-1.5 text-[11px] font-bold text-[var(--accent)]">
                      {activeQuestion.number}
                    </span>
                    <span className="font-bold text-[var(--ink)]">
                      选词填空原句与正解
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--correct-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--correct)]">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>正解 {activeAnswerKey}</span>
                      {activeClozeAnswerWord && (
                        <span className="font-reading">
                          ·{" "}
                          <TokenizedText
                            text={activeClozeAnswerWord}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        </span>
                      )}
                    </span>
                    {bankedClozeSentence && (
                      <button
                        type="button"
                        onClick={() => setShowStemZh((v) => !v)}
                        className={`rounded-md border px-1.5 py-0.5 text-[11px] font-bold transition ${
                          showStemZh
                            ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                            : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        }`}
                        title="查看/收起整句中文翻译"
                      >
                        译
                      </button>
                    )}
                  </div>
                </div>

                {bankedClozeSentence ? (
                  <div className="space-y-1.5 rounded-xl bg-white p-3 ring-1 ring-[var(--paper-border)]">
                    <p className="font-reading text-[13px] leading-relaxed text-[var(--ink)]">
                      <ClozeSentencePreview
                        text={bankedClozeSentence.en}
                        activeNumber={activeQuestion.number}
                        allowWordLookup={allowWordLookup}
                        onWordClick={onWordClick}
                      />
                    </p>
                    {showStemZh && (
                      <div className="rounded-lg bg-[var(--paper-bg)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        {activeClozeSentenceZh ? (
                          <span>{activeClozeSentenceZh}</span>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>暂无本句中文翻译，点击生成 AI 精析即可补全。</span>
                            <button
                              type="button"
                              disabled={analysisGenerating}
                              onClick={() => onGenerateAnalysis(false)}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                            >
                              {analysisGenerating ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Sparkles className="h-3 w-3" />
                              )}
                              <span>生成精析补全译文</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : (
              /* careful_reading or long_reading stem */
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2 rounded-xl bg-white p-3 ring-1 ring-[var(--paper-border)]">
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-[var(--accent-soft)] px-1 text-[11px] font-bold text-[var(--accent)]">
                      {activeQuestion.number}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {activeQuestion.prompt ? (
                        <p className="font-reading text-[13px] font-semibold leading-relaxed text-[var(--ink)]">
                          <HighlightedStemText
                            text={activeQuestion.prompt}
                            keywords={activeQAnalysis?.stemKeywords ?? []}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        </p>
                      ) : (
                        <p className="font-medium text-[var(--ink-muted)]">
                          第 {activeQuestion.number} 题
                        </p>
                      )}

                      {showStemZh && (
                        <div className="rounded-lg bg-[var(--paper-bg)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                          {activeStemZh ? (
                            <span>{activeStemZh}</span>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                暂无题干译文，点击生成 AI 精析即可自动补全。
                              </span>
                              <button
                                type="button"
                                disabled={analysisGenerating}
                                onClick={() => onGenerateAnalysis(false)}
                                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                              >
                                {analysisGenerating ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3 w-3" />
                                )}
                                <span>生成译文</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowStemZh((v) => !v)}
                    className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-bold transition ${
                      showStemZh
                        ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    }`}
                    title="查看/收起题干中文翻译"
                  >
                    译
                  </button>
                </div>

                {/* long_reading matched paragraph badge + 1-click jump */}
                {unit.type === "long_reading" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-[var(--correct-soft)]/70 px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[var(--correct)]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>匹配段落：{activeQuestion.answer} 段</span>
                    </span>
                    {matchedLongParagraph && (
                      <button
                        type="button"
                        onClick={() =>
                          onLocateParagraph(matchedLongParagraph.id)
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:brightness-95"
                      >
                        <MapPin className="h-3 w-3" />
                        <span>跳至该段</span>
                      </button>
                    )}
                  </div>
                )}

                {/* careful_reading: ALL A/B/C/D options clearly rendered */}
                {unit.type === "careful_reading" &&
                  activeQuestion.options &&
                  activeQuestion.options.length > 0 && (
                    <div className="space-y-1.5">
                      {activeQuestion.options.map((opt) => {
                        const optKey = opt.key.trim().toUpperCase();
                        const isAnswer =
                          optKey === activeQuestion.answer.trim().toUpperCase();
                        const optAnalysis = optionAnalysisMap.get(optKey);
                        const legacyDist = legacyDistractorMap.get(optKey);
                        const optZh = optAnalysis?.optionZh || opt.zh || "";
                        const isZhOpen = Boolean(expandedOptionZh[optKey]);

                        const trapTags =
                          optAnalysis?.trapTags && optAnalysis.trapTags.length > 0
                            ? optAnalysis.trapTags
                            : legacyDist
                              ? [
                                  ...(legacyDist.isOriginalWordTrap
                                    ? ["原词诱饵"]
                                    : []),
                                  ...(legacyDist.trapLabel &&
                                  legacyDist.trapLabel !== "原词诱饵"
                                    ? [legacyDist.trapLabel]
                                    : []),
                                ]
                              : [];

                        return (
                          <div
                            key={opt.key}
                            className={`space-y-1.5 rounded-xl border p-2.5 transition ${
                              isAnswer
                                ? "border-emerald-300 bg-emerald-50/70"
                                : "border-[var(--paper-border)] bg-white"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-start gap-2">
                                <span
                                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                    isAnswer
                                      ? "bg-[var(--correct)] text-white"
                                      : "bg-[var(--paper-subtle)] text-[var(--ink)]"
                                  }`}
                                >
                                  {optKey}
                                </span>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <p className="font-reading text-[13px] leading-relaxed text-[var(--ink)]">
                                    <TokenizedText
                                      text={opt.text}
                                      allowWordLookup={allowWordLookup}
                                      onWordClick={onWordClick}
                                    />
                                  </p>

                                  {(isAnswer ||
                                    optAnalysis ||
                                    trapTags.length > 0) && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {isAnswer && (
                                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--correct)] px-2 py-0.5 text-[10px] font-bold text-white">
                                          正解 ✓
                                        </span>
                                      )}
                                      {optAnalysis && (
                                        <OptionPolarityBadge
                                          polarity={optAnalysis.polarity}
                                        />
                                      )}
                                      {!isAnswer &&
                                        trapTags.map((tag) => (
                                          <span
                                            key={tag}
                                            className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--wrong)] ring-1 ring-rose-200/70"
                                          >
                                            {tag}
                                          </span>
                                        ))}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedOptionZh((prev) => ({
                                    ...prev,
                                    [optKey]: !prev[optKey],
                                  }))
                                }
                                className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-bold transition ${
                                  isZhOpen
                                    ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                }`}
                                title={`查看/收起选项 ${optKey} 中文翻译`}
                              >
                                译
                              </button>
                            </div>

                            {isZhOpen && (
                              <div className="ml-7 rounded-lg bg-[var(--paper-bg)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                                {optZh ? (
                                  <span>{optZh}</span>
                                ) : (
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span>
                                      暂无选项 {optKey} 译文，点击生成 AI 精析即可补全。
                                    </span>
                                    <button
                                      type="button"
                                      disabled={analysisGenerating}
                                      onClick={() => onGenerateAnalysis(false)}
                                      className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                                    >
                                      {analysisGenerating ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Sparkles className="h-3 w-3" />
                                      )}
                                      <span>生成译文</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* Loading state or CoachReviewCard directly below */}
          {analysisLoading && !analysis ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-8 text-xs text-[var(--ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>正在读取本篇阅读精析缓存...</span>
            </div>
          ) : (
            <CoachReviewCard
              unit={unit}
              question={activeQuestion}
              questionAnalysis={activeQAnalysis}
              allowWordLookup={allowWordLookup}
              onWordClick={onWordClick}
              onLocateAndDissect={onLocateAndDissect}
              onLocateParagraph={onLocateParagraph}
              onPinSentence={onPinSentence}
              onGenerateAnalysis={() => onGenerateAnalysis(false)}
              analysisGenerating={analysisGenerating}
              llmConfigured={llmConfigured}
            />
          )}

          {/* Compact 错因打标 Bar (when active question is in unitWrongs) */}
          {activeWrong && onToggleErrorTag && (
            <div className="rounded-xl border border-rose-200/80 bg-[var(--wrong-soft)]/45 p-3 text-xs">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1 font-bold text-[var(--wrong)]">
                  <Tag className="h-3.5 w-3.5" />
                  <span>错因打标（点击即存）</span>
                </span>
                <span className="text-[10px] text-[var(--ink-muted)]">
                  已选 {activeWrong.errorTags.length} 项
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {READING_ERROR_TAGS.map((tag) => {
                  const selected = activeWrong.errorTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onToggleErrorTag(activeQuestion.id, tag)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                        selected
                          ? "border-[var(--wrong)] bg-[var(--wrong)] font-semibold text-white shadow-xs"
                          : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: 通关脉络 */}
      {activeTab === "strategy" && (
        <div className="space-y-3.5 text-xs">
          {analysis ? (
            <>
              {/* 文章逐段地图 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--ink)]">
                    文章逐段地图（点击定位左侧段落）
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    共 {analysis.passageMap.length} 段
                  </span>
                </div>
                {analysis.passageMap.length > 0 ? (
                  <div className="space-y-2">
                    {analysis.passageMap.map((item, idx) => {
                      const matchedP = paragraphLookup.get(item.paragraphId);
                      const label =
                        item.paragraphLabel ||
                        matchedP?.label ||
                        `第 ${idx + 1} 段`;
                      return (
                        <button
                          key={item.paragraphId}
                          type="button"
                          onClick={() => onLocateParagraph(item.paragraphId)}
                          className="group w-full space-y-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3 text-left transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/25"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--ink)] ring-1 ring-[var(--paper-border)] group-hover:text-[var(--accent)]">
                                <MapPin className="h-3 w-3 text-[var(--accent)]" />
                                <span>{label}</span>
                              </span>
                              {item.toneShift && (
                                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                  {item.toneShift}
                                </span>
                              )}
                              <PolarityBadge polarity={item.polarity} />
                            </div>
                            <span className="text-[10px] text-[var(--ink-muted)] group-hover:text-[var(--accent)]">
                              点击定位 →
                            </span>
                          </div>
                          <p className="leading-relaxed text-[var(--ink)]">
                            {item.mainIdea}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-center text-[var(--ink-muted)]">
                    暂无逐段地图数据
                  </div>
                )}
              </div>

              {/* 题区划分 */}
              {analysis.questionZones.length > 0 && (
                <div className="space-y-2">
                  <div className="font-bold text-[var(--ink)]">题区划分</div>
                  <div className="grid gap-2">
                    {analysis.questionZones.map((zone, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-bold text-[var(--accent)]">
                            {zone.questionRange}
                          </span>
                          <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                            对应：{zone.paragraphHint}
                          </span>
                        </div>
                        {zone.focus && (
                          <p className="mt-1.5 leading-relaxed text-[var(--ink-muted)]">
                            {zone.focus}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 本篇核心防坑提醒 */}
              {analysis.corePitfalls.length > 0 && (
                <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                  <div className="flex items-center gap-1.5 font-bold text-amber-950">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    <span>本篇核心防坑提醒</span>
                  </div>
                  <ul className="space-y-1.5 text-amber-950">
                    {analysis.corePitfalls.map((pitfall, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 leading-relaxed"
                      >
                        <span className="mt-0.5 font-mono text-[11px] font-bold text-amber-700">
                          {idx + 1}.
                        </span>
                        <span>{pitfall}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            renderGenerateCTA(
              "生成后将解锁本篇逐段主旨地图（支持点击定位）、题区对应表与高频设坑预警。"
            )
          )}
        </div>
      )}

      {/* TAB 4: 防坑专题 (0 LLM Cost Static Knowledge Base) */}
      {activeTab === "methods" && (
        <div className="space-y-3">
          <div className="rounded-lg bg-[var(--paper-subtle)]/70 px-3 py-2 text-[11px] text-[var(--ink-muted)]">
            已结合本篇题型与错因自动匹配 {matchedMethods.length}{" "}
            项四级阅读防坑专题（本地知识库，零模型消耗）。
          </div>
          {matchedMethods.map((topic) => (
            <article
              key={topic.id}
              className={`space-y-2.5 rounded-xl border p-3.5 text-xs ${
                topic.isMatched
                  ? "border-[var(--accent)]/45 bg-[var(--accent-soft)]/25 shadow-xs"
                  : "border-[var(--paper-border)] bg-[var(--paper-bg)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[var(--ink)]">{topic.title}</div>
                {topic.isMatched && (
                  <span className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[10px] font-bold text-white">
                    本篇命中 · 已置顶
                  </span>
                )}
              </div>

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

              {topic.signalWords.length > 0 && (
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
              )}

              {topic.commonTraps.length > 0 && (
                <div className="rounded-lg bg-rose-50/80 px-2.5 py-2 text-[11px] text-rose-900">
                  <span className="font-semibold">常见设坑：</span>
                  {topic.commonTraps.join("；")}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
