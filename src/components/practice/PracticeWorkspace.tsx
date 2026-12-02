"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Headphones,
  Languages,
  Loader2,
  PenTool,
  RotateCcw,
  Send,
} from "lucide-react";
import type { Paper } from "@/lib/schema/paper";
import type { ScoreReport } from "@/lib/scoring/cet4";
import { ListeningPlayer } from "./ListeningPlayer";
import { TokenReader } from "./TokenReader";
import { TranslationView } from "./TranslationView";
import { WordPopover, type SelectedWordState } from "./WordPopover";
import { WritingView } from "./WritingView";

type WorkspaceMode = "practice" | "exam" | "review";
type ActivePartKey = "reading" | "listening" | "writing" | "translation";

interface SavedAttemptSummary {
  id: string;
  answersJson: string;
  eliminatedJson: string;
  objectiveCorrect: number;
  objectiveTotal: number;
  estimatedScore: number | null;
  submittedAt: string;
}

interface PracticeWorkspaceProps {
  paper: Paper;
  latestAttempt: SavedAttemptSummary | null;
}

interface FlatNavQuestion {
  id: string;
  number: number;
  answer: string;
  part: "listening" | "reading";
  unitId: string;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function PracticeWorkspace({
  paper,
  latestAttempt,
}: PracticeWorkspaceProps) {
  const searchParams = useSearchParams();

  // Build ordered objective question index for bottom answer sheet
  const allObjectiveQuestions = useMemo<FlatNavQuestion[]>(() => {
    const list: FlatNavQuestion[] = [];
    paper.parts.listening?.units.forEach((u) => {
      u.questions.forEach((q) => {
        list.push({
          id: q.id,
          number: q.number,
          answer: q.answer,
          part: "listening",
          unitId: u.id,
        });
      });
    });
    paper.parts.reading?.units.forEach((u) => {
      u.questions.forEach((q) => {
        list.push({
          id: q.id,
          number: q.number,
          answer: q.answer,
          part: "reading",
          unitId: u.id,
        });
      });
    });
    return list;
  }, [paper]);

  // Determine initial part & unit from URL query params (?part=...&unit=...&q=...&mode=review)
  const initialSelection = useMemo(() => {
    const qUnit = searchParams.get("unit");
    const qPart = searchParams.get("part") as ActivePartKey | null;
    const qMode = searchParams.get("mode") as WorkspaceMode | null;
    const qFocus = searchParams.get("q");

    let part: ActivePartKey = "reading";
    let unitId = paper.parts.reading?.units[0]?.id ?? "";

    if (qUnit) {
      const lHit = paper.parts.listening?.units.find((u) => u.id === qUnit);
      const rHit = paper.parts.reading?.units.find((u) => u.id === qUnit);
      if (lHit) {
        part = "listening";
        unitId = lHit.id;
      } else if (rHit) {
        part = "reading";
        unitId = rHit.id;
      } else if (paper.parts.writing?.id === qUnit) {
        part = "writing";
        unitId = qUnit;
      } else if (paper.parts.translation?.id === qUnit) {
        part = "translation";
        unitId = qUnit;
      }
    } else if (qPart && paper.parts[qPart]) {
      part = qPart;
      if (qPart === "listening") {
        unitId = paper.parts.listening?.units[0]?.id ?? "";
      } else if (qPart === "reading") {
        unitId = paper.parts.reading?.units[0]?.id ?? "";
      } else if (qPart === "writing") {
        unitId = paper.parts.writing?.id ?? "part1-writing";
      } else if (qPart === "translation") {
        unitId = paper.parts.translation?.id ?? "part4-translation";
      }
    } else if (!paper.parts.reading && paper.parts.listening) {
      part = "listening";
      unitId = paper.parts.listening.units[0]?.id ?? "";
    }

    const mode: WorkspaceMode =
      qMode === "review" || qMode === "exam" || qMode === "practice"
        ? qMode
        : "practice";

    return { part, unitId, mode, focusQuestionId: qFocus };
  }, [paper, searchParams]);

  const [activePart, setActivePart] = useState<ActivePartKey>(
    initialSelection.part
  );
  const [activeUnitId, setActiveUnitId] = useState<string>(
    initialSelection.unitId
  );
  const [mode, setMode] = useState<WorkspaceMode>(initialSelection.mode);
  const [focusedQuestionId, setFocusedQuestionId] = useState<string | null>(
    initialSelection.focusQuestionId
  );

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [eliminated, setEliminated] = useState<Record<string, string[]>>({});
  const [writingText, setWritingText] = useState("");
  const [translationText, setTranslationText] = useState("");

  const [elapsedSec, setElapsedSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [scoreReport, setScoreReport] = useState<ScoreReport | null>(null);
  const [selectedWord, setSelectedWord] = useState<SelectedWordState | null>(
    null
  );

  const storageKey = `cet4-draft:${paper.id}`;

  // Hydrate answers from localStorage draft OR latest saved SQLite attempt when entering review
  useEffect(() => {
    try {
      const savedRaw = localStorage.getItem(storageKey);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw) as {
          answers?: Record<string, string>;
          eliminated?: Record<string, string[]>;
          writingText?: string;
          translationText?: string;
        };
        if (parsed.answers) setAnswers(parsed.answers);
        if (parsed.eliminated) setEliminated(parsed.eliminated);
        if (typeof parsed.writingText === "string")
          setWritingText(parsed.writingText);
        if (typeof parsed.translationText === "string")
          setTranslationText(parsed.translationText);
        return;
      }
    } catch {
      // ignore malformed local draft
    }

    if (latestAttempt) {
      try {
        const parsed = JSON.parse(latestAttempt.answersJson) as {
          objective?: Record<string, string>;
          subjective?: { writingText?: string; translationText?: string };
        };
        if (parsed.objective) setAnswers(parsed.objective);
        if (parsed.subjective?.writingText)
          setWritingText(parsed.subjective.writingText);
        if (parsed.subjective?.translationText)
          setTranslationText(parsed.subjective.translationText);
      } catch {
        // ignore
      }
      try {
        const parsedElim = JSON.parse(latestAttempt.eliminatedJson) as Record<
          string,
          string[]
        >;
        if (parsedElim) setEliminated(parsedElim);
      } catch {
        // ignore
      }
    }
  }, [storageKey, latestAttempt]);

  // Persist draft locally on changes
  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ answers, eliminated, writingText, translationText })
      );
    } catch {
      // ignore quota error
    }
  }, [storageKey, answers, eliminated, writingText, translationText]);

  // Timer ticks only when actively doing practice/exam
  useEffect(() => {
    if (mode === "review") return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  const handleSelectAnswer = useCallback((questionId: string, key: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: key }));
  }, []);

  const handleToggleEliminate = useCallback(
    (questionId: string, key: string) => {
      setEliminated((prev) => {
        const current = prev[questionId] ?? [];
        const exists = current.includes(key);
        const next = exists
          ? current.filter((k) => k !== key)
          : [...current, key];
        return { ...prev, [questionId]: next };
      });
    },
    []
  );

  const handleWordClick = useCallback(
    (word: string, contextSentence: string, rect: DOMRect) => {
      setSelectedWord({
        word,
        contextSentence,
        x: rect.left + rect.width / 2,
        y: rect.bottom,
      });
    },
    []
  );

  const switchPart = (part: ActivePartKey) => {
    setActivePart(part);
    setSelectedWord(null);
    if (part === "reading") {
      setActiveUnitId(paper.parts.reading?.units[0]?.id ?? "");
    } else if (part === "listening") {
      setActiveUnitId(paper.parts.listening?.units[0]?.id ?? "");
    } else if (part === "writing") {
      setActiveUnitId(paper.parts.writing?.id ?? "part1-writing");
    } else if (part === "translation") {
      setActiveUnitId(paper.parts.translation?.id ?? "part4-translation");
    }
  };

  const jumpToQuestion = (q: FlatNavQuestion) => {
    setActivePart(q.part);
    setActiveUnitId(q.unitId);
    setFocusedQuestionId(q.id);
    setSelectedWord(null);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: paper.id,
          scope: "full",
          mode: mode === "exam" ? "exam" : "practice",
          answers,
          eliminated,
          subjective: { writingText, translationText },
          durationSec: elapsedSec,
        }),
      });
      if (!res.ok) throw new Error("提交失败");
      const json = (await res.json()) as { report: ScoreReport };
      setScoreReport(json.report);
      setMode("review");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      alert("提交判分失败，请检查本地服务状态。");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    if (!window.confirm("确定清空当前作答记录重新做一遍吗？（历史成绩和错题本仍会保留）")) {
      return;
    }
    setAnswers({});
    setEliminated({});
    setScoreReport(null);
    setElapsedSec(0);
    setMode("practice");
    localStorage.removeItem(storageKey);
  };

  const isReview = mode === "review";
  const isExamMode = mode === "exam";

  const answeredCount = allObjectiveQuestions.filter(
    (q) => Boolean(answers[q.id])
  ).length;

  const activeReadingUnit =
    activePart === "reading"
      ? paper.parts.reading?.units.find((u) => u.id === activeUnitId) ??
        paper.parts.reading?.units[0]
      : null;

  const activeListeningUnit =
    activePart === "listening"
      ? paper.parts.listening?.units.find((u) => u.id === activeUnitId) ??
        paper.parts.listening?.units[0]
      : null;

  return (
    <div
      className="mx-auto max-w-7xl px-4 pb-28 pt-4 sm:px-6"
      onClick={() => {
        if (selectedWord) setSelectedWord(null);
      }}
    >
      {/* Workspace Header Toolbar */}
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold text-[var(--ink)] sm:text-lg">
              {paper.title}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--paper-subtle)] px-2 py-0.5 font-mono text-xs text-[var(--ink-muted)]">
              <Clock className="h-3 w-3" />
              {formatTimer(elapsedSec)}
            </span>
          </div>

          {/* Part Tabs */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {paper.parts.reading && (
              <button
                type="button"
                onClick={() => switchPart("reading")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "reading"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>阅读 ({paper.parts.reading.units.length}篇)</span>
              </button>
            )}
            {paper.parts.listening && (
              <button
                type="button"
                onClick={() => switchPart("listening")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "listening"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>听力 ({paper.parts.listening.units.length}段)</span>
              </button>
            )}
            {paper.parts.writing && (
              <button
                type="button"
                onClick={() => switchPart("writing")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "writing"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <PenTool className="h-3.5 w-3.5" />
                <span>写作</span>
              </button>
            )}
            {paper.parts.translation && (
              <button
                type="button"
                onClick={() => switchPart("translation")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activePart === "translation"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                <span>翻译</span>
              </button>
            )}
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-1 text-xs">
            {(
              [
                { id: "practice", label: "做题态" },
                { id: "exam", label: "考试模式" },
                { id: "review", label: "复盘态" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  mode === m.id
                    ? "bg-[var(--accent)] text-white shadow-xs"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            title="清空本次草稿重做"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重做</span>
          </button>
        </div>
      </div>

      {/* Score Banner after submission */}
      {scoreReport && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-[var(--correct-soft)] px-5 py-4">
          <div className="flex items-center gap-3">
            <Award className="h-7 w-7 text-[var(--correct)]" />
            <div>
              <div className="text-sm font-bold text-[var(--correct)]">
                交卷判分完成 · 客观题正确 {scoreReport.objectiveCorrect} /{" "}
                {scoreReport.objectiveTotal} 题（正确率 {scoreReport.accuracyPercent}%）
              </div>
              <div className="mt-0.5 text-xs text-emerald-900/80">
                折合四级 710 分制估分约 <strong>{scoreReport.projectedTotal710}</strong>{" "}
                分
                {scoreReport.listeningScore248 !== null
                  ? `（听力 ${scoreReport.listeningScore248}/248.5`
                  : ""}
                {scoreReport.readingScore248 !== null
                  ? ` · 阅读 ${scoreReport.readingScore248}/248.5）`
                  : ""}
                · 错题已自动同步至错题本，现已切入复盘态（可查看双语、定位句与 AI 精讲）。
              </div>
            </div>
          </div>

          <Link
            href="/review"
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--correct)] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-95"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>去错题与生词本复盘</span>
          </Link>
        </div>
      )}

      {/* Sub-unit selector pills for Reading / Listening */}
      {activePart === "reading" && paper.parts.reading && (
        <div className="mb-4 flex flex-wrap gap-2">
          {paper.parts.reading.units.map((u) => {
            const uAnswered = u.questions.filter((q) => Boolean(answers[q.id])).length;
            const active = activeReadingUnit?.id === u.id;
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  setActiveUnitId(u.id);
                  setFocusedQuestionId(null);
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {u.sectionLabel} ({uAnswered}/{u.questions.length})
              </button>
            );
          })}
        </div>
      )}

      {activePart === "listening" && paper.parts.listening && (
        <div className="mb-4 flex flex-wrap gap-2">
          {paper.parts.listening.units.map((u) => {
            const uAnswered = u.questions.filter((q) => Boolean(answers[q.id])).length;
            const active = activeListeningUnit?.id === u.id;
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  setActiveUnitId(u.id);
                  setFocusedQuestionId(null);
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {u.sectionLabel} ({uAnswered}/{u.questions.length})
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content View */}
      {activePart === "reading" && activeReadingUnit && (
        <TokenReader
          paperId={paper.id}
          unit={activeReadingUnit}
          isReview={isReview}
          isExamMode={isExamMode}
          answers={answers}
          eliminated={eliminated}
          focusedQuestionId={focusedQuestionId}
          onSelectAnswer={handleSelectAnswer}
          onToggleEliminate={handleToggleEliminate}
          onWordClick={handleWordClick}
          onFocusQuestion={setFocusedQuestionId}
        />
      )}

      {activePart === "listening" && activeListeningUnit && (
        <ListeningPlayer
          paperId={paper.id}
          defaultAudioFile={paper.parts.listening?.audioFile}
          unit={activeListeningUnit}
          isReview={isReview}
          isExamMode={isExamMode}
          answers={answers}
          eliminated={eliminated}
          focusedQuestionId={focusedQuestionId}
          onSelectAnswer={handleSelectAnswer}
          onToggleEliminate={handleToggleEliminate}
          onWordClick={handleWordClick}
          onFocusQuestion={setFocusedQuestionId}
        />
      )}

      {activePart === "writing" && paper.parts.writing && (
        <WritingView
          section={paper.parts.writing}
          isReview={isReview}
          value={writingText}
          onChange={setWritingText}
          onWordClick={handleWordClick}
        />
      )}

      {activePart === "translation" && paper.parts.translation && (
        <TranslationView
          section={paper.parts.translation}
          isReview={isReview}
          value={translationText}
          onChange={setTranslationText}
          onWordClick={handleWordClick}
        />
      )}

      {/* Floating Dictionary Popover */}
      <WordPopover
        selected={selectedWord}
        paperId={paper.id}
        unitId={activeUnitId}
        onClose={() => setSelectedWord(null)}
      />

      {/* Sticky Bottom Answer Sheet */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--paper-border)] bg-[var(--paper-surface)]/95 shadow-lg backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
            {allObjectiveQuestions.map((q) => {
              const picked = answers[q.id];
              const isCurrent =
                activeUnitId === q.unitId && focusedQuestionId === q.id;
              let pillCls =
                "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)]";
              if (isReview) {
                pillCls =
                  picked === q.answer
                    ? "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)]"
                    : "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)]";
              } else if (picked) {
                pillCls =
                  "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-bold";
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => jumpToQuestion(q)}
                  className={`h-7 min-w-7 shrink-0 rounded-md border px-1.5 text-xs transition ${pillCls} ${
                    isCurrent ? "ring-2 ring-[var(--accent)]/40" : ""
                  }`}
                  title={`第 ${q.number} 题 (${q.part === "listening" ? "听力" : "阅读"})`}
                >
                  {q.number}
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="text-xs font-medium text-[var(--ink-muted)]">
              已答{" "}
              <strong className="text-[var(--ink)]">{answeredCount}</strong> /{" "}
              {allObjectiveQuestions.length}
            </span>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{isReview ? "再次交卷计分" : "交卷并判分"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
