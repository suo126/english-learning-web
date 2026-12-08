"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Flag, X } from "lucide-react";

export interface DirectoryQuestionState {
  id: string;
  number: number;
  answered: boolean;
  flagged: boolean;
  /** Graded and answered incorrectly (only meaningful after submission). */
  isWrong: boolean;
}

export interface DirectoryObjectiveGroup {
  kind: "objective";
  part: "listening" | "reading";
  unitId: string;
  sectionLabel: string;
  title: string;
  questions: DirectoryQuestionState[];
}

export interface DirectorySubjectiveGroup {
  kind: "subjective";
  part: "writing" | "translation";
  unitId: string;
  label: string;
  filled: boolean;
}

export type DirectoryGroup = DirectoryObjectiveGroup | DirectorySubjectiveGroup;

interface PaperDirectoryDrawerProps {
  open: boolean;
  onClose: () => void;
  groups: DirectoryGroup[];
  currentUnitId: string;
  judged: boolean;
  initialFilter?: FilterMode;
  onJumpToQuestion: (
    unitId: string,
    part: "listening" | "reading",
    questionId: string,
    questionNumber: number
  ) => void;
  onJumpToUnit: (unitId: string) => void;
  onJumpToPart: (part: "writing" | "translation") => void;
}

type FilterMode = "all" | "unanswered" | "flagged";

function stateButtonCls(question: DirectoryQuestionState): string {
  if (question.isWrong) {
    return "border-rose-300 bg-rose-50 text-rose-700";
  }
  if (question.answered) {
    return "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]";
  }
  return "border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)]";
}

/**
 * P1-D: unified paper directory + answer sheet. Four states per question
 * (unanswered / answered / flagged / wrong after grading), per-unit progress,
 * and a "only unanswered" filter. Clicking a number jumps to that question.
 */
export function PaperDirectoryDrawer({
  open,
  onClose,
  groups,
  currentUnitId,
  judged,
  initialFilter = "all",
  onJumpToQuestion,
  onJumpToUnit,
  onJumpToPart,
}: PaperDirectoryDrawerProps) {
  const [filter, setFilter] = useState<FilterMode>(initialFilter);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (open) setFilter(initialFilter);
  }, [open, initialFilter]);

  const objectiveGroups = useMemo(
    () => groups.filter((g): g is DirectoryObjectiveGroup => g.kind === "objective"),
    [groups]
  );

  const totals = useMemo(() => {
    let objectiveTotal = 0;
    let answered = 0;
    let unanswered = 0;
    let flagged = 0;
    let wrong = 0;
    for (const group of objectiveGroups) {
      for (const q of group.questions) {
        objectiveTotal += 1;
        if (q.answered) answered += 1;
        else unanswered += 1;
        if (q.flagged) flagged += 1;
        if (q.isWrong) wrong += 1;
      }
    }
    return { objectiveTotal, answered, unanswered, flagged, wrong };
  }, [objectiveGroups]);

  const isExpanded = (group: DirectoryObjectiveGroup): boolean => {
    const explicit = expanded[group.unitId];
    if (explicit !== undefined) return explicit;
    return group.unitId === currentUnitId;
  };

  if (!open) return null;

  const visibleGroups = groups.filter((group) => {
    if (group.kind === "subjective") {
      if (filter === "all") return true;
      if (filter === "unanswered") return !group.filled;
      return false;
    }
    if (filter === "all") return true;
    if (filter === "flagged") return group.questions.some((q) => q.flagged);
    return group.questions.some((q) => !q.answered);
  });

  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label="试卷目录与答题卡"
    >
      <button
        type="button"
        aria-label="关闭试卷目录"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/40 backdrop-blur-[2px]"
        tabIndex={-1}
      />
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 flex max-h-[82vh] flex-col rounded-t-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[26rem] sm:rounded-none sm:rounded-l-2xl"
      >
        <div className="flex items-start justify-between gap-2 border-b border-[var(--paper-border)] px-4 py-3">
          <div className="min-w-0">
            <p className="text-base font-bold text-[var(--ink)]">试卷目录 · 答题卡</p>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              全卷客观题 已答 {totals.answered}/{totals.objectiveTotal} · 未答{" "}
              <span className={totals.unanswered > 0 ? "font-semibold text-rose-600" : ""}>
                {totals.unanswered}
              </span>
              {totals.flagged > 0 ? ` · 标旗 ${totals.flagged}` : ""}
              {judged && totals.wrong > 0 ? ` · 错题 ${totals.wrong}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--paper-border)] text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-[var(--paper-border)] px-4 py-2">
          <div className="inline-flex rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] p-0.5">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`h-8 rounded-md px-2.5 text-xs font-semibold transition ${
                filter === "all"
                  ? "bg-[var(--paper-surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--ink-muted)]"
              }`}
            >
              全部
            </button>
            <button
              type="button"
              onClick={() => setFilter("unanswered")}
              className={`h-8 rounded-md px-2.5 text-xs font-semibold transition ${
                filter === "unanswered"
                  ? "bg-[var(--paper-surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--ink-muted)]"
              }`}
            >
              只看未答
            </button>
            <button
              type="button"
              onClick={() => setFilter("flagged")}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition ${
                filter === "flagged"
                  ? "bg-amber-100 text-amber-900 shadow-xs"
                  : "text-[var(--ink-muted)]"
              }`}
            >
              <Flag className="h-3 w-3" />
              只看标旗
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)]" />
              未答
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40" />
              已答
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-100 ring-2 ring-amber-400" />
              标旗
            </span>
            {judged && (
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-100 ring-1 ring-rose-300" />
                错题
              </span>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
          {visibleGroups.length === 0 && (
            <p className="rounded-xl border border-dashed border-[var(--paper-border)] px-3 py-6 text-center text-xs text-[var(--ink-muted)]">
              {filter === "unanswered"
                ? "没有未作答的题目，全部已答。"
                : filter === "flagged"
                  ? "暂无标旗题目 · 在题号旁点旗标即可标记。"
                  : "本卷暂无可显示的内容。"}
            </p>
          )}

          {visibleGroups.map((group) => {
            if (group.kind === "subjective") {
              return (
                <button
                  key={`${group.part}-${group.unitId}`}
                  type="button"
                  onClick={() => {
                    onJumpToPart(group.part);
                    onClose();
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-left transition hover:border-[var(--accent)]"
                >
                  <span className="text-sm font-semibold text-[var(--ink)]">
                    {group.label}
                  </span>
                  <span
                    className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${
                      group.filled
                        ? "border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-rose-200 bg-rose-50 text-rose-700"
                    }`}
                  >
                    {group.filled ? "已填写" : "未填写"}
                  </span>
                </button>
              );
            }

            const answered = group.questions.filter((q) => q.answered).length;
            const unanswered = group.questions.length - answered;
            const flagged = group.questions.filter((q) => q.flagged).length;
            const expandedNow = filter === "all" ? isExpanded(group) : true;
            const questions =
              filter === "unanswered"
                ? group.questions.filter((q) => !q.answered)
                : filter === "flagged"
                  ? group.questions.filter((q) => q.flagged)
                  : group.questions;

            return (
              <div
                key={group.unitId}
                className={`rounded-xl border bg-[var(--paper-bg)] ${
                  group.unitId === currentUnitId
                    ? "border-[var(--accent)]/40"
                    : "border-[var(--paper-border)]"
                }`}
              >
                <div className="flex items-center gap-1.5 px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (filter !== "all") {
                        onJumpToUnit(group.unitId);
                        onClose();
                        return;
                      }
                      setExpanded((prev) => ({
                        ...prev,
                        [group.unitId]: !expandedNow,
                      }));
                    }}
                    className="flex min-h-9 min-w-0 flex-1 items-center gap-1 rounded-lg px-1 text-left"
                    aria-expanded={expandedNow}
                  >
                    {expandedNow ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-[var(--ink)]">
                        {group.part === "listening" ? "听力" : "阅读"} · {group.sectionLabel}
                        {group.unitId === currentUnitId && (
                          <span className="ml-1 text-[10px] font-medium text-[var(--accent)]">
                            当前
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                        {group.title}
                      </span>
                    </span>
                  </button>
                  <span className="shrink-0 text-[10px] font-semibold text-[var(--ink-muted)]">
                    已答 {answered}/{group.questions.length}
                  </span>
                  {unanswered > 0 && (
                    <span className="shrink-0 rounded-md border border-rose-200 bg-rose-50 px-1 py-0.5 text-[10px] font-semibold text-rose-700">
                      未答 {unanswered}
                    </span>
                  )}
                  {flagged > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-amber-200 bg-amber-50 px-1 py-0.5 text-[10px] font-semibold text-amber-800">
                      <Flag className="h-2.5 w-2.5" />
                      {flagged}
                    </span>
                  )}
                </div>

                {expandedNow && questions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t border-[var(--paper-border)] px-2 py-2">
                    {questions.map((question) => (
                      <button
                        key={question.id}
                        type="button"
                        onClick={() => {
                          onJumpToQuestion(
                            group.unitId,
                            group.part,
                            question.id,
                            question.number
                          );
                          onClose();
                        }}
                        title={`第 ${question.number} 题${
                          question.flagged ? " · 已标旗" : ""
                        }${question.isWrong ? " · 错题" : ""}`}
                        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-semibold transition hover:brightness-95 ${stateButtonCls(
                          question
                        )} ${
                          question.flagged
                            ? "ring-2 ring-amber-400 ring-offset-1 ring-offset-[var(--paper-bg)]"
                            : ""
                        }`}
                      >
                        {question.number}
                        {question.flagged && (
                          <Flag className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-amber-400 p-0.5 text-white" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="border-t border-[var(--paper-border)] px-4 py-2 text-[11px] text-[var(--ink-muted)]">
          点击题号可直接跳转补答；交卷后错题与标旗仍会保留，用于复盘。
        </div>
      </div>
    </div>
  );
}
