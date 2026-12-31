"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, FileText, Flag, Loader2, X } from "lucide-react";
import type { PaperSectionPart, SkippablePaperPart } from "@/lib/scoring/cet4";

export interface SubmitSheetQuestionRef {
  questionId: string;
  number: number;
  part: "listening" | "reading";
  unitId: string;
}

export interface SubmitSheetPartRow {
  part: PaperSectionPart;
  label: string;
  present: boolean;
  /** Objective: answered question count. Subjective: 1 when filled in, else 0. */
  answered: number;
  /** Objective: question count. Subjective: 1 when present. */
  total: number;
  flagged: number;
  subjective: boolean;
  /** Objective questions inside the submitted scope that are still unanswered. */
  unanswered: SubmitSheetQuestionRef[];
  /** Present subjective section whose text is still empty. */
  subjectiveEmpty: boolean;
}

export interface SubmitSheetEstimate {
  answeredCount: number;
  objectiveTotal: number;
  objectiveMaxScore: number;
  /** Weighted maximum the answered questions can still be worth. */
  answeredMaxScore: number;
  realMaxScore: number;
  missingParts: PaperSectionPart[];
  missingWritingTranslation: boolean;
}

export type SubmitScope = "full" | "unit";

interface SubmitConfirmSheetProps {
  open: boolean;
  scope: SubmitScope;
  /** Human readable target, e.g. "Section C · 仔细阅读（第 2 篇）". */
  scopeLabel: string;
  rows: SubmitSheetPartRow[];
  estimate: SubmitSheetEstimate;
  answeredCount: number;
  objectiveTotal: number;
  flaggedCount: number;
  blockedEmpty: boolean;
  submitting: boolean;
  errorMessage: string | null;
  notice?: string | null;
  skippedParts: SkippablePaperPart[];
  onJumpToQuestion: (question: SubmitSheetQuestionRef) => void;
  onJumpToPart: (part: "writing" | "translation") => void;
  onConfirm: () => void;
  onClose: () => void;
}

const PART_ORDER: PaperSectionPart[] = [
  "writing",
  "listening",
  "reading",
  "translation",
];

function StatBadge({
  label,
  value,
  tone = "muted",
}: {
  label: string;
  value: string;
  tone?: "muted" | "accent" | "wrong" | "amber";
}) {
  const toneCls =
    tone === "accent"
      ? "border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]"
      : tone === "wrong"
        ? "border-rose-200 bg-rose-50 text-rose-700"
        : tone === "amber"
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)]";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${toneCls}`}
    >
      {label}
      {value}
    </span>
  );
}

/**
 * P0-A submit pre-check: per-module answered / unanswered / flagged stats,
 * clickable unanswered chips and an honest objective score ceiling. Also used
 * by the exam auto-ask flows (listening finished, countdown ended) and the
 * skip-listening submission path.
 */
export function SubmitConfirmSheet({
  open,
  scope,
  scopeLabel,
  rows,
  estimate,
  answeredCount,
  objectiveTotal,
  flaggedCount,
  blockedEmpty,
  submitting,
  errorMessage,
  notice,
  skippedParts,
  onJumpToQuestion,
  onJumpToPart,
  onConfirm,
  onClose,
}: SubmitConfirmSheetProps) {
  if (!open) return null;

  const orderedRows = PART_ORDER.map(
    (part) => rows.find((row) => row.part === part) ?? null
  ).filter((row): row is SubmitSheetPartRow => Boolean(row));

  const missingLabels = orderedRows
    .filter((row) => !row.present)
    .map((row) => row.label);
  const skippedListening = skippedParts.includes("listening");
  const skippedSubjective = skippedParts.filter(
    (part): part is "writing" | "translation" =>
      part === "writing" || part === "translation"
  );

  const title = scope === "full" ? "整卷交卷判分" : "提交本篇判分";
  const confirmLabel = scope === "full" ? "整卷交卷判分" : "提交本篇判分";

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="关闭交卷确认"
        onClick={submitting ? undefined : onClose}
        className="absolute inset-0 cursor-default bg-black/40 backdrop-blur-[2px]"
        tabIndex={-1}
      />
      <div className="relative flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--paper-border)] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <p className="text-base font-bold text-[var(--ink)]">{title}</p>
            <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
              {scope === "full" ? "全卷客观题一起判分，主观题不参与自动判分" : scopeLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--paper-border)] text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50 sm:h-9 sm:w-9"
            aria-label="稍后交卷"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-5">
          {blockedEmpty && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                还没有作答任何题目，请至少作答 1 题后再交卷
                {scope === "full" ? "（写作 / 翻译文本也算作答）" : ""}。
              </span>
            </div>
          )}

          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {skippedListening && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              本次将按「跳过听力」交卷：未作答听力不计入判分，估分仅按阅读口径折算。
            </div>
          )}
          {skippedSubjective.length > 0 && scope === "full" && (
            <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs text-[var(--ink-muted)]">
              本卷未收录{skippedSubjective.map((p) => (p === "writing" ? "写作" : "翻译")).join(" / ")}
              模块，交卷不会进入该部分，也不会按 710 满分折算。
            </div>
          )}

          <div className="rounded-xl border border-[var(--paper-border)]">
            <div className="flex items-center justify-between border-b border-[var(--paper-border)] px-3 py-2 text-xs font-semibold text-[var(--ink)]">
              <span>交卷前待办</span>
              <span className="text-[var(--ink-muted)]">
                已答 {answeredCount}/{objectiveTotal} 题 · 标旗 {flaggedCount}
              </span>
            </div>
            <ul className="divide-y divide-[var(--paper-border)]">
              {orderedRows.map((row) => {
                const unansweredCount = row.subjective
                  ? row.subjectiveEmpty
                    ? 1
                    : 0
                  : Math.max(0, row.total - row.answered);
                return (
                  <li key={row.part} className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-[var(--ink)]">
                        {row.label}
                      </span>
                      {!row.present ? (
                        <StatBadge label="本卷未收录" value="" />
                      ) : row.subjective ? (
                        <StatBadge
                          label={row.answered > 0 ? "已填写" : "未填写"}
                          value={row.answered > 0 ? " ✓" : ""}
                          tone={row.answered > 0 ? "accent" : "wrong"}
                        />
                      ) : (
                        <>
                          <StatBadge
                            label="已答"
                            value={`${row.answered}/${row.total}`}
                            tone={row.answered > 0 ? "accent" : "muted"}
                          />
                          {unansweredCount > 0 && (
                            <StatBadge label="未答" value={`${unansweredCount}`} tone="wrong" />
                          )}
                          {row.flagged > 0 && (
                            <StatBadge label="标旗" value={`${row.flagged}`} tone="amber" />
                          )}
                        </>
                      )}
                    </div>

                    {row.present && row.subjective && row.subjectiveEmpty && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToPart(row.part as "writing" | "translation")
                          }
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 text-xs font-semibold text-amber-800 transition hover:border-amber-400"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          去补{row.label}
                        </button>
                      </div>
                    )}

                    {row.present && !row.subjective && row.unanswered.length > 0 && (
                      <div className="mt-1.5 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                        {row.unanswered.map((question) => (
                          <button
                            key={question.questionId}
                            type="button"
                            onClick={() => onJumpToQuestion(question)}
                            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2 text-xs font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            title={`跳到第 ${question.number} 题补答`}
                          >
                            {question.number}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            <div className="flex items-center gap-1.5 text-[var(--ink)]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="font-semibold">客观题估分口径</span>
            </div>
            <p className="mt-1">
              已答 {estimate.answeredCount}/{estimate.objectiveTotal} 题，客观题满分{" "}
              {estimate.objectiveMaxScore} 分；按已答题分值计，理论最高约{" "}
              <span className="font-semibold text-[var(--ink)]">
                {estimate.answeredMaxScore} 分
              </span>
              （未作答题目按 0 分计入估分，交卷后自动判分）。
            </p>
            {estimate.missingWritingTranslation ? (
              <p className="mt-1 text-amber-800">
                本卷缺{missingLabels.filter((l) => l === "写作" || l === "翻译").join(" / ")}
                ，真实满分 {estimate.realMaxScore} 分；710 折算仅覆盖客观题。
              </p>
            ) : (
              <p className="mt-1">本卷真实满分 {estimate.realMaxScore} 分。</p>
            )}
            {missingLabels.length > 0 && (
              <p className="mt-1">
                未收录模块：{missingLabels.join(" / ")}（不在本次判分范围内）。
              </p>
            )}
            {flaggedCount > 0 && (
              <p className="mt-1 flex items-center gap-1">
                <Flag className="h-3 w-3 text-amber-600" />
                已标旗 {flaggedCount} 题，交卷后标旗会保留，可用于复盘。
              </p>
            )}
          </div>

          {errorMessage && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700">
              {errorMessage}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-[var(--paper-border)] bg-[var(--paper-surface)] px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-11 flex-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] text-sm font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
          >
            稍后交卷
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting || blockedEmpty}
            className="flex min-h-11 flex-[1.4] items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            title={
              blockedEmpty
                ? "请至少作答 1 题后再交卷"
                : scope === "full"
                  ? "提交全卷并自动判分"
                  : "提交当前篇目并自动判分"
            }
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                提交中…
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  onConfirm: () => void;
  onCancel: () => void;
}

/** Small self-owned replacement for `window.confirm`. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  tone = "default",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancelRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="取消"
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-black/40 backdrop-blur-[2px]"
        tabIndex={-1}
      />
      <div className="relative w-full max-w-sm rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl">
        <p className="text-sm font-bold text-[var(--ink)]">{title}</p>
        {description && (
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            {description}
          </p>
        )}
        <div className="mt-4 flex items-center gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="min-h-[44px] flex-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] text-sm font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[44px] flex-1 rounded-xl text-sm font-semibold text-white transition hover:brightness-105 ${
              tone === "danger" ? "bg-rose-600" : "bg-[var(--accent)]"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
