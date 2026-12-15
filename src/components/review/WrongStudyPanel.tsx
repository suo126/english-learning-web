"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  Loader2,
  RotateCcw,
  Sparkles,
  Target,
  X,
  XCircle,
} from "lucide-react";
import type { WrongQuestionRow } from "@/lib/db/schema";
import { parseErrorTags } from "@/lib/knowledge/reading-error-tags";
import type { AnswerCheckResponse } from "@/lib/papers/types";

interface WrongStudyPanelProps {
  queue: WrongQuestionRow[];
  onUpdated: (updated: WrongQuestionRow) => void;
  onClose: () => void;
}

export function WrongStudyPanel({
  queue,
  onUpdated,
  onClose,
}: WrongStudyPanelProps) {
  const [sessionItems, setSessionItems] = useState<WrongQuestionRow[]>(() => [
    ...queue,
  ]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [reviewDetail, setReviewDetail] = useState<AnswerCheckResponse | null>(
    null
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [masteredCount, setMasteredCount] = useState(0);

  const currentItem =
    currentIdx < sessionItems.length ? sessionItems[currentIdx] : null;
  const isFinished = sessionItems.length === 0 || currentIdx >= sessionItems.length;

  useEffect(() => {
    setReviewDetail(null);
    setRevealed(false);
    setErrorMsg(null);
  }, [currentIdx, currentItem?.id]);

  const handleReveal = async () => {
    if (!currentItem) return;
    setRevealed(true);
    setLoadingDetail(true);
    try {
      const res = await fetch("/api/answer-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: currentItem.paperId,
          questionId: currentItem.questionId,
          answer: currentItem.userAnswer === "未答" ? "" : currentItem.userAnswer,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as AnswerCheckResponse;
        setReviewDetail(data);
      }
    } catch {
      // Fall back to stored wrong_question fields
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleOutcome = async (outcome: "correct" | "wrong") => {
    if (!currentItem || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/review/wrong", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: currentItem.id,
          reviewOutcome: outcome,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { item?: WrongQuestionRow };
      if (json.item) {
        onUpdated(json.item);
        if (json.item.status === "resolved") {
          setMasteredCount((c) => c + 1);
        }
      }
      setDoneCount((c) => c + 1);
      setCurrentIdx((i) => i + 1);
    } catch {
      setErrorMsg("保存错题复习记录失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestart = () => {
    setSessionItems([...queue]);
    setCurrentIdx(0);
    setDoneCount(0);
    setMasteredCount(0);
    setRevealed(false);
    setReviewDetail(null);
    setErrorMsg(null);
  };

  const tags = currentItem ? parseErrorTags(currentItem.errorTags) : [];

  return (
    <section className="mb-5 rounded-2xl border border-[var(--accent)]/35 bg-[var(--paper-surface)] p-5 shadow-sm">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--wrong-soft)] text-[var(--wrong)]">
            <Target className="h-4 w-4" />
          </span>
          <div>
            <div className="text-sm font-bold text-[var(--ink)]">
              跨套卷到期错题 SRS 专注连刷
            </div>
            <div className="text-[11px] text-[var(--ink-muted)]">
              {isFinished
                ? `本轮已复盘 ${doneCount} 道错题`
                : `进度 ${currentIdx + 1} / ${sessionItems.length} · 连续答对 2 次自动标为已攻克`}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          <X className="h-3.5 w-3.5" />
          <span>退出连刷</span>
        </button>
      </div>

      {errorMsg && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isFinished ? (
        <div className="space-y-4 py-6 text-center">
          <Sparkles className="mx-auto h-9 w-9 text-[var(--correct)]" />
          <div>
            <div className="text-base font-bold text-[var(--ink)]">
              本轮到期错题复盘完成！
            </div>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              共复盘 {doneCount} 道错题，其中 {masteredCount} 道已连续答对自动攻克，其余已按间隔重复计划排期。
            </p>
          </div>
          <div className="flex justify-center gap-2">
            {queue.length > 0 && (
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>再刷一轮</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[var(--ink)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent)]"
            >
              返回错题列表
            </button>
          </div>
        </div>
      ) : currentItem ? (
        <div className="space-y-4">
          {/* Meta Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-[var(--ink)] px-2 py-0.5 font-bold text-white">
                第 {currentItem.questionNumber} 题
              </span>
              <span className="rounded-md bg-[var(--paper-subtle)] px-2 py-0.5 font-medium text-[var(--ink)]">
                {currentItem.paperTitle}
              </span>
              <span className="text-[var(--ink-muted)]">
                {currentItem.unitTitle}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
              <span>累计错 {currentItem.wrongCount} 次</span>
              <span>·</span>
              <span>连对 {currentItem.correctStreak}/2</span>
            </div>
          </div>

          {/* Prompt Card */}
          <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4">
            <p className="font-reading text-sm leading-relaxed text-[var(--ink)]">
              {currentItem.promptSnapshot}
            </p>
            {tags.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {tags.map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
            {currentItem.note && (
              <p className="mt-2.5 rounded-lg bg-white/80 px-3 py-2 text-xs text-[var(--ink-muted)]">
                我的错因笔记：{currentItem.note}
              </p>
            )}
          </div>

          {/* Reveal vs Recall Verdict */}
          {!revealed ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link
                href={`/practice/${encodeURIComponent(currentItem.paperId)}?part=${encodeURIComponent(currentItem.partType)}&unit=${encodeURIComponent(currentItem.unitId)}&q=${encodeURIComponent(currentItem.questionId)}&mode=wrong`}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--accent)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>去原卷语境重考本篇</span>
              </Link>
              <button
                type="button"
                onClick={handleReveal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
              >
                <Eye className="h-4 w-4" />
                <span>查看答案与精析</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="rounded-xl border border-emerald-200 bg-[var(--correct-soft)]/60 p-4 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-bold text-[var(--correct)]">
                    正确答案：{currentItem.correctAnswer}
                  </span>
                  <span className="text-[var(--wrong)]">
                    上次误选：{currentItem.userAnswer}
                  </span>
                </div>

                {loadingDetail ? (
                  <div className="mt-2 flex items-center gap-1.5 text-[var(--ink-muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>加载题路精析…</span>
                  </div>
                ) : reviewDetail?.review ? (
                  <div className="mt-2.5 space-y-2 text-[var(--ink)]">
                    <p className="leading-relaxed">
                      {reviewDetail.review.summary}
                    </p>
                    {reviewDetail.review.steps.length > 0 && (
                      <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        {reviewDetail.review.steps.map((st, idx) => (
                          <li key={idx}>{st}</li>
                        ))}
                      </ol>
                    )}
                  </div>
                ) : reviewDetail?.fallbackExplanation ? (
                  <p className="mt-2 leading-relaxed text-[var(--ink)]">
                    {reviewDetail.fallbackExplanation}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/practice/${encodeURIComponent(currentItem.paperId)}?part=${encodeURIComponent(currentItem.partType)}&unit=${encodeURIComponent(currentItem.unitId)}&q=${encodeURIComponent(currentItem.questionId)}&mode=analysis`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--accent)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>打开原卷看定位句</span>
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleOutcome("wrong")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-[var(--wrong)] transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>仍模糊 · 明天再练</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleOutcome("correct")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--correct)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {currentItem.correctStreak + 1 >= 2
                        ? "已彻底掌握（标为攻克）"
                        : "已搞懂（3 天后复查）"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
