"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  History,
  Loader2,
  MapPin,
  Pin,
  RefreshCw,
  Sparkles,
  Star,
  Tag,
  XCircle,
} from "lucide-react";
import type { UnitAttemptRecord } from "./ListeningAnalysisPanel";
import { TokenizedText } from "./TokenizedText";
import type {
  ReadingPolarity,
  ReadingQuestionAnalysis,
  ReadingSentenceAnatomy,
  ReadingUnitAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import { READING_ERROR_TAGS } from "@/lib/knowledge/reading-error-tags";
import { matchReadingMethods } from "@/lib/knowledge/reading-methods";
import type {
  ObjectiveQuestion,
  Paragraph,
  ReadingUnit,
  Sentence,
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
  // Block 3 (Options Breakdown) defaults to collapsed so students practice pre-prediction first
  const [showOptionsBreakdown, setShowOptionsBreakdown] = useState(false);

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

  // Reset Block 3 collapsed state when switching questions or units
  useEffect(() => {
    setShowOptionsBreakdown(false);
  }, [selectedQId, unit.id]);

  // Fast lookups for sentences, paragraphs, and anatomy
  const { sentenceLookup, paragraphLookup } = useMemo(() => {
    const sMap = new Map<
      string,
      { sentence: Sentence; paragraph: Paragraph; paragraphIdx: number }
    >();
    const pMap = new Map<string, Paragraph>();
    unit.paragraphs.forEach((p, pIdx) => {
      pMap.set(p.id, p);
      p.sentences.forEach((s) => {
        sMap.set(s.id, { sentence: s, paragraph: p, paragraphIdx: pIdx });
      });
    });
    return { sentenceLookup: sMap, paragraphLookup: pMap };
  }, [unit.paragraphs]);

  const anatomyBySentenceId = useMemo(() => {
    const map = new Map<string, ReadingSentenceAnatomy>();
    for (const item of analysis?.sentenceAnatomy ?? []) {
      map.set(item.sentenceId, item);
    }
    return map;
  }, [analysis]);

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

  // Effective evidence sentence IDs (AI overrides static fallback; for banked_cloze fallback to {{N}} sentence)
  const effectiveEvidenceIds = useMemo(() => {
    if (!activeQuestion) return [] as string[];
    const aiIds = activeQAnalysis?.evidenceSentenceIds ?? [];
    if (aiIds.length > 0) return aiIds;
    const staticIds = activeQuestion.evidenceSentenceIds ?? [];
    if (staticIds.length > 0) return staticIds;
    if (unit.type === "banked_cloze") {
      const token = `{{${activeQuestion.number}}}`;
      for (const p of unit.paragraphs) {
        const hit = p.sentences.find((s) => s.en.includes(token));
        if (hit) return [hit.id];
      }
    }
    return [] as string[];
  }, [activeQuestion, activeQAnalysis, unit.type, unit.paragraphs]);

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
    if (effectiveEvidenceIds[0]) {
      return sentenceLookup.get(effectiveEvidenceIds[0])?.sentence ?? null;
    }
    return null;
  }, [
    unit.type,
    unit.paragraphs,
    activeQuestion,
    effectiveEvidenceIds,
    sentenceLookup,
  ]);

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

  // Tab 4: Static methodology topics matched against AI trap tags + user wrong tags
  const matchedMethods = useMemo(() => {
    const hitTags: string[] = [];
    if (analysis) {
      for (const q of analysis.questions) {
        hitTags.push(...q.trapTags);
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

  const renderSentenceAnatomyCard = (sid: string) => {
    const anatomy = anatomyBySentenceId.get(sid);
    const lookup = sentenceLookup.get(sid);
    const sentenceText = lookup?.sentence.en;
    const sentenceZh =
      analysis?.sentenceTranslations?.[sid] || lookup?.sentence.zh;
    const pLabel =
      lookup?.paragraph.label ||
      (lookup ? `P${lookup.paragraphIdx + 1}` : undefined);

    if (!anatomy && !sentenceText) return null;

    return (
      <div
        key={sid}
        className="space-y-2 rounded-xl border border-[var(--paper-border)] bg-white p-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {pLabel && (
              <span className="rounded bg-[var(--paper-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--ink)]">
                {pLabel} 段
              </span>
            )}
            {anatomy && (
              <PolarityBadge
                polarity={anatomy.polarity}
                note={anatomy.polarityNote}
              />
            )}
          </div>
          {onPinSentence && (
            <button
              type="button"
              onClick={() => onPinSentence(sid)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              title="钉住此句到参考栏"
            >
              <Pin className="h-3 w-3" />
              <span>📌 钉住</span>
            </button>
          )}
        </div>

        {sentenceText && (
          <p className="font-reading rounded-lg bg-[var(--paper-bg)] px-2.5 py-2 text-[13px] leading-relaxed text-[var(--ink)]">
            <TokenizedText
              text={
                unit.type === "banked_cloze"
                  ? sentenceText.replace(/\{\{(\d+)\}\}/g, "[$1 ____]")
                  : sentenceText
              }
              allowWordLookup={allowWordLookup}
              onWordClick={onWordClick}
            />
          </p>
        )}

        {anatomy && (
          <>
            {(anatomy.subject || anatomy.predicate || anatomy.object) && (
              <div className="grid gap-1.5 sm:grid-cols-3">
                {anatomy.subject && (
                  <div className="rounded-lg border border-sky-200/80 bg-sky-50/70 px-2.5 py-1.5">
                    <div className="text-[10px] font-bold text-sky-800">
                      主语 S
                    </div>
                    <div className="font-reading mt-0.5 text-xs font-medium text-[var(--ink)]">
                      {anatomy.subject}
                    </div>
                  </div>
                )}
                {anatomy.predicate && (
                  <div className="rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)]/70 px-2.5 py-1.5">
                    <div className="text-[10px] font-bold text-[var(--accent)]">
                      核心谓语 V
                    </div>
                    <div className="font-reading mt-0.5 text-xs font-medium text-[var(--ink)]">
                      {anatomy.predicate}
                    </div>
                  </div>
                )}
                {anatomy.object && (
                  <div className="rounded-lg border border-emerald-200/80 bg-[var(--correct-soft)]/70 px-2.5 py-1.5">
                    <div className="text-[10px] font-bold text-[var(--correct)]">
                      宾语/表语 O
                    </div>
                    <div className="font-reading mt-0.5 text-xs font-medium text-[var(--ink)]">
                      {anatomy.object}
                    </div>
                  </div>
                )}
              </div>
            )}

            {anatomy.turnWords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-amber-900">
                  转折/否定信号：
                </span>
                {anatomy.turnWords.map((tw, i) => (
                  <span
                    key={`${tw}-${i}`}
                    className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-900"
                  >
                    {tw}
                  </span>
                ))}
              </div>
            )}

            {anatomy.modifiers.length > 0 && (
              <div className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                <span className="font-semibold text-[var(--ink)]">
                  可先跳读修饰：
                </span>
                {anatomy.modifiers.join(" / ")}
              </div>
            )}

            {anatomy.backboneZh && (
              <div className="rounded-lg bg-[var(--paper-subtle)]/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
                <span className="font-semibold text-[var(--accent)]">
                  主干直译：
                </span>
                {anatomy.backboneZh}
              </div>
            )}

            {!anatomy.backboneZh && sentenceZh && (
              <div className="rounded-lg bg-[var(--paper-subtle)]/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {sentenceZh}
              </div>
            )}

            {anatomy.referents.length > 0 && (
              <div className="space-y-1 rounded-lg border border-violet-200/80 bg-violet-50/50 p-2">
                <div className="text-[10px] font-bold text-violet-900">
                  空壳主语 / 代词指代回溯
                </div>
                {anatomy.referents.map((ref, idx) => (
                  <div
                    key={`${ref.pronoun}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center gap-1 text-[var(--ink)]">
                      <span className="font-reading rounded bg-white px-1.5 py-0.5 font-bold text-violet-800 ring-1 ring-violet-200">
                        {ref.pronoun}
                      </span>
                      <ArrowRight className="h-3 w-3 text-violet-500" />
                      <span>{ref.refersTo}</span>
                    </div>
                    {ref.targetSentenceId && (
                      <button
                        type="button"
                        onClick={() =>
                          onLocateAndDissect([ref.targetSentenceId!])
                        }
                        className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 ring-1 ring-violet-200 hover:bg-violet-100"
                      >
                        <Crosshair className="h-2.5 w-2.5" />
                        <span>定位前指句</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {!anatomy && sentenceZh && (
          <div className="rounded-lg bg-[var(--paper-subtle)]/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {sentenceZh}
          </div>
        )}
      </div>
    );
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

          {/* 错因打标 Bar (only when active question is in unitWrongs and onToggleErrorTag is provided) */}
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

          {/* Loading State */}
          {analysisLoading && !analysis ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-8 text-xs text-[var(--ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>正在读取本篇阅读精析缓存...</span>
            </div>
          ) : activeQAnalysis ? (
            /* Differentiated Layout by unit.type */
            unit.type === "careful_reading" ? (
              <div className="space-y-3">
                {/* Block 1 · 审题与定位 */}
                <div className="space-y-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">
                      Block 1 · 审题与定位
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeQAnalysis.questionType && (
                        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                          {activeQAnalysis.questionType}
                        </span>
                      )}
                      {activeQAnalysis.paragraphRange && (
                        <span className="rounded-full border border-[var(--paper-border)] bg-white px-2 py-0.5 text-[11px] font-medium text-[var(--ink)]">
                          {activeQAnalysis.paragraphRange}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-lg bg-white p-2.5 ring-1 ring-[var(--paper-border)]">
                    <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-[var(--accent-soft)] px-1 text-[11px] font-bold text-[var(--accent)]">
                      {activeQuestion.number}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      {activeQuestion.prompt ? (
                        <p className="font-reading text-[13px] font-semibold leading-relaxed text-[var(--ink)]">
                          <HighlightedStemText
                            text={activeQuestion.prompt}
                            keywords={activeQAnalysis.stemKeywords}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        </p>
                      ) : (
                        <p className="text-[var(--ink-muted)]">
                          第 {activeQuestion.number} 题
                        </p>
                      )}
                      {activeQuestion.promptZh && (
                        <p className="text-[11px] text-[var(--ink-muted)]">
                          {activeQuestion.promptZh}
                        </p>
                      )}
                    </div>
                  </div>

                  {activeQAnalysis.stemKeywords.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
                        题干定位词：
                      </span>
                      {activeQAnalysis.stemKeywords.map((kw, i) => (
                        <span
                          key={`${kw}-${i}`}
                          className="rounded-md bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-950"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={effectiveEvidenceIds.length === 0}
                      onClick={() => onLocateAndDissect(effectiveEvidenceIds)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-40"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      <span>定位并扒骨</span>
                    </button>
                    {onPinSentence && effectiveEvidenceIds[0] && (
                      <button
                        type="button"
                        onClick={() => onPinSentence(effectiveEvidenceIds[0])}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Pin className="h-3.5 w-3.5" />
                        <span>📌 钉住</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Block 2 · 定位句扒骨与预判 */}
                <div className="space-y-2.5 rounded-xl border border-amber-200/80 bg-amber-50/35 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">
                      Block 2 · 定位句扒骨与预判
                    </span>
                    <span className="text-[10px] text-[var(--ink-muted)]">
                      先抓主谓宾与极性，再看选项
                    </span>
                  </div>

                  {effectiveEvidenceIds.length > 0 ? (
                    <div className="space-y-2">
                      {effectiveEvidenceIds.map((sid) =>
                        renderSentenceAnatomyCard(sid)
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-[var(--paper-border)] bg-white px-3 py-2 text-[11px] text-[var(--ink-muted)]">
                      暂未标注精确证据句编号，可结合下方预判与段落提示回看原文。
                    </div>
                  )}

                  {activeQAnalysis.prePrediction && (
                    <div className="rounded-xl border-2 border-[var(--accent)]/50 bg-[var(--accent-soft)]/80 px-3 py-2.5 text-xs leading-relaxed text-[var(--ink)] shadow-xs">
                      <div className="mb-0.5 text-[11px] font-bold text-[var(--accent)]">
                        🎯 看选项前预判答案
                      </div>
                      <p className="font-medium">
                        {activeQAnalysis.prePrediction}
                      </p>
                    </div>
                  )}
                </div>

                {/* Block 3 · 选项排雷 (Default Collapsed) */}
                <div className="space-y-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowOptionsBreakdown((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/40 bg-white px-3 py-2.5 text-left font-bold text-[var(--accent)] shadow-xs transition hover:bg-[var(--accent-soft)]/40"
                  >
                    <span>
                      {showOptionsBreakdown
                        ? "收起选项排雷"
                        : "展开选项排雷（先看预判再对照）"}
                    </span>
                    {showOptionsBreakdown ? (
                      <ChevronUp className="h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    )}
                  </button>

                  {showOptionsBreakdown && (
                    <div className="space-y-3 pt-1">
                      {/* Correct Option Card */}
                      <div className="space-y-2 rounded-xl border border-emerald-200 bg-white p-3">
                        <div className="flex items-center gap-1.5 font-bold text-[var(--correct)]">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>
                            正确选项 {activeQAnalysis.correctKey} · 同义改写对照
                          </span>
                        </div>

                        {(() => {
                          const correctOpt = activeQuestion.options?.find(
                            (o) =>
                              o.key.toUpperCase() ===
                              activeQAnalysis.correctKey.toUpperCase()
                          );
                          return correctOpt ? (
                            <p className="font-reading rounded-lg bg-[var(--correct-soft)]/50 px-2.5 py-1.5 text-[13px] leading-relaxed text-[var(--ink)]">
                              <TokenizedText
                                text={correctOpt.text}
                                allowWordLookup={allowWordLookup}
                                onWordClick={onWordClick}
                              />
                            </p>
                          ) : null;
                        })()}

                        {activeQAnalysis.synonymPairs.length > 0 && (
                          <div className="space-y-1.5">
                            {activeQAnalysis.synonymPairs.map((pair, i) => (
                              <div
                                key={i}
                                className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200/70 bg-[var(--correct-soft)]/40 px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="font-reading font-medium text-[var(--ink)]">
                                  {pair.passagePhrase}
                                </span>
                                <span className="font-bold text-[var(--correct)]">
                                  ↔
                                </span>
                                <span className="font-reading font-semibold text-[var(--correct)]">
                                  {pair.optionPhrase}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {activeQAnalysis.correctReasoning && (
                          <p className="leading-relaxed text-[var(--ink-muted)]">
                            {activeQAnalysis.correctReasoning}
                          </p>
                        )}
                      </div>

                      {/* Distractors */}
                      {activeQAnalysis.distractors.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--wrong)]">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>干扰项排雷</span>
                          </div>
                          {activeQAnalysis.distractors.map((dist) => {
                            const optObj = activeQuestion.options?.find(
                              (o) =>
                                o.key.toUpperCase() === dist.key.toUpperCase()
                            );
                            return (
                              <div
                                key={dist.key}
                                className="space-y-1.5 rounded-xl border border-rose-200/80 bg-white p-3"
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--wrong-soft)] text-[11px] font-bold text-[var(--wrong)]">
                                    {dist.key}
                                  </span>
                                  {dist.isOriginalWordTrap && (
                                    <span className="rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                                      原词诱饵
                                    </span>
                                  )}
                                  {dist.trapLabel &&
                                    (!dist.isOriginalWordTrap ||
                                      dist.trapLabel !== "原词诱饵") && (
                                      <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-[var(--wrong)]">
                                        {dist.trapLabel}
                                      </span>
                                    )}
                                </div>
                                {optObj && (
                                  <p className="font-reading text-[12px] leading-relaxed text-[var(--ink-muted)]">
                                    <TokenizedText
                                      text={optObj.text}
                                      allowWordLookup={allowWordLookup}
                                      onWordClick={onWordClick}
                                    />
                                  </p>
                                )}
                                <p className="leading-relaxed text-[var(--ink)]">
                                  {dist.reason}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : unit.type === "long_reading" ? (
              /* Layout B: long_reading (长篇阅读匹配) */
              <div className="space-y-3">
                {/* 题干定位词 & 段落直达 */}
                <div className="space-y-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">
                      题干定位词 → 段落匹配
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                        {activeQAnalysis.questionType || "段落信息匹配"}
                      </span>
                      <span className="rounded-full bg-[var(--correct-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--correct)]">
                        命中 {activeQAnalysis.correctKey} 段
                      </span>
                    </div>
                  </div>

                  {activeQuestion.prompt && (
                    <div className="rounded-lg bg-white p-2.5 ring-1 ring-[var(--paper-border)]">
                      <p className="font-reading text-[13px] font-semibold leading-relaxed text-[var(--ink)]">
                        <HighlightedStemText
                          text={activeQuestion.prompt}
                          keywords={activeQAnalysis.stemKeywords}
                          allowWordLookup={allowWordLookup}
                          onWordClick={onWordClick}
                        />
                      </p>
                    </div>
                  )}

                  {activeQAnalysis.stemKeywords.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
                        核心定位词：
                      </span>
                      {activeQAnalysis.stemKeywords.map((kw, i) => (
                        <span
                          key={`${kw}-${i}`}
                          className="rounded-md bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-950"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={
                        !matchedLongParagraph &&
                        effectiveEvidenceIds.length === 0
                      }
                      onClick={() => {
                        if (matchedLongParagraph) {
                          onLocateParagraph(matchedLongParagraph.id);
                        }
                        if (effectiveEvidenceIds.length > 0) {
                          onLocateAndDissect(effectiveEvidenceIds);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-40"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      <span>跳至该段并定位</span>
                    </button>

                    {onPinSentence &&
                      (effectiveEvidenceIds[0] ||
                        matchedLongParagraph?.sentences[0]?.id) && (
                        <button
                          type="button"
                          onClick={() =>
                            onPinSentence(
                              effectiveEvidenceIds[0] ??
                                matchedLongParagraph!.sentences[0].id
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <Pin className="h-3.5 w-3.5" />
                          <span>📌 钉住</span>
                        </button>
                      )}
                  </div>
                </div>

                {/* 预判与定位句拆解 */}
                {(activeQAnalysis.prePrediction ||
                  effectiveEvidenceIds.length > 0) && (
                  <div className="space-y-2.5 rounded-xl border border-amber-200/80 bg-amber-50/35 p-3.5 text-xs">
                    {activeQAnalysis.prePrediction && (
                      <div className="rounded-lg border-l-2 border-[var(--accent)] bg-[var(--accent-soft)]/70 px-3 py-2 text-xs leading-relaxed text-[var(--ink)]">
                        <strong className="text-[var(--accent)]">
                          匹配预判：
                        </strong>
                        {activeQAnalysis.prePrediction}
                      </div>
                    )}
                    {effectiveEvidenceIds.map((sid) =>
                      renderSentenceAnatomyCard(sid)
                    )}
                  </div>
                )}

                {/* 原文与题干同义替换对 + 匹配推理 */}
                <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-white p-3.5 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-[var(--correct)]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>原文 ↔ 题干同义替换与推理</span>
                  </div>
                  {activeQAnalysis.synonymPairs.length > 0 && (
                    <div className="space-y-1.5">
                      {activeQAnalysis.synonymPairs.map((pair, i) => (
                        <div
                          key={i}
                          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200/70 bg-[var(--correct-soft)]/45 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="font-reading font-medium text-[var(--ink)]">
                            {pair.passagePhrase}
                          </span>
                          <span className="font-bold text-[var(--correct)]">
                            ↔
                          </span>
                          <span className="font-reading font-semibold text-[var(--correct)]">
                            {pair.optionPhrase}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {activeQAnalysis.correctReasoning && (
                    <p className="leading-relaxed text-[var(--ink-muted)]">
                      {activeQAnalysis.correctReasoning}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              /* Layout C: banked_cloze (选词填空) */
              <div className="space-y-3">
                {/* 空格所在句主干缺口 */}
                <div className="space-y-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">
                      空格所在句主干缺口
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeQAnalysis.questionType && (
                        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                          {activeQAnalysis.questionType}
                        </span>
                      )}
                      {activeQAnalysis.paragraphRange && (
                        <span className="rounded-full border border-[var(--paper-border)] bg-white px-2 py-0.5 text-[11px] font-medium text-[var(--ink)]">
                          {activeQAnalysis.paragraphRange}
                        </span>
                      )}
                    </div>
                  </div>

                  {bankedClozeSentence && (
                    <p className="font-reading rounded-lg bg-white p-2.5 text-[13px] leading-relaxed text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                      <ClozeSentencePreview
                        text={bankedClozeSentence.en}
                        activeNumber={activeQuestion.number}
                        allowWordLookup={allowWordLookup}
                        onWordClick={onWordClick}
                      />
                    </p>
                  )}

                  {activeQAnalysis.clozeGap && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-2">
                        <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                          所需词性
                        </div>
                        <div className="mt-0.5 font-bold text-[var(--accent)]">
                          {activeQAnalysis.clozeGap.requiredPos || "待判定"}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-2">
                        <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                          句法成分
                        </div>
                        <div className="mt-0.5 font-medium text-[var(--ink)]">
                          {activeQAnalysis.clozeGap.syntaxRole || "结合主干判断"}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-2">
                        <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                          语境极性
                        </div>
                        <div className="mt-1">
                          <PolarityBadge
                            polarity={activeQAnalysis.clozeGap.contextPolarity}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={effectiveEvidenceIds.length === 0}
                      onClick={() => onLocateAndDissect(effectiveEvidenceIds)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-40"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      <span>定位空格所在句并扒骨</span>
                    </button>
                    {onPinSentence && effectiveEvidenceIds[0] && (
                      <button
                        type="button"
                        onClick={() => onPinSentence(effectiveEvidenceIds[0])}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Pin className="h-3.5 w-3.5" />
                        <span>📌 钉住</span>
                      </button>
                    )}
                  </div>

                  {effectiveEvidenceIds.some((sid) =>
                    anatomyBySentenceId.has(sid)
                  ) && (
                    <div className="space-y-2 pt-1">
                      {effectiveEvidenceIds
                        .filter((sid) => anatomyBySentenceId.has(sid))
                        .map((sid) => renderSentenceAnatomyCard(sid))}
                    </div>
                  )}

                  {activeQAnalysis.prePrediction && (
                    <div className="rounded-lg border-l-2 border-[var(--accent)] bg-[var(--accent-soft)]/70 px-3 py-2 text-xs leading-relaxed text-[var(--ink)]">
                      <strong className="text-[var(--accent)]">
                        语境预判：
                      </strong>
                      {activeQAnalysis.prePrediction}
                    </div>
                  )}
                </div>

                {/* 标准答案词条 */}
                <div className="space-y-2 rounded-xl border border-emerald-200 bg-white p-3.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[var(--correct)]" />
                    <span className="font-bold text-[var(--correct)]">
                      标准答案：
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--correct-soft)] px-2.5 py-0.5 font-mono text-xs font-bold text-[var(--correct)]">
                      <span>{activeQAnalysis.correctKey}</span>
                      {wordBankMap.get(
                        activeQAnalysis.correctKey.toUpperCase()
                      ) && (
                        <span className="font-reading">
                          ·{" "}
                          {wordBankMap.get(
                            activeQAnalysis.correctKey.toUpperCase()
                          )}
                        </span>
                      )}
                    </span>
                  </div>
                  {activeQAnalysis.correctReasoning && (
                    <p className="leading-relaxed text-[var(--ink-muted)]">
                      {activeQAnalysis.correctReasoning}
                    </p>
                  )}
                </div>

                {/* 同词性备选词排雷表 */}
                {activeQAnalysis.clozeGap &&
                  activeQAnalysis.clozeGap.samePosCandidates.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
                      <div className="font-bold text-[var(--ink)]">
                        同词性备选词排雷表
                      </div>
                      <div className="space-y-1.5">
                        {activeQAnalysis.clozeGap.samePosCandidates.map(
                          (cand) => {
                            const isWinner =
                              cand.key.toUpperCase() ===
                              activeQAnalysis.correctKey.toUpperCase();
                            return (
                              <div
                                key={`${cand.key}-${cand.word}`}
                                className={`rounded-xl border px-3 py-2 ${
                                  isWinner
                                    ? "border-emerald-300 bg-[var(--correct-soft)]/60"
                                    : "border-[var(--paper-border)] bg-white"
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                                        isWinner
                                          ? "bg-[var(--correct)] text-white"
                                          : "bg-[var(--paper-subtle)] text-[var(--ink)]"
                                      }`}
                                    >
                                      {cand.key}
                                    </span>
                                    <span className="font-reading text-[13px] font-bold text-[var(--ink)]">
                                      {cand.word}
                                    </span>
                                    {cand.pos && (
                                      <span className="rounded bg-[var(--paper-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                                        {cand.pos}
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      isWinner
                                        ? "bg-[var(--correct)] text-white"
                                        : "bg-[var(--wrong-soft)] text-[var(--wrong)]"
                                    }`}
                                  >
                                    {isWinner ? "✓ 最佳匹配" : "✗ 排除"}
                                  </span>
                                </div>
                                <p className="mt-1 leading-relaxed text-[var(--ink-muted)]">
                                  {cand.verdict}
                                </p>
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  )}
              </div>
            )
          ) : (
            /* Fallback when analysis is null or question analysis not yet generated */
            <div className="space-y-3">
              <div className="space-y-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[var(--ink)]">
                    第 {activeQuestion.number} 题 · 基础定位与解析
                  </span>
                  <span className="rounded-full bg-[var(--correct-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--correct)]">
                    参考答案：{activeQuestion.answer}
                    {unit.type === "banked_cloze" &&
                    wordBankMap.get(activeQuestion.answer.toUpperCase())
                      ? ` · ${wordBankMap.get(activeQuestion.answer.toUpperCase())}`
                      : ""}
                  </span>
                </div>

                {activeQuestion.prompt && (
                  <p className="font-reading rounded-lg bg-white p-2.5 text-[13px] leading-relaxed text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    <TokenizedText
                      text={activeQuestion.prompt}
                      allowWordLookup={allowWordLookup}
                      onWordClick={onWordClick}
                    />
                  </p>
                )}

                {bankedClozeSentence && (
                  <p className="font-reading rounded-lg bg-white p-2.5 text-[13px] leading-relaxed text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    <ClozeSentencePreview
                      text={bankedClozeSentence.en}
                      activeNumber={activeQuestion.number}
                      allowWordLookup={allowWordLookup}
                      onWordClick={onWordClick}
                    />
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {effectiveEvidenceIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onLocateAndDissect(effectiveEvidenceIds)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      <span>定位证据句</span>
                    </button>
                  )}
                  {matchedLongParagraph && (
                    <button
                      type="button"
                      onClick={() => onLocateParagraph(matchedLongParagraph.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      <span>跳至 {activeQuestion.answer} 段</span>
                    </button>
                  )}
                  {onPinSentence && effectiveEvidenceIds[0] && (
                    <button
                      type="button"
                      onClick={() => onPinSentence(effectiveEvidenceIds[0])}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Pin className="h-3.5 w-3.5" />
                      <span>📌 钉住</span>
                    </button>
                  )}
                </div>

                {activeQuestion.explanation && (
                  <p className="rounded-lg bg-white p-3 leading-relaxed text-[var(--ink)] ring-1 ring-[var(--paper-border)]">
                    <strong className="text-[var(--accent)]">基础解析：</strong>
                    {activeQuestion.explanation}
                  </p>
                )}
              </div>

              {renderGenerateCTA(
                "整篇阅读仅需调用 1 次模型并永久缓存至本地，一次性解锁长难句主干扒骨、极性指代、预判与原词诱饵排雷。"
              )}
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
                      <li key={idx} className="flex items-start gap-2 leading-relaxed">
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
            已结合本篇题型与错因自动匹配 {matchedMethods.length} 项四级阅读防坑专题（本地知识库，零模型消耗）。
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
