"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Link2,
  Loader2,
  MapPin,
  Pin,
  Scissors,
  ShieldAlert,
  Sparkles,
  Target,
  XCircle,
} from "lucide-react";
import { TokenizedText } from "./TokenizedText";
import type {
  ReadingOptionPolarity,
  ReadingPolarity,
  ReadingQuestionAnalysis,
} from "@/lib/ai/reading-analysis-schema";
import type {
  ObjectiveQuestion,
  Paragraph,
  ReadingUnit,
  Sentence,
} from "@/lib/schema/paper";

export interface CoachReviewCardProps {
  unit: ReadingUnit;
  question: ObjectiveQuestion;
  questionAnalysis?: ReadingQuestionAnalysis | null;
  userAnswer?: string; // undefined in pure analysis mode; e.g. "B" when reviewing a user's attempt
  allowWordLookup: boolean;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onLocateAndDissect: (sentenceIds: string[]) => void;
  onLocateParagraph?: (paragraphId: string) => void;
  onPinSentence?: (sentenceId: string) => void;
  onGenerateAnalysis?: () => void;
  analysisGenerating?: boolean;
  llmConfigured?: boolean;
  compact?: boolean;
}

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

const CONTEXT_POLARITY_META: Record<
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

function OptionPolarityBadge({ polarity }: { polarity: ReadingOptionPolarity }) {
  const meta = OPTION_POLARITY_META[polarity] ?? OPTION_POLARITY_META.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
    >
      <span aria-hidden="true">{meta.emoji}</span>
      <span>{meta.label}</span>
    </span>
  );
}

function ContextPolarityBadge({ polarity }: { polarity: ReadingPolarity }) {
  const meta = CONTEXT_POLARITY_META[polarity] ?? CONTEXT_POLARITY_META.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      <span>{meta.label}</span>
    </span>
  );
}

function getSignalCalloutStyle(summary: string): string {
  if (summary.includes("🔴")) {
    return "border-rose-300 bg-rose-50/90 text-rose-950";
  }
  if (summary.includes("🟢")) {
    return "border-emerald-300 bg-emerald-50/90 text-emerald-950";
  }
  if (summary.includes("🟡")) {
    return "border-amber-300 bg-amber-50/90 text-amber-950";
  }
  return "border-[var(--accent)]/35 bg-[var(--accent-soft)]/70 text-[var(--ink)]";
}

interface NormalizedDistractor {
  key: string;
  polarity?: ReadingOptionPolarity;
  trapTags: string[];
  whyPickedPsych: string;
  oneLineKill: string;
}

export function CoachReviewCard({
  unit,
  question,
  questionAnalysis,
  userAnswer,
  allowWordLookup,
  onWordClick,
  onLocateAndDissect,
  onLocateParagraph,
  onPinSentence,
  onGenerateAnalysis,
  analysisGenerating = false,
  llmConfigured = true,
  compact = false,
}: CoachReviewCardProps): React.JSX.Element {
  const [expandedPsychKeys, setExpandedPsychKeys] = useState<
    Record<string, boolean>
  >({});

  const picked = userAnswer?.trim().toUpperCase() || "";
  const correct = (
    questionAnalysis?.correctKey ||
    question.answer ||
    ""
  )
    .trim()
    .toUpperCase();

  const isWrong = Boolean(picked && picked !== correct);
  const isCorrect = Boolean(picked && picked === correct);

  const { sentenceLookup } = useMemo(() => {
    const map = new Map<
      string,
      { sentence: Sentence; paragraph: Paragraph; paragraphIdx: number }
    >();
    unit.paragraphs.forEach((p, paragraphIdx) => {
      p.sentences.forEach((s) => {
        map.set(s.id, { sentence: s, paragraph: p, paragraphIdx });
      });
    });
    return { sentenceLookup: map };
  }, [unit.paragraphs]);

  const wordBankMap = useMemo(() => {
    const map = new Map<string, string>();
    if (unit.type === "banked_cloze") {
      for (const opt of unit.wordBank) {
        map.set(opt.key.toUpperCase(), opt.text);
      }
    }
    return map;
  }, [unit]);

  const effectiveEvidenceIds = useMemo(() => {
    const aiIds = questionAnalysis?.evidenceSentenceIds ?? [];
    if (aiIds.length > 0) return aiIds;
    const staticIds = question.evidenceSentenceIds ?? [];
    if (staticIds.length > 0) return staticIds;
    if (unit.type === "banked_cloze") {
      const token = `{{${question.number}}}`;
      for (const p of unit.paragraphs) {
        const hit = p.sentences.find((s) => s.en.includes(token));
        if (hit) return [hit.id];
      }
    }
    return [] as string[];
  }, [questionAnalysis, question, unit.type, unit.paragraphs]);

  const matchedLongParagraph = useMemo(() => {
    if (unit.type !== "long_reading" || !correct) return null;
    return (
      unit.paragraphs.find(
        (p) =>
          p.label?.toUpperCase() === correct || p.id.toUpperCase() === correct
      ) ?? null
    );
  }, [unit.type, unit.paragraphs, correct]);

  // Normalize distractors (prefer v2 optionsAnalysis, fallback to v1 distractors)
  const normalizedDistractors = useMemo<NormalizedDistractor[]>(() => {
    if (!questionAnalysis) return [];
    if (questionAnalysis.optionsAnalysis.length > 0) {
      return questionAnalysis.optionsAnalysis
        .filter((o) => !o.isCorrect && o.label.trim().toUpperCase() !== correct)
        .map((o) => ({
          key: o.label.trim().toUpperCase(),
          polarity: o.polarity,
          trapTags: o.trapTags ?? [],
          whyPickedPsych: o.whyPickedPsych || "",
          oneLineKill: o.oneLineKill || "",
        }));
    }
    return questionAnalysis.distractors
      .filter((d) => d.key.trim().toUpperCase() !== correct)
      .map((d) => {
        const tags: string[] = [];
        if (d.isOriginalWordTrap) tags.push("原词诱饵");
        if (d.trapLabel && d.trapLabel !== "原词诱饵") {
          tags.push(d.trapLabel);
        }
        return {
          key: d.key.trim().toUpperCase(),
          trapTags: tags,
          whyPickedPsych: d.reason,
          oneLineKill: d.reason,
        };
      });
  }, [questionAnalysis, correct]);

  const pickedDistractor = useMemo(() => {
    if (!isWrong) return null;
    return normalizedDistractors.find((d) => d.key === picked) ?? null;
  }, [isWrong, normalizedDistractors, picked]);

  const otherDistractors = useMemo(() => {
    if (!isWrong) return normalizedDistractors;
    return normalizedDistractors.filter((d) => d.key !== picked);
  }, [isWrong, normalizedDistractors, picked]);

  const pickedOptionObj = useMemo(() => {
    if (!isWrong) return null;
    return (
      question.options?.find((o) => o.key.trim().toUpperCase() === picked) ??
      null
    );
  }, [isWrong, question.options, picked]);

  const pickedClozeCandidate = useMemo(() => {
    if (!isWrong || unit.type !== "banked_cloze") return null;
    return (
      questionAnalysis?.clozeGap?.samePosCandidates?.find(
        (c) => c.key.trim().toUpperCase() === picked
      ) ?? null
    );
  }, [isWrong, unit.type, questionAnalysis, picked]);

  const pickedClozeWord = isWrong ? wordBankMap.get(picked) : undefined;
  const correctClozeWord = wordBankMap.get(correct);

  // Normalize paraphrase pairs (prefer v2 paraphrasePairs, fallback to v1 synonymPairs)
  const paraphrasePairs = useMemo(() => {
    if (!questionAnalysis) return [];
    if (questionAnalysis.paraphrasePairs.length > 0) {
      return questionAnalysis.paraphrasePairs;
    }
    return questionAnalysis.synonymPairs.map((s) => ({
      original: s.passagePhrase,
      optionText: s.optionPhrase,
      meaningZh: "",
    }));
  }, [questionAnalysis]);

  const evidencePreviews = useMemo(() => {
    return effectiveEvidenceIds
      .map((sid) => {
        const hit = sentenceLookup.get(sid);
        if (!hit) return null;
        const pLabel =
          hit.paragraph.label || `P${hit.paragraphIdx + 1}`;
        return {
          id: sid,
          pLabel,
          en:
            unit.type === "banked_cloze"
              ? hit.sentence.en.replace(/\{\{(\d+)\}\}/g, "[$1 ____]")
              : hit.sentence.en,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [effectiveEvidenceIds, sentenceLookup, unit.type]);

  const outerPadding = compact ? "p-3 space-y-2.5" : "p-3.5 space-y-3";
  const blockPadding = compact ? "p-2.5" : "p-3";

  const togglePsych = (key: string) => {
    setExpandedPsychKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div
      className={`rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] text-xs shadow-xs ${outerPadding}`}
    >
      {/* 1. Dynamic Targeted Review Header */}
      {isWrong ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-gradient-to-r from-rose-50 via-amber-50/80 to-rose-50 px-3 py-2.5">
          <div className="flex items-center gap-2 font-bold text-rose-900">
            <XCircle className="h-4 w-4 shrink-0 text-[var(--wrong)]" />
            <span>
              第 {question.number} 题：你选 {picked} → 正解 {correct}
            </span>
          </div>
          {questionAnalysis && (
            <div className="flex flex-wrap items-center gap-1.5">
              {questionAnalysis.questionType && (
                <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-rose-800 ring-1 ring-rose-200">
                  {questionAnalysis.questionType}
                </span>
              )}
              {questionAnalysis.paragraphRange && (
                <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-medium text-amber-900 ring-1 ring-amber-200">
                  {questionAnalysis.paragraphRange}
                </span>
              )}
            </div>
          )}
        </div>
      ) : isCorrect ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-[var(--correct-soft)] px-3 py-2.5">
          <div className="flex items-center gap-2 font-bold text-[var(--correct)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              第 {question.number} 题：答对了（正解 {correct}）· 教练速复盘
            </span>
          </div>
          {questionAnalysis && (
            <div className="flex flex-wrap items-center gap-1.5">
              {questionAnalysis.questionType && (
                <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                  {questionAnalysis.questionType}
                </span>
              )}
              {questionAnalysis.paragraphRange && (
                <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-medium text-emerald-900 ring-1 ring-emerald-200">
                  {questionAnalysis.paragraphRange}
                </span>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2">
          <div className="flex items-center gap-2 font-bold text-[var(--ink)]">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>
              第 {question.number} 题 · 教练复盘（正解 {correct}）
            </span>
          </div>
          {questionAnalysis && (
            <div className="flex flex-wrap items-center gap-1.5">
              {questionAnalysis.questionType && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                  {questionAnalysis.questionType}
                </span>
              )}
              {questionAnalysis.paragraphRange && (
                <span className="rounded-full border border-[var(--paper-border)] bg-white px-2 py-0.5 text-[10px] font-medium text-[var(--ink)]">
                  {questionAnalysis.paragraphRange}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Case A Pinned Block: 为什么选错 {picked}？ */}
      {isWrong &&
        (pickedDistractor || pickedClozeCandidate || pickedClozeWord) && (
          <div
            className={`space-y-2 rounded-xl border-2 border-rose-300 bg-rose-50/60 ${blockPadding}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 font-bold text-rose-900">
                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--wrong)]" />
                  <span>为什么选错 {picked}？</span>
                </span>
                {pickedDistractor?.polarity && (
                  <OptionPolarityBadge polarity={pickedDistractor.polarity} />
                )}
                {pickedDistractor?.trapTags.map((tag, tIdx) => (
                  <span
                    key={`${tag}-${tIdx}`}
                    className="rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-950"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              {pickedClozeWord && (
                <span className="font-reading rounded bg-white px-2 py-0.5 font-semibold text-rose-900 ring-1 ring-rose-200">
                  <TokenizedText
                    text={pickedClozeWord}
                    allowWordLookup={allowWordLookup}
                    onWordClick={onWordClick}
                  />
                </span>
              )}
            </div>

            {pickedOptionObj && (
              <p className="font-reading rounded-lg bg-white/80 px-2.5 py-1.5 text-[12px] leading-relaxed text-[var(--ink-muted)] ring-1 ring-rose-200/70">
                <span className="mr-1.5 font-sans font-bold text-rose-800">
                  {picked}.
                </span>
                <TokenizedText
                  text={pickedOptionObj.text}
                  allowWordLookup={allowWordLookup}
                  onWordClick={onWordClick}
                />
              </p>
            )}

            {pickedDistractor?.whyPickedPsych && (
              <p className="font-semibold leading-relaxed text-rose-950">
                <TokenizedText
                  text={pickedDistractor.whyPickedPsych}
                  allowWordLookup={allowWordLookup}
                  onWordClick={onWordClick}
                />
              </p>
            )}

            {pickedDistractor?.oneLineKill && (
              <div className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
                <span className="mr-1 font-bold text-[var(--wrong)]">
                  一针见血：
                </span>
                <TokenizedText
                  text={pickedDistractor.oneLineKill}
                  allowWordLookup={allowWordLookup}
                  onWordClick={onWordClick}
                />
              </div>
            )}

            {!pickedDistractor && pickedClozeCandidate && (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-rose-950">
                  <span className="font-reading">
                    <TokenizedText
                      text={pickedClozeCandidate.word}
                      allowWordLookup={allowWordLookup}
                      onWordClick={onWordClick}
                    />
                  </span>
                  {pickedClozeCandidate.pos && (
                    <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)] ring-1 ring-rose-200">
                      {pickedClozeCandidate.pos}
                    </span>
                  )}
                </div>
                <p className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
                  <TokenizedText
                    text={pickedClozeCandidate.verdict}
                    allowWordLookup={allowWordLookup}
                    onWordClick={onWordClick}
                  />
                </p>
              </div>
            )}
          </div>
        )}

      {/* 2. 快速定位栏 */}
      {(questionAnalysis?.locateMethod ||
        effectiveEvidenceIds.length > 0 ||
        matchedLongParagraph) && (
        <div
          className={`space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] ${blockPadding}`}
        >
          {questionAnalysis?.locateMethod && (
            <div className="flex items-start gap-1.5 leading-relaxed text-[var(--ink)]">
              <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <div>
                <span className="mr-1 font-bold text-[var(--accent)]">
                  定位思路：
                </span>
                <TokenizedText
                  text={questionAnalysis.locateMethod}
                  allowWordLookup={allowWordLookup}
                  onWordClick={onWordClick}
                />
              </div>
            </div>
          )}

          {evidencePreviews.length > 0 && (
            <div className="space-y-1">
              {evidencePreviews.map((ev) => (
                <div
                  key={ev.id}
                  className="font-reading rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1.5 text-[12px] leading-relaxed text-[var(--ink)]"
                >
                  <span className="mr-1.5 inline-block rounded bg-[var(--paper-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--ink-muted)]">
                    {ev.pLabel}
                  </span>
                  <TokenizedText
                    text={ev.en}
                    allowWordLookup={allowWordLookup}
                    onWordClick={onWordClick}
                  />
                </div>
              ))}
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
              <span>定位并扒骨</span>
            </button>

            {unit.type === "long_reading" &&
              matchedLongParagraph &&
              onLocateParagraph && (
                <button
                  type="button"
                  onClick={() => onLocateParagraph(matchedLongParagraph.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)]/50"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>跳至命中段</span>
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
        </div>
      )}

      {/* 3. Main AI Coach Content vs Fallback */}
      {questionAnalysis ? (
        <>
          {/* 砍废话 · 串词珠 · 红绿信号灯 */}
          {(questionAnalysis.cutFluff.length > 0 ||
            questionAnalysis.wordBeads.length > 0 ||
            questionAnalysis.sentenceSignalSummary) && (
            <div
              className={`space-y-2.5 rounded-xl border border-amber-200/80 bg-amber-50/30 ${blockPadding}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-bold text-[var(--ink)]">
                  砍废话 · 串词珠 · 红绿信号灯
                </span>
                <span className="text-[10px] text-[var(--ink-muted)]">
                  点击任意英文词可查词/存生词本
                </span>
              </div>

              {questionAnalysis.cutFluff.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50/80 px-2.5 py-2">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600">
                    <Scissors className="h-3 w-3" />
                    <span>✂️ 考场直接跳过的废话</span>
                  </div>
                  <div className="space-y-1">
                    {questionAnalysis.cutFluff.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-baseline gap-1.5 text-[11px]"
                      >
                        <span className="font-reading text-slate-500 line-through decoration-slate-400">
                          <TokenizedText
                            text={item.text}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        </span>
                        {item.reason && (
                          <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-500 ring-1 ring-slate-200">
                            {item.reason}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {questionAnalysis.wordBeads.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {questionAnalysis.wordBeads.map((bead, idx) => {
                    let beadCls =
                      "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)]";
                    let iconPrefix: string | null = null;

                    if (bead.type === "vocab_blank") {
                      beadCls =
                        "border-dashed border-slate-300 bg-slate-50 text-slate-800";
                    } else if (bead.type === "green_light") {
                      beadCls =
                        "border-emerald-300 bg-emerald-50 text-emerald-950";
                      iconPrefix = "🟢";
                    } else if (bead.type === "red_light") {
                      beadCls =
                        "border-rose-300 bg-rose-50 text-rose-950 font-semibold";
                      iconPrefix = "🔴";
                    } else if (bead.type === "yellow_light") {
                      beadCls =
                        "border-amber-300 bg-amber-50 text-amber-950";
                      iconPrefix = "🟡";
                    }

                    return (
                      <React.Fragment key={`${bead.text}-${idx}`}>
                        {idx > 0 && (
                          <ArrowRight
                            className="h-3 w-3 shrink-0 text-[var(--ink-muted)]"
                            aria-hidden="true"
                          />
                        )}
                        <div
                          className={`inline-flex flex-wrap items-center gap-1 rounded-lg border px-2 py-1 text-[11px] shadow-2xs ${beadCls}`}
                          title={bead.zh || undefined}
                        >
                          {iconPrefix && (
                            <span aria-hidden="true">{iconPrefix}</span>
                          )}
                          {bead.type === "vocab_blank" ? (
                            <>
                              <span className="font-mono font-bold text-slate-500">
                                _ (
                              </span>
                              <span className="font-reading font-medium">
                                <TokenizedText
                                  text={bead.text}
                                  allowWordLookup={allowWordLookup}
                                  onWordClick={onWordClick}
                                />
                              </span>
                              <span className="font-mono font-bold text-slate-500">
                                )
                              </span>
                              <span className="rounded bg-slate-200/80 px-1 py-0.2 text-[9px] font-bold text-slate-700">
                                生词脱敏
                              </span>
                            </>
                          ) : (
                            <span className="font-reading">
                              <TokenizedText
                                text={bead.text}
                                allowWordLookup={allowWordLookup}
                                onWordClick={onWordClick}
                              />
                            </span>
                          )}
                          {bead.zh && (
                            <span className="text-[10px] opacity-80">
                              · {bead.zh}
                            </span>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              )}

              {questionAnalysis.sentenceSignalSummary && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-bold leading-relaxed ${getSignalCalloutStyle(
                    questionAnalysis.sentenceSignalSummary
                  )}`}
                >
                  <TokenizedText
                    text={questionAnalysis.sentenceSignalSummary}
                    allowWordLookup={allowWordLookup}
                    onWordClick={onWordClick}
                  />
                </div>
              )}
            </div>
          )}

          {/* 正解锁死替换表 */}
          {(paraphrasePairs.length > 0 ||
            questionAnalysis.correctReasoning ||
            questionAnalysis.prePrediction ||
            unit.type === "banked_cloze" ||
            unit.type === "long_reading") && (
            <div
              className={`space-y-2 rounded-xl border border-emerald-200 bg-white ${blockPadding}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-[var(--correct)]">
                  <Link2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    正解锁死替换表（正解 {correct}
                    {unit.type === "long_reading" ? " 段" : ""}）
                  </span>
                </div>
                {unit.type === "banked_cloze" && correctClozeWord && (
                  <span className="font-reading rounded-md bg-[var(--correct-soft)] px-2 py-0.5 text-xs font-bold text-[var(--correct)]">
                    <TokenizedText
                      text={correctClozeWord}
                      allowWordLookup={allowWordLookup}
                      onWordClick={onWordClick}
                    />
                  </span>
                )}
              </div>

              {paraphrasePairs.length > 0 && (
                <div className="space-y-1.5">
                  {paraphrasePairs.map((pair, idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200/80 bg-[var(--correct-soft)]/45 px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)] ring-1 ring-emerald-200/70">
                        原文表达
                      </span>
                      <span className="font-reading font-medium text-[var(--ink)]">
                        <TokenizedText
                          text={pair.original}
                          allowWordLookup={allowWordLookup}
                          onWordClick={onWordClick}
                        />
                      </span>
                      <span className="font-bold text-[var(--correct)]">=</span>
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[var(--correct)] ring-1 ring-emerald-200/70">
                        选项改写
                      </span>
                      <span className="font-reading font-semibold text-[var(--correct)]">
                        <TokenizedText
                          text={pair.optionText}
                          allowWordLookup={allowWordLookup}
                          onWordClick={onWordClick}
                        />
                      </span>
                      {pair.meaningZh && (
                        <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                          {pair.meaningZh}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {questionAnalysis.prePrediction && (
                <div className="rounded-lg border-l-2 border-[var(--accent)] bg-[var(--accent-soft)]/55 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
                  <span className="mr-1 font-bold text-[var(--accent)]">
                    预判方向：
                  </span>
                  <TokenizedText
                    text={questionAnalysis.prePrediction}
                    allowWordLookup={allowWordLookup}
                    onWordClick={onWordClick}
                  />
                </div>
              )}

              {questionAnalysis.correctReasoning && (
                <p className="leading-relaxed text-[var(--ink-muted)]">
                  <TokenizedText
                    text={questionAnalysis.correctReasoning}
                    allowWordLookup={allowWordLookup}
                    onWordClick={onWordClick}
                  />
                </p>
              )}
            </div>
          )}

          {/* 题型适配：banked_cloze 词性/缺口/同词性备选词排雷 */}
          {unit.type === "banked_cloze" && questionAnalysis.clozeGap && (
            <div
              className={`space-y-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] ${blockPadding}`}
            >
              <div className="font-bold text-[var(--ink)]">
                选词填空 · 缺口定位与备选词排雷
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <div className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-2">
                  <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                    所需词性
                  </div>
                  <div className="mt-0.5 font-bold text-[var(--accent)]">
                    {questionAnalysis.clozeGap.requiredPos || "待判定"}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-2">
                  <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                    主干缺口
                  </div>
                  <div className="mt-0.5 font-medium text-[var(--ink)]">
                    {questionAnalysis.clozeGap.syntaxRole || "结合主干判断"}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-2">
                  <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                    语境极性
                  </div>
                  <div className="mt-1">
                    <ContextPolarityBadge
                      polarity={questionAnalysis.clozeGap.contextPolarity}
                    />
                  </div>
                </div>
              </div>

              {questionAnalysis.clozeGap.samePosCandidates.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[var(--ink-muted)]">
                    同词性备选词排雷表
                  </div>
                  {questionAnalysis.clozeGap.samePosCandidates.map((cand) => {
                    const candKey = cand.key.trim().toUpperCase();
                    const isWinner = candKey === correct;
                    const isUserPicked = Boolean(picked && candKey === picked);
                    return (
                      <div
                        key={`${cand.key}-${cand.word}`}
                        className={`rounded-xl border px-3 py-2 ${
                          isWinner
                            ? "border-emerald-300 bg-[var(--correct-soft)]/60"
                            : isUserPicked
                              ? "border-rose-300 bg-rose-50/70"
                              : "border-[var(--paper-border)] bg-white"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                                isWinner
                                  ? "bg-[var(--correct)] text-white"
                                  : isUserPicked
                                    ? "bg-[var(--wrong)] text-white"
                                    : "bg-[var(--paper-subtle)] text-[var(--ink)]"
                              }`}
                            >
                              {cand.key}
                            </span>
                            <span className="font-reading text-[13px] font-bold text-[var(--ink)]">
                              <TokenizedText
                                text={cand.word}
                                allowWordLookup={allowWordLookup}
                                onWordClick={onWordClick}
                              />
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
                            {isWinner
                              ? "✓ 最佳匹配"
                              : isUserPicked
                                ? "✗ 你选此项"
                                : "✗ 排除"}
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed text-[var(--ink-muted)]">
                          <TokenizedText
                            text={cand.verdict}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 干扰项排雷 (for careful_reading) */}
          {unit.type === "careful_reading" && otherDistractors.length > 0 && (
            <div
              className={`space-y-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] ${blockPadding}`}
            >
              <div className="flex items-center gap-1.5 font-bold text-[var(--wrong)]">
                <XCircle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isWrong ? "顺手避坑（其余干扰项）" : "干扰项逐个秒杀"}
                </span>
              </div>

              <div className="space-y-2">
                {otherDistractors.map((dist) => {
                  const isPsychOpen = Boolean(expandedPsychKeys[dist.key]);
                  return (
                    <div
                      key={dist.key}
                      className="space-y-1.5 rounded-xl border border-rose-200/80 bg-white p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--wrong-soft)] text-[11px] font-bold text-[var(--wrong)]">
                            {dist.key}
                          </span>
                          {dist.polarity && (
                            <OptionPolarityBadge polarity={dist.polarity} />
                          )}
                          {dist.trapTags.map((tag, tIdx) => (
                            <span
                              key={`${tag}-${tIdx}`}
                              className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--wrong)] ring-1 ring-rose-200/70"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>

                        {isWrong &&
                          dist.whyPickedPsych &&
                          dist.whyPickedPsych !== dist.oneLineKill && (
                            <button
                              type="button"
                              onClick={() => togglePsych(dist.key)}
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                            >
                              <span>误选心理</span>
                              {isPsychOpen ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          )}
                      </div>

                      {dist.oneLineKill && (
                        <p className="font-medium leading-relaxed text-[var(--ink)]">
                          <TokenizedText
                            text={dist.oneLineKill}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        </p>
                      )}

                      {dist.whyPickedPsych &&
                        (!isWrong || isPsychOpen) &&
                        dist.whyPickedPsych !== dist.oneLineKill && (
                          <p className="rounded-lg bg-[var(--paper-bg)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                            <span className="mr-1 font-semibold text-[var(--ink)]">
                              防踩坑心理：
                            </span>
                            <TokenizedText
                              text={dist.whyPickedPsych}
                              allowWordLookup={allowWordLookup}
                              onWordClick={onWordClick}
                            />
                          </p>
                        )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : (
        /* Fallback when !questionAnalysis */
        <div className="space-y-2.5">
          {question.explanation ? (
            <div
              className={`rounded-xl border border-[var(--paper-border)] bg-white leading-relaxed text-[var(--ink)] ${blockPadding}`}
            >
              <strong className="mr-1 text-[var(--accent)]">基础解析：</strong>
              <TokenizedText
                text={question.explanation}
                allowWordLookup={allowWordLookup}
                onWordClick={onWordClick}
              />
            </div>
          ) : (
            <div
              className={`rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] text-[11px] text-[var(--ink-muted)] ${blockPadding}`}
            >
              本题尚未生成教练版深度精析。
            </div>
          )}

          {onGenerateAnalysis && (
            <div className="space-y-2 rounded-xl border border-dashed border-[var(--accent)]/40 bg-[var(--accent-soft)]/25 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <div className="font-bold text-[var(--ink)]">
                    解锁「砍废话·串词珠·红绿灯」教练复盘
                  </div>
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    一次生成整篇并永久缓存，包含原句生词脱敏、同义替换锁定表与逐项错因诊断。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={analysisGenerating}
                  onClick={onGenerateAnalysis}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
                >
                  {analysisGenerating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {analysisGenerating
                      ? "正在生成精析..."
                      : "一键生成教练版深度精析"}
                  </span>
                </button>
              </div>

              {!llmConfigured && (
                <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-[11px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>
                    尚未检测到 LLM_API_KEY：请配置后重启服务以生成 AI 教练精析。
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
