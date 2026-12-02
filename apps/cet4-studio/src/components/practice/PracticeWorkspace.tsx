"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Headphones,
  Languages,
  LayoutGrid,
  Loader2,
  PenTool,
  RotateCcw,
  Send,
  X,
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
  groupKey: string;
  groupLabel: string;
}

interface AnswerSheetGroup {
  key: string;
  label: string;
  questions: FlatNavQuestion[];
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

  // Build ordered objective question index + grouped sections for bottom answer sheet
  const { allObjectiveQuestions, answerSheetGroups } = useMemo(() => {
    const list: FlatNavQuestion[] = [];
    const groupMap = new Map<string, AnswerSheetGroup>();

    const pushToGroup = (q: FlatNavQuestion) => {
      list.push(q);
      let g = groupMap.get(q.groupKey);
      if (!g) {
        g = { key: q.groupKey, label: q.groupLabel, questions: [] };
        groupMap.set(q.groupKey, g);
      }
      g.questions.push(q);
    };

    paper.parts.listening?.units.forEach((u) => {
      u.questions.forEach((q) => {
        pushToGroup({
          id: q.id,
          number: q.number,
          answer: q.answer,
          part: "listening",
          unitId: u.id,
          groupKey: "listening",
          groupLabel: "听力理解",
        });
      });
    });

    paper.parts.reading?.units.forEach((u) => {
      const groupKey =
        u.type === "banked_cloze"
          ? "reading-banked"
          : u.type === "long_reading"
            ? "reading-long"
            : "reading-careful";
      const groupLabel =
        u.type === "banked_cloze"
          ? "选词填空"
          : u.type === "long_reading"
            ? "长篇阅读匹配"
            : "仔细阅读";
      u.questions.forEach((q) => {
        pushToGroup({
          id: q.id,
          number: q.number,
          answer: q.answer,
          part: "reading",
          unitId: u.id,
          groupKey,
          groupLabel,
        });
      });
    });

    return {
      allObjectiveQuestions: list,
      answerSheetGroups: Array.from(groupMap.values()),
    };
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
  const [submittingScope, setSubmittingScope] = useState<"full" | "unit" | null>(
    null
  );
  const [scoreReport, setScoreReport] = useState<ScoreReport | null>(null);
  const [lastSubmitMeta, setLastSubmitMeta] = useState<{
    scope: "full" | "unit";
    unitLabel?: string;
  } | null>(null);
  const [selectedWord, setSelectedWord] = useState<SelectedWordState | null>(
    null
  );
  const [sheetOpen, setSheetOpen] = useState(false);

  const hydratedRef = useRef(false);
  const storageKey = `cet4-draft:${paper.id}`;

  // Sync state when navigating to same paper with new search params (e.g. from /review deep links)
  const searchParamsKey = searchParams.toString();
  useEffect(() => {
    setActivePart(initialSelection.part);
    setActiveUnitId(initialSelection.unitId);
    setMode(initialSelection.mode);
    setFocusedQuestionId(initialSelection.focusQuestionId);
  }, [searchParamsKey, initialSelection]);

  // Remember most recently visited paper for TopNav and Home quick-resume
  useEffect(() => {
    try {
      localStorage.setItem("cet4-last-paper", paper.id);
    } catch {
      // ignore storage errors
    }
  }, [paper.id]);

  // Close Answer Sheet drawer on Escape
  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  // Hydrate answers from localStorage draft OR latest saved SQLite attempt
  useEffect(() => {
    hydratedRef.current = false;
    try {
      const savedRaw = localStorage.getItem(storageKey);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw) as {
          answers?: Record<string, string>;
          eliminated?: Record<string, string[]>;
          writingText?: string;
          translationText?: string;
          elapsedSec?: number;
        };
        if (parsed.answers) setAnswers(parsed.answers);
        if (parsed.eliminated) setEliminated(parsed.eliminated);
        if (typeof parsed.writingText === "string")
          setWritingText(parsed.writingText);
        if (typeof parsed.translationText === "string")
          setTranslationText(parsed.translationText);
        if (typeof parsed.elapsedSec === "number" && parsed.elapsedSec >= 0)
          setElapsedSec(parsed.elapsedSec);
        hydratedRef.current = true;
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
    hydratedRef.current = true;
  }, [storageKey, latestAttempt]);

  // Persist draft locally only AFTER hydration completes (avoids overwriting existing draft on mount)
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          answers,
          eliminated,
          writingText,
          translationText,
          elapsedSec,
        })
      );
    } catch {
      // ignore quota error
    }
  }, [storageKey, answers, eliminated, writingText, translationText, elapsedSec]);

  // Timer ticks only when actively doing practice/exam
  useEffect(() => {
    if (mode === "review") return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  // Keep URL query synchronized gently so refreshing preserves part & unit
  const syncUrlLocation = useCallback(
    (part: ActivePartKey, unitId: string, nextMode?: WorkspaceMode) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      url.searchParams.set("part", part);
      if (unitId) {
        url.searchParams.set("unit", unitId);
      } else {
        url.searchParams.delete("unit");
      }
      url.searchParams.delete("q");
      const targetMode = nextMode ?? mode;
      if (targetMode === "review" || targetMode === "exam") {
        url.searchParams.set("mode", targetMode);
      } else {
        url.searchParams.delete("mode");
      }
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    },
    [mode]
  );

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
    setFocusedQuestionId(null);
    let nextUnitId = "";
    if (part === "reading") {
      nextUnitId = paper.parts.reading?.units[0]?.id ?? "";
    } else if (part === "listening") {
      nextUnitId = paper.parts.listening?.units[0]?.id ?? "";
    } else if (part === "writing") {
      nextUnitId = paper.parts.writing?.id ?? "part1-writing";
    } else if (part === "translation") {
      nextUnitId = paper.parts.translation?.id ?? "part4-translation";
    }
    setActiveUnitId(nextUnitId);
    syncUrlLocation(part, nextUnitId);
  };

  const handleModeChange = (nextMode: WorkspaceMode) => {
    if (nextMode === mode) return;
    if (mode === "exam" && nextMode === "review" && !scoreReport) {
      const ok = window.confirm(
        "当前处于考试模式且尚未交卷，提前进入复盘态将显示答案与解析，确认继续吗？"
      );
      if (!ok) return;
    }
    setMode(nextMode);
    setSelectedWord(null);
    syncUrlLocation(activePart, activeUnitId, nextMode);
  };

  const jumpToQuestion = (q: FlatNavQuestion) => {
    setActivePart(q.part);
    setActiveUnitId(q.unitId);
    setFocusedQuestionId(q.id);
    setSelectedWord(null);
    setSheetOpen(false);
    syncUrlLocation(q.part, q.unitId);
  };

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

  const activeObjectiveUnit = activeReadingUnit ?? activeListeningUnit ?? null;
  const currentUnitQuestions = useMemo(() => {
    if (!activeObjectiveUnit) return [];
    return allObjectiveQuestions.filter(
      (q) => q.unitId === activeObjectiveUnit.id
    );
  }, [allObjectiveQuestions, activeObjectiveUnit]);

  const answeredCount = allObjectiveQuestions.filter(
    (q) => Boolean(answers[q.id])
  ).length;
  const currentUnitAnsweredCount = currentUnitQuestions.filter(
    (q) => Boolean(answers[q.id])
  ).length;

  const hasMultipleObjectiveUnits =
    (paper.parts.reading?.units.length ?? 0) +
      (paper.parts.listening?.units.length ?? 0) >
    1;

  const handleSubmit = async (targetScope: "full" | "unit") => {
    const isUnitSubmit = targetScope === "unit" && activeObjectiveUnit !== null;

    if (isUnitSubmit && activeObjectiveUnit) {
      const unitTotal = currentUnitQuestions.length;
      const unitUnanswered = unitTotal - currentUnitAnsweredCount;
      if (currentUnitAnsweredCount === 0) {
        if (
          !window.confirm(
            `本篇（${activeObjectiveUnit.sectionLabel}）尚未勾选任何选项，确认直接提交查看答案与解析吗？`
          )
        ) {
          return;
        }
      } else if (unitUnanswered > 0) {
        if (
          !window.confirm(
            `本篇已完成 ${currentUnitAnsweredCount}/${unitTotal} 题，还有 ${unitUnanswered} 题未作答。确认现在提交本篇判分吗？（未作答题目不会计入错题本）`
          )
        ) {
          return;
        }
      }
    } else {
      const total = allObjectiveQuestions.length;
      const unanswered = total - answeredCount;
      if (answeredCount === 0) {
        if (
          !window.confirm(
            "当前尚未勾选任何客观题选项，确认直接整卷交卷并进入复盘态吗？"
          )
        ) {
          return;
        }
      } else if (unanswered > 0) {
        if (
          !window.confirm(
            `当前已完成 ${answeredCount}/${total} 道客观题，还有 ${unanswered} 题未作答。确认现在整卷交卷判分吗？（未作答题目不会计入错题本）`
          )
        ) {
          return;
        }
      }
    }

    setSubmittingScope(isUnitSubmit ? "unit" : "full");
    try {
      const scopeValue =
        isUnitSubmit && activeObjectiveUnit ? activeObjectiveUnit.id : "full";
      const res = await fetch("/api/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: paper.id,
          scope: scopeValue,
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
      setLastSubmitMeta({
        scope: isUnitSubmit ? "unit" : "full",
        unitLabel: isUnitSubmit ? activeObjectiveUnit?.sectionLabel : undefined,
      });
      setMode("review");
      setSheetOpen(false);
      syncUrlLocation(activePart, activeUnitId, "review");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      alert("提交判分失败，请检查本地服务状态。");
    } finally {
      setSubmittingScope(null);
    }
  };

  const handleReset = () => {
    if (
      !window.confirm(
        "确定清空当前作答记录（含作文与翻译草稿）重新做一遍吗？（历史成绩和错题本仍会保留）"
      )
    ) {
      return;
    }
    setAnswers({});
    setEliminated({});
    setWritingText("");
    setTranslationText("");
    setScoreReport(null);
    setLastSubmitMeta(null);
    setElapsedSec(0);
    setMode("practice");
    setSheetOpen(false);
    localStorage.removeItem(storageKey);
    syncUrlLocation(activePart, activeUnitId, "practice");
  };

  const isReview = mode === "review";
  const isExamMode = mode === "exam";
  const submitting = submittingScope !== null;

  return (
    <div
      className="mx-auto max-w-7xl px-4 pb-28 pt-4 sm:px-6"
      onClick={() => {
        if (selectedWord) setSelectedWord(null);
        if (sheetOpen) setSheetOpen(false);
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
                onClick={() => handleModeChange(m.id)}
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
            <Award className="h-7 w-7 shrink-0 text-[var(--correct)]" />
            <div>
              <div className="text-sm font-bold text-[var(--correct)]">
                {lastSubmitMeta?.scope === "unit"
                  ? `本篇判分完成（${lastSubmitMeta.unitLabel ?? "单篇练习"}）· 正确 ${scoreReport.objectiveCorrect} / ${scoreReport.objectiveTotal} 题（正确率 ${scoreReport.accuracyPercent}%）`
                  : `整卷判分完成 · 客观题正确 ${scoreReport.objectiveCorrect} / ${scoreReport.objectiveTotal} 题（正确率 ${scoreReport.accuracyPercent}%）`}
              </div>
              <div className="mt-0.5 text-xs text-emerald-900/80">
                {lastSubmitMeta?.scope === "unit" ? (
                  <>
                    本次为单篇精练判分，仅将已作答的错题同步至错题本（未作答题目不污染错题本），现已切入复盘态。
                  </>
                ) : (
                  <>
                    折合四级 710 分制估分约{" "}
                    <strong>{scoreReport.projectedTotal710}</strong> 分
                    {scoreReport.listeningScore248 !== null
                      ? `（听力 ${scoreReport.listeningScore248}/248.5`
                      : ""}
                    {scoreReport.readingScore248 !== null
                      ? `${scoreReport.listeningScore248 !== null ? " · " : "（"}阅读 ${scoreReport.readingScore248}/248.5）`
                      : scoreReport.listeningScore248 !== null
                        ? "）"
                        : ""}
                    · 已作答的错题已自动同步至错题本，现已切入复盘态。
                  </>
                )}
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
                  syncUrlLocation("reading", u.id);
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
                  syncUrlLocation("listening", u.id);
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
          paperId={paper.id}
          section={paper.parts.writing}
          isReview={isReview}
          isExamMode={isExamMode}
          value={writingText}
          onChange={setWritingText}
          onWordClick={handleWordClick}
        />
      )}

      {activePart === "translation" && paper.parts.translation && (
        <TranslationView
          paperId={paper.id}
          section={paper.parts.translation}
          isReview={isReview}
          isExamMode={isExamMode}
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

      {/* Expandable Section-Grouped Answer Sheet Drawer */}
      {sheetOpen && (
        <div
          role="dialog"
          aria-label="全卷答题卡"
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-3 bottom-[4.25rem] z-40 mx-auto max-w-4xl rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl ring-1 ring-black/5 sm:inset-x-6 sm:p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-bold text-[var(--ink)]">
                答题卡总览（已答 {answeredCount} / {allObjectiveQuestions.length}）
              </span>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                {isReview ? (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[var(--correct)]" />
                      答对
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[var(--wrong)]" />
                      答错/未答
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />
                      已答
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm border border-[var(--paper-border)] bg-[var(--paper-bg)]" />
                      未答
                    </span>
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
              aria-label="收起答题卡"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="max-h-[52vh] space-y-3.5 overflow-y-auto pr-1">
            {answerSheetGroups.map((group) => {
              const gAnswered = group.questions.filter((q) =>
                Boolean(answers[q.id])
              ).length;
              return (
                <div key={group.key}>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--ink)]">
                      {group.label}
                    </span>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {gAnswered}/{group.questions.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.questions.map((q) => {
                      const picked = answers[q.id];
                      const isCurrent =
                        activeUnitId === q.unitId && focusedQuestionId === q.id;
                      let pillCls =
                        "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-[var(--accent)]";
                      if (isReview) {
                        pillCls =
                          picked === q.answer
                            ? "border-[var(--correct)] bg-[var(--correct-soft)] text-[var(--correct)] font-bold"
                            : "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)] font-bold";
                      } else if (picked) {
                        pillCls =
                          "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-bold";
                      }

                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => jumpToQuestion(q)}
                          className={`h-8 min-w-8 rounded-lg border px-2 text-xs transition ${pillCls} ${
                            isCurrent ? "ring-2 ring-[var(--accent)]/50" : ""
                          }`}
                          title={`第 ${q.number} 题（${group.label}）`}
                        >
                          {q.number}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Sticky Bottom Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--paper-border)] bg-[var(--paper-surface)]/95 shadow-lg backdrop-blur"
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6">
          {/* Left: Answer Sheet Drawer Toggle + Current Unit Pills (sm+) */}
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setSheetOpen((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                sheetOpen
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>
                答题卡{" "}
                <strong className="font-mono">
                  {answeredCount}/{allObjectiveQuestions.length}
                </strong>
              </span>
              {sheetOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>

            {currentUnitQuestions.length > 0 && (
              <div className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5 sm:flex">
                <span className="mr-1 shrink-0 text-[11px] font-medium text-[var(--ink-muted)]">
                  本篇:
                </span>
                {currentUnitQuestions.map((q) => {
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
                      title={`第 ${q.number} 题`}
                    >
                      {q.number}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Dual-scope Submit Buttons */}
          <div className="flex shrink-0 items-center gap-2">
            {activeObjectiveUnit && hasMultipleObjectiveUnits && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit("unit")}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95 disabled:opacity-50"
                title={`仅判分当前篇目（${activeObjectiveUnit.sectionLabel}，${currentUnitAnsweredCount}/${currentUnitQuestions.length}）`}
              >
                {submittingScope === "unit" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>提交本篇</span>
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit("full")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50 sm:px-4"
            >
              {submittingScope === "full" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{isReview ? "再次整卷交卷" : "整卷交卷"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
