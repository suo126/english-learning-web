"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { Paper } from "@/lib/schema/paper";
import type { PaperAudioRuntimeStatus } from "@/lib/papers/audio";
import type { ClientPaper, PaperCompleteness } from "@/lib/papers/types";
import { PracticeWorkspace } from "./PracticeWorkspace";

export interface PaperAudioInfo {
  status: PaperAudioRuntimeStatus;
  audioUrl: string | null;
  durationSec: number | null;
}

interface AttemptRow {
  id: string;
  scope: string;
  mode: string;
  answersJson: string;
  eliminatedJson?: string | null;
  objectiveCorrect: number;
  objectiveTotal: number;
  estimatedScore: number | null;
  submittedAt: string;
}

interface WrongRow {
  id?: number;
  questionId: string;
  unitId: string;
  status: string;
  errorTags: string | string[];
}

interface PaperPayload {
  paper: Paper;
  audio?: PaperAudioInfo;
}

interface MePaperPayload {
  userId?: string;
  attempts: AttemptRow[];
  wrongQuestionIds: string[];
  paperWrongs: WrongRow[];
  draft: null;
}

interface PracticePaperClientProps {
  paperId: string;
  initialPaper: ClientPaper;
}

/**
 * The page shell is static: only the sanitized paper (no answers) is inlined at
 * build time. Paper content and personal progress are fetched in parallel after
 * paint, so the RSC payload never carries an answer key or user-specific state.
 */
export function PracticePaperClient({
  paperId,
  initialPaper,
}: PracticePaperClientProps) {
  const [paperPayload, setPaperPayload] = useState<PaperPayload | null>(null);
  const [mePayload, setMePayload] = useState<MePaperPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    const encodedId = encodeURIComponent(paperId);

    Promise.all([
      fetch(`/api/papers/${encodedId}`, { cache: "no-store" }).then(
        async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()) as PaperPayload;
        }
      ),
      fetch(`/api/me/paper?paperId=${encodedId}`, { cache: "no-store" })
        .then(async (res) =>
          res.ok ? ((await res.json()) as MePaperPayload) : null
        )
        .catch(() => null),
    ])
      .then(([paperData, meData]) => {
        if (!alive) return;
        setPaperPayload(paperData);
        setMePayload(meData);
      })
      .catch(() => {
        if (alive) setError("试卷加载失败，请检查网络后重试。");
      });

    return () => {
      alive = false;
    };
  }, [paperId, reloadToken]);

  if (paperPayload) {
    const rawAttempts = mePayload?.attempts ?? [];
    const attemptRows = rawAttempts.map((row) => ({
      id: row.id,
      scope: row.scope,
      mode: row.mode,
      answersJson: row.answersJson,
      objectiveCorrect: row.objectiveCorrect,
      objectiveTotal: row.objectiveTotal,
      estimatedScore: row.estimatedScore,
      submittedAt: row.submittedAt,
    }));
    const latestAttempt = rawAttempts[0]
      ? {
          ...attemptRows[0],
          eliminatedJson: rawAttempts[0].eliminatedJson ?? "{}",
        }
      : null;
    const paperWrongs = mePayload?.paperWrongs ?? [];
    const unresolvedWrongs = paperWrongs
      .filter((w) => w.status === "unresolved")
      .map((w) => ({ questionId: w.questionId, unitId: w.unitId }));

    return (
      <PracticeWorkspace
        paper={paperPayload.paper}
        audio={paperPayload.audio}
        completeness={initialPaper.completeness as PaperCompleteness}
        latestAttempt={latestAttempt}
        paperAttempts={attemptRows}
        initialUnresolvedWrongs={unresolvedWrongs}
        initialPaperWrongs={paperWrongs}
        contentHash={initialPaper.contentHash}
        userId={mePayload?.userId}
      />
    );
  }

  const counts = initialPaper.parts;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-8">
        <p className="text-xs font-medium text-[var(--ink-muted)]">
          {initialPaper.examType.toUpperCase()} · {initialPaper.year} 年{" "}
          {initialPaper.month} 月 · 第 {initialPaper.setNumber} 套
        </p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--ink)]">
          {initialPaper.title}
        </h1>
        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          {counts.reading && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              阅读{" "}
              {counts.reading.units.reduce(
                (sum, unit) => sum + unit.questions.length,
                0
              )}{" "}
              题
            </span>
          )}
          {counts.listening && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              听力{" "}
              {counts.listening.units.reduce(
                (sum, unit) => sum + unit.questions.length,
                0
              )}{" "}
              题
            </span>
          )}
          {counts.writing && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              写作
            </span>
          )}
          {counts.translation && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              翻译
            </span>
          )}
        </div>

        <div className="mt-6 flex items-center gap-2 text-sm text-[var(--ink-muted)]">
          {error ? (
            <>
              <span className="text-[var(--wrong)]">{error}</span>
              <button
                type="button"
                onClick={() => setReloadToken((v) => v + 1)}
                className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                重试
              </button>
            </>
          ) : (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在加载试卷与你的作答记录…</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
