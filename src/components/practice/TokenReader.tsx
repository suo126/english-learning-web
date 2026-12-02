"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Languages,
  MousePointerClick,
  Strikethrough,
  X,
  XCircle,
} from "lucide-react";
import type { ReadingUnit } from "@/lib/schema/paper";
import { AiExplainBox } from "./AiExplainBox";
import { TokenizedText } from "./TokenizedText";

interface TokenReaderProps {
  paperId: string;
  unit: ReadingUnit;
  isReview: boolean;
  isExamMode: boolean;
  answers: Record<string, string>;
  eliminated: Record<string, string[]>;
  focusedQuestionId: string | null;
  onSelectAnswer: (questionId: string, key: string) => void;
  onToggleEliminate: (questionId: string, key: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onFocusQuestion: (questionId: string) => void;
}

export function TokenReader({
  paperId,
  unit,
  isReview,
  isExamMode,
  answers,
  eliminated,
  focusedQuestionId,
  onSelectAnswer,
  onToggleEliminate,
  onWordClick,
  onFocusQuestion,
}: TokenReaderProps) {
  const [showAllZh, setShowAllZh] = useState(false);
  const [openParaZh, setOpenParaZh] = useState<Record<string, boolean>>({});
  const [touchEliminateMode, setTouchEliminateMode] = useState(false);
  const [highlightedSentenceIds, setHighlightedSentenceIds] = useState<string[]>(
    []
  );
  const [quickPickQuestionId, setQuickPickQuestionId] = useState<string | null>(
    null
  );
  const sentenceRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Reset local highlights when switching units
  useEffect(() => {
    setHighlightedSentenceIds([]);
    setOpenParaZh({});
    setQuickPickQuestionId(null);
  }, [unit.id]);

  // Close inline Banked Cloze picker on Escape or when entering review mode
  useEffect(() => {
    if (isReview) {
      setQuickPickQuestionId(null);
      return;
    }
    if (!quickPickQuestionId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickPickQuestionId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isReview, quickPickQuestionId]);

  // Auto-scroll to focused question when deep-linked or clicked from answer sheet
  useEffect(() => {
    if (!focusedQuestionId) return;
    const qEl = questionRefs.current[focusedQuestionId];
    if (qEl) {
      qEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (isReview) {
      const q = unit.questions.find((item) => item.id === focusedQuestionId);
      const evIds = q?.evidenceSentenceIds ?? [];
      if (evIds.length > 0) {
        setHighlightedSentenceIds(evIds);
      }
    }
  }, [focusedQuestionId, isReview, unit.questions]);

  const locateEvidence = (sentenceIds: string[]) => {
    if (sentenceIds.length === 0) return;
    setHighlightedSentenceIds(sentenceIds);
    const first = sentenceRefs.current[sentenceIds[0]];
    if (first) {
      first.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const allowWordLookup = !isExamMode || isReview;
  const hasAnyZh = unit.paragraphs.some((p) =>
    p.sentences.some((s) => Boolean(s.zh))
  );

  // Map questionNumber -> question for Banked Cloze inline blanks
  const questionByNumber = useMemo(
    () => new Map(unit.questions.map((q) => [q.number, q])),
    [unit.questions]
  );

  // Map wordBank key -> question numbers using it (for Banked Cloze dimming & badges)
  const usedBankByNumbers = useMemo(() => {
    const map = new Map<string, number[]>();
    if (unit.type !== "banked_cloze") return map;
    for (const q of unit.questions) {
      const val = answers[q.id];
      if (!val) continue;
      const list = map.get(val) ?? [];
      list.push(q.number);
      map.set(val, list);
    }
    return map;
  }, [unit.type, unit.questions, answers]);

  // Map paragraph label -> question numbers using it (for Long Reading visual hint)
  const usedParagraphByNumbers = useMemo(() => {
    const map = new Map<string, number[]>();
    if (unit.type !== "long_reading") return map;
    for (const q of unit.questions) {
      const val = answers[q.id];
      if (!val) continue;
      const list = map.get(val) ?? [];
      list.push(q.number);
      map.set(val, list);
    }
    return map;
  }, [unit.type, unit.questions, answers]);

  // Paragraph labels for Long Reading matching choices
  const paragraphLabels =
    unit.type === "long_reading"
      ? unit.paragraphs
          .map((p) => p.label)
          .filter((l): l is string => Boolean(l))
      : [];

  const quickPickQuestion = useMemo(
    () =>
      quickPickQuestionId
        ? unit.questions.find((q) => q.id === quickPickQuestionId) ?? null
        : null,
    [quickPickQuestionId, unit.questions]
  );

  const activeBankTargetQuestion = useMemo(() => {
    if (unit.type !== "banked_cloze" || isReview) return null;
    return (
      unit.questions.find((q) => q.id === focusedQuestionId) ??
      unit.questions.find((q) => !answers[q.id]) ??
      unit.questions[0] ??
      null
    );
  }, [unit.type, unit.questions, focusedQuestionId, answers, isReview]);

  const handleOpenBlankPicker = (questionId: string) => {
    onFocusQuestion(questionId);
    if (!isReview) {
      setQuickPickQuestionId((prev) => (prev === questionId ? null : questionId));
    }
  };

  const handleStepQuickPick = (delta: -1 | 1) => {
    if (!quickPickQuestion) return;
    const idx = unit.questions.findIndex((q) => q.id === quickPickQuestion.id);
    if (idx < 0) return;
    const next = unit.questions[idx + delta];
    if (next) {
      setQuickPickQuestionId(next.id);
      onFocusQuestion(next.id);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left Pane: Passage */}
      <section className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs lg:col-span-7 lg:max-h-[calc(100vh-14.5rem)] lg:overflow-y-auto sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
              {unit.sectionLabel}
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">
              {unit.title}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {allowWordLookup && (
              <span className="hidden items-center gap-1 rounded-full bg-[var(--paper-subtle)] px-2.5 py-1 text-[11px] text-[var(--ink-muted)] sm:inline-flex">
                <MousePointerClick className="h-3 w-3" />
                点击英文单词查词
              </span>
            )}
            {isReview && hasAnyZh && (
              <button
                type="button"
                onClick={() => setShowAllZh((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  showAllZh
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                <span>{showAllZh ? "隐藏全文译文" : "双语对照"}</span>
              </button>
            )}
          </div>
        </div>

        {unit.directions && (
          <p className="mb-5 rounded-xl bg-[var(--paper-subtle)]/70 px-3.5 py-2.5 text-xs italic leading-relaxed text-[var(--ink-muted)]">
            {unit.directions}
          </p>
        )}

        <div className="space-y-5">
          {unit.paragraphs.map((para) => {
            const paraZhVisible = isReview && (showAllZh || openParaZh[para.id]);
            const hasZh = para.sentences.some((s) => Boolean(s.zh));

            return (
              <div key={para.id} className="group space-y-2">
                <p className="font-reading text-[16px] leading-[1.85] text-[var(--ink)]">
                  {para.label && (
                    <span className="mr-2 inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[var(--ink)] px-1.5 font-sans text-xs font-bold text-white align-middle">
                      {para.label}
                    </span>
                  )}
                  {para.sentences.map((sentence, sIdx) => {
                    const isHighlighted = highlightedSentenceIds.includes(
                      sentence.id
                    );
                    return (
                      <span
                        key={sentence.id}
                        ref={(el) => {
                          sentenceRefs.current[sentence.id] = el;
                        }}
                        className={`rounded transition-colors duration-300 ${
                          isHighlighted
                            ? "bg-amber-200/75 px-1 py-0.5 ring-1 ring-amber-400/70"
                            : ""
                        }`}
                      >
                        <TokenizedText
                          text={sentence.en}
                          allowWordLookup={allowWordLookup}
                          onWordClick={onWordClick}
                          blankResolver={
                            unit.type === "banked_cloze"
                              ? (qNum) => {
                                  const q = questionByNumber.get(qNum);
                                  if (!q) return null;
                                  return {
                                    questionId: q.id,
                                    number: q.number,
                                    selectedKey: answers[q.id],
                                    correctKey: q.answer,
                                    wordBank: unit.wordBank,
                                    isReview,
                                    isActive:
                                      focusedQuestionId === q.id ||
                                      quickPickQuestionId === q.id,
                                    onSelectBlank: handleOpenBlankPicker,
                                  };
                                }
                              : undefined
                          }
                        />
                        {sIdx < para.sentences.length - 1 ? " " : ""}
                      </span>
                    );
                  })}

                  {isReview && hasZh && !showAllZh && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpenParaZh((prev) => ({
                          ...prev,
                          [para.id]: !prev[para.id],
                        }))
                      }
                      className="ml-2 inline-flex items-center rounded border border-[var(--paper-border)] px-1.5 py-0.5 font-sans text-[10px] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {openParaZh[para.id] ? "收起译文" : "译文"}
                    </button>
                  )}
                </p>

                {paraZhVisible && hasZh && (
                  <p className="rounded-lg border-l-2 border-[var(--accent)]/50 bg-[var(--paper-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {para.sentences.map((s) => s.zh).filter(Boolean).join("")}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Right Pane: Questions */}
      <section className="space-y-4 lg:col-span-5 lg:max-h-[calc(100vh-14.5rem)] lg:overflow-y-auto lg:pr-1">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-subtle)]/70 px-3.5 py-2 text-[11px] text-[var(--ink-muted)]">
          <span>
            {unit.type === "banked_cloze"
              ? "点击原文空格直接选词，或在下方词库点击填入当前空"
              : "点击选答案 · 右键或点右侧划线图标可排除干扰项"}
          </span>
          <div className="flex items-center gap-2">
            {unit.type === "long_reading" && !isReview && (
              <button
                type="button"
                onClick={() => setTouchEliminateMode((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                  touchEliminateMode
                    ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                    : "border-[var(--paper-border)] bg-white text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Strikethrough className="h-3 w-3" />
                <span>{touchEliminateMode ? "排除模式开" : "触屏排除"}</span>
              </button>
            )}
            <span className="font-semibold text-[var(--ink)]">
              共 {unit.questions.length} 题
            </span>
          </div>
        </div>

        {/* Sticky Word Bank for Banked Cloze */}
        {unit.type === "banked_cloze" && (
          <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)]/95 p-4 shadow-sm backdrop-blur lg:sticky lg:top-0 lg:z-10">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--ink)]">
                备选词库（A–O）
              </span>
              {activeBankTargetQuestion && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                  点击词条填入第 {activeBankTargetQuestion.number} 空
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-xs">
              {unit.wordBank.map((item) => {
                const usedNums = usedBankByNumbers.get(item.key) ?? [];
                const used = usedNums.length > 0;
                const isSelectedForActive =
                  activeBankTargetQuestion &&
                  answers[activeBankTargetQuestion.id] === item.key;

                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={isReview}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!activeBankTargetQuestion) return;
                      onSelectAnswer(activeBankTargetQuestion.id, item.key);
                      // Auto-advance to next unanswered blank & keep inline picker synced
                      const nextEmpty = unit.questions.find(
                        (q) =>
                          q.id !== activeBankTargetQuestion.id && !answers[q.id]
                      );
                      if (nextEmpty) {
                        onFocusQuestion(nextEmpty.id);
                        if (quickPickQuestionId) {
                          setQuickPickQuestionId(nextEmpty.id);
                        }
                      } else if (quickPickQuestionId) {
                        setQuickPickQuestionId(null);
                      }
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-left transition disabled:cursor-default ${
                      isSelectedForActive
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                        : used
                          ? "border-[var(--paper-border)] bg-[var(--paper-subtle)]/80 text-[var(--ink-muted)] opacity-75 hover:border-[var(--accent)]/40"
                          : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate">
                        <span className="mr-1 font-bold text-[var(--accent)]">
                          {item.key})
                        </span>
                        <span
                          className={`font-reading ${used && !isSelectedForActive ? "line-through" : ""}`}
                        >
                          {item.text}
                        </span>
                      </span>
                      {used && (
                        <span className="shrink-0 rounded bg-white/80 px-1 text-[10px] font-semibold text-[var(--ink-muted)]">
                          {usedNums.join(",")}
                        </span>
                      )}
                    </div>
                    {isReview && item.zh && (
                      <div className="mt-0.5 text-[10px] text-[var(--ink-muted)] no-underline">
                        {item.zh}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Question Cards */}
        {unit.questions.map((q) => {
          const selected = answers[q.id] ?? "";
          const elimList = eliminated[q.id] ?? [];
          const isCorrect = selected === q.answer;
          const isFocused = focusedQuestionId === q.id;

          return (
            <div
              key={q.id}
              ref={(el) => {
                questionRefs.current[q.id] = el;
              }}
              onClick={() => onFocusQuestion(q.id)}
              className={`rounded-2xl border bg-[var(--paper-surface)] p-4 shadow-xs transition ${
                isFocused
                  ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/15"
                  : "border-[var(--paper-border)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <span
                    className={`mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md px-1.5 text-xs font-bold ${
                      isReview
                        ? isCorrect
                          ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                          : "bg-[var(--wrong-soft)] text-[var(--wrong)]"
                        : selected
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--paper-subtle)] text-[var(--ink)]"
                    }`}
                  >
                    {q.number}
                  </span>
                  <div className="space-y-1">
                    {q.prompt ? (
                      <p className="text-sm font-medium leading-snug text-[var(--ink)]">
                        <TokenizedText
                          text={q.prompt}
                          allowWordLookup={allowWordLookup}
                          onWordClick={onWordClick}
                        />
                      </p>
                    ) : (
                      <p className="text-sm font-medium text-[var(--ink)]">
                        第 {q.number} 空 · 请选择词库中对应字母
                      </p>
                    )}
                    {isReview && q.promptZh && (
                      <p className="text-xs text-[var(--ink-muted)]">
                        {q.promptZh}
                      </p>
                    )}
                  </div>
                </div>

                {isReview && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isCorrect ? (
                      <CheckCircle2 className="h-4 w-4 text-[var(--correct)]" />
                    ) : (
                      <XCircle className="h-4 w-4 text-[var(--wrong)]" />
                    )}
                    {(q.evidenceSentenceIds?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          locateEvidence(q.evidenceSentenceIds ?? []);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                        title="在左侧原文高亮定位句"
                      >
                        <Crosshair className="h-3 w-3" />
                        定位原文
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Choice Controls by Reading Type */}
              {unit.type === "careful_reading" && q.options && (
                <div className="mt-3 space-y-2">
                  {q.options.map((opt) => {
                    const isPicked = selected === opt.key;
                    const isElim = elimList.includes(opt.key);
                    const isRightOpt = opt.key === q.answer;

                    let btnCls =
                      "border-[var(--paper-border)] bg-[var(--paper-bg)] hover:border-[var(--accent)]/50";
                    if (isReview) {
                      if (isRightOpt) {
                        btnCls =
                          "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)]";
                      } else if (isPicked && !isRightOpt) {
                        btnCls =
                          "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)]";
                      }
                    } else if (isPicked) {
                      btnCls =
                        "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]";
                    }

                    return (
                      <div
                        key={opt.key}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!isReview) onToggleEliminate(q.id, opt.key);
                        }}
                        className={`flex w-full items-stretch rounded-xl border transition ${btnCls}`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isReview) onSelectAnswer(q.id, opt.key);
                          }}
                          className={`flex flex-1 items-start gap-2.5 px-3 py-2 text-left text-xs ${
                            isElim && !isReview ? "opacity-45 line-through" : ""
                          }`}
                        >
                          <span
                            className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                              isPicked
                                ? "bg-[var(--accent)] text-white"
                                : "bg-white text-[var(--ink)] ring-1 ring-[var(--paper-border)]"
                            }`}
                          >
                            {opt.key}
                          </span>
                          <span className="flex-1 leading-relaxed">
                            <span className="block font-reading text-[13px]">
                              {opt.text}
                            </span>
                            {isReview && opt.zh && (
                              <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                                {opt.zh}
                              </span>
                            )}
                          </span>
                        </button>
                        {!isReview && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleEliminate(q.id, opt.key);
                            }}
                            className={`flex shrink-0 items-center justify-center border-l border-[var(--paper-border)]/70 px-2.5 transition ${
                              isElim
                                ? "text-[var(--wrong)]"
                                : "text-[var(--ink-muted)]/60 hover:text-[var(--ink)]"
                            }`}
                            title={isElim ? "取消划掉排除" : "划掉排除此选项"}
                            aria-label={isElim ? "取消划掉排除" : "划掉排除此选项"}
                          >
                            <Strikethrough className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {unit.type === "long_reading" && (
                <div className="mt-3 grid grid-cols-6 gap-1.5 sm:flex sm:flex-wrap">
                  {paragraphLabels.map((label) => {
                    const isPicked = selected === label;
                    const isElim = elimList.includes(label);
                    const isRightOpt = label === q.answer;
                    const usedByOtherNums = (
                      usedParagraphByNumbers.get(label) ?? []
                    ).filter((num) => num !== q.number);
                    const usedElsewhere = usedByOtherNums.length > 0;

                    let pillCls =
                      "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]";
                    if (isReview) {
                      if (isRightOpt) {
                        pillCls =
                          "border-[var(--correct)] bg-[var(--correct)] text-white";
                      } else if (isPicked && !isRightOpt) {
                        pillCls =
                          "border-[var(--wrong)] bg-[var(--wrong)] text-white";
                      }
                    } else if (isPicked) {
                      pillCls =
                        "border-[var(--accent)] bg-[var(--accent)] text-white";
                    } else if (usedElsewhere) {
                      pillCls =
                        "border-[var(--paper-border)] bg-[var(--paper-subtle)]/80 text-[var(--ink-muted)] hover:border-[var(--accent)]";
                    }

                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isReview) return;
                          if (touchEliminateMode) {
                            onToggleEliminate(q.id, label);
                          } else {
                            onSelectAnswer(q.id, label);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onToggleEliminate(q.id, label);
                        }}
                        className={`relative h-8 rounded-lg border text-xs font-bold transition sm:w-9 ${pillCls} ${
                          isElim && !isReview ? "opacity-35 line-through" : ""
                        }`}
                        title={
                          usedElsewhere
                            ? `已被第 ${usedByOtherNums.join("、")} 题选用 · 左键选择 / 右键排除`
                            : "左键选择 · 右键划掉排除"
                        }
                      >
                        {label}
                        {!isReview && !isPicked && usedElsewhere && (
                          <span
                            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--accent)]/60"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {unit.type === "banked_cloze" && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <select
                    disabled={isReview}
                    value={selected}
                    onChange={(e) => onSelectAnswer(q.id, e.target.value)}
                    className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-80"
                  >
                    <option value="">-- 选择词库选项 --</option>
                    {unit.wordBank.map((w) => (
                      <option key={w.key} value={w.key}>
                        {w.key}. {w.text}
                      </option>
                    ))}
                  </select>
                  {isReview && (
                    <span className="text-xs font-semibold text-[var(--correct)]">
                      正确答案：{q.answer}.{" "}
                      {unit.wordBank.find((w) => w.key === q.answer)?.text}
                    </span>
                  )}
                </div>
              )}

              {/* Review Explanation + AI Deep Explain */}
              {isReview && (
                <AiExplainBox
                  paperId={paperId}
                  unitId={unit.id}
                  questionId={q.id}
                  userAnswer={selected || undefined}
                  staticExplanation={q.explanation}
                />
              )}
            </div>
          );
        })}
      </section>

      {/* Inline Banked Cloze Quick-Picker Drawer (opens when clicking {{26}}–{{35}} in passage) */}
      {unit.type === "banked_cloze" && !isReview && quickPickQuestion && (
        <div
          role="dialog"
          aria-label={`第 ${quickPickQuestion.number} 空快速选词`}
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-3 bottom-[4.75rem] z-40 mx-auto max-w-xl rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl ring-1 ring-black/5"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[var(--accent)] px-1.5 text-xs font-bold text-white">
                {quickPickQuestion.number}
              </span>
              <span className="text-xs font-semibold text-[var(--ink)]">
                快速选择第 {quickPickQuestion.number} 空答案
              </span>
              {answers[quickPickQuestion.id] && (
                <button
                  type="button"
                  onClick={() => onSelectAnswer(quickPickQuestion.id, "")}
                  className="rounded-md border border-[var(--paper-border)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)] hover:border-[var(--wrong)] hover:text-[var(--wrong)]"
                >
                  清除已选
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleStepQuickPick(-1)}
                className="rounded-md border border-[var(--paper-border)] p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                title="上一空"
                aria-label="上一空"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleStepQuickPick(1)}
                className="rounded-md border border-[var(--paper-border)] p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                title="下一空"
                aria-label="下一空"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setQuickPickQuestionId(null)}
                className="ml-1 rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                aria-label="关闭快速选词"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-xs sm:grid-cols-5">
            {unit.wordBank.map((item) => {
              const isCurrent = answers[quickPickQuestion.id] === item.key;
              const usedNums = (usedBankByNumbers.get(item.key) ?? []).filter(
                (num) => num !== quickPickQuestion.number
              );
              const usedElsewhere = usedNums.length > 0;

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    onSelectAnswer(quickPickQuestion.id, item.key);
                    const idx = unit.questions.findIndex(
                      (q) => q.id === quickPickQuestion.id
                    );
                    const nextQ =
                      unit.questions
                        .slice(idx + 1)
                        .find((q) => !answers[q.id]) ??
                      unit.questions[idx + 1];
                    if (nextQ) {
                      setQuickPickQuestionId(nextQ.id);
                      onFocusQuestion(nextQ.id);
                    } else {
                      setQuickPickQuestionId(null);
                    }
                  }}
                  className={`rounded-lg border px-2 py-1.5 text-left transition ${
                    isCurrent
                      ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                      : usedElsewhere
                        ? "border-[var(--paper-border)] bg-[var(--paper-subtle)] text-[var(--ink-muted)] opacity-70 hover:border-[var(--accent)]/50"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">
                      <span
                        className={`mr-1 font-bold ${
                          isCurrent ? "text-white" : "text-[var(--accent)]"
                        }`}
                      >
                        {item.key})
                      </span>
                      <span
                        className={`font-reading ${usedElsewhere && !isCurrent ? "line-through" : ""}`}
                      >
                        {item.text}
                      </span>
                    </span>
                    {usedElsewhere && (
                      <span className="shrink-0 text-[10px] opacity-75">
                        {usedNums[0]}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
