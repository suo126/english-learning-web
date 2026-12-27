"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Lock,
  ShieldAlert,
  X,
} from "lucide-react";

export type MockStageId = "writing" | "listening" | "reading_translation";

export interface MockStageDef {
  id: MockStageId;
  label: string;
  durationSec: number;
  allowedParts: Array<"writing" | "listening" | "reading" | "translation">;
  defaultPart: "writing" | "listening" | "reading" | "translation";
}

export function buildOfficialMockStages(presence: {
  writing: boolean;
  listening: boolean;
  reading: boolean;
  translation: boolean;
}): MockStageDef[] {
  const stages: MockStageDef[] = [];
  if (presence.writing) {
    stages.push({
      id: "writing",
      label: "一、写作",
      durationSec: 30 * 60,
      allowedParts: ["writing"],
      defaultPart: "writing",
    });
  }
  if (presence.listening) {
    stages.push({
      id: "listening",
      label: "二、听力",
      durationSec: 25 * 60,
      allowedParts: ["listening"],
      defaultPart: "listening",
    });
  }
  if (presence.reading || presence.translation) {
    const allowed: Array<"reading" | "translation"> = [];
    if (presence.reading) allowed.push("reading");
    if (presence.translation) allowed.push("translation");
    const durationMin =
      (presence.reading ? 40 : 0) + (presence.translation ? 30 : 0);
    stages.push({
      id: "reading_translation",
      label:
        presence.reading && presence.translation
          ? "三、阅读 + 翻译"
          : presence.reading
            ? "三、阅读理解"
            : "三、段落翻译",
      durationSec: durationMin * 60,
      allowedParts: allowed,
      defaultPart: presence.reading ? "reading" : "translation",
    });
  }
  return stages;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

interface TimedMockExamBarProps {
  stages: MockStageDef[];
  stageIndex: number;
  paused: boolean;
  onAdvanceStage: (nextIndex: number) => void;
  onFinishAllStages: () => void;
  onExit: () => void;
}

export function TimedMockExamBar({
  stages,
  stageIndex,
  paused,
  onAdvanceStage,
  onFinishAllStages,
  onExit,
}: TimedMockExamBarProps) {
  const currentStage = stages[stageIndex] ?? stages[0];
  const [remainingSec, setRemainingSec] = useState(
    () => currentStage?.durationSec ?? 0
  );
  const expiredRef = useRef(false);

  // Reset countdown when moving to a new stage
  useEffect(() => {
    if (!currentStage) return;
    setRemainingSec(currentStage.durationSec);
    expiredRef.current = false;
  }, [stageIndex, currentStage]);

  useEffect(() => {
    if (!currentStage || paused) return;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [currentStage, paused]);

  // Handle stage expiration cleanly outside state updater
  useEffect(() => {
    if (!currentStage || remainingSec > 0 || expiredRef.current) return;
    expiredRef.current = true;
    if (stageIndex < stages.length - 1) {
      onAdvanceStage(stageIndex + 1);
    } else {
      onFinishAllStages();
    }
  }, [
    currentStage,
    remainingSec,
    stageIndex,
    stages.length,
    onAdvanceStage,
    onFinishAllStages,
  ]);

  const isWarning = remainingSec <= 10 * 60 && remainingSec > 60;
  const isCritical = remainingSec <= 60;
  const isLastStage = stageIndex >= stages.length - 1;

  const progressPct = useMemo(() => {
    if (!currentStage || currentStage.durationSec <= 0) return 0;
    return Math.min(
      100,
      Math.max(
        0,
        Math.round(
          ((currentStage.durationSec - remainingSec) / currentStage.durationSec) *
            100
        )
      )
    );
  }, [currentStage, remainingSec]);

  if (!currentStage) return null;

  return (
    <div
      className={`mb-4 rounded-2xl border p-3.5 shadow-xs transition sm:px-4 ${
        isCritical
          ? "border-rose-300 bg-rose-50/90"
          : isWarning
            ? "border-amber-300 bg-amber-50/85"
            : "border-[var(--accent)]/35 bg-[var(--accent-soft)]/50"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ink)] px-2.5 py-0.5 text-[11px] font-bold text-white">
            <ShieldAlert className="h-3 w-3 text-amber-300" />
            <span>1:1 官方四级分阶段模考</span>
          </span>

          {/* Stage Stepper */}
          <div className="flex flex-wrap items-center gap-1.5">
            {stages.map((st, idx) => {
              const done = idx < stageIndex;
              const active = idx === stageIndex;
              return (
                <span
                  key={st.id}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                    active
                      ? "bg-[var(--accent)] text-white"
                      : done
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-white/70 text-[var(--ink-muted)]"
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : !active ? (
                    <Lock className="h-2.5 w-2.5 opacity-60" />
                  ) : null}
                  <span>{st.label}</span>
                </span>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-bold ${
              isCritical
                ? "border-rose-300 bg-white text-rose-700"
                : isWarning
                  ? "border-amber-300 bg-white text-amber-800"
                  : "border-[var(--paper-border)] bg-white text-[var(--ink)]"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>本阶段剩余 {formatClock(remainingSec)}</span>
          </div>

          {!isLastStage ? (
            <button
              type="button"
              onClick={() => onAdvanceStage(stageIndex + 1)}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-[var(--ink)] px-3 py-1 text-xs font-semibold text-white transition hover:bg-[var(--accent)] sm:min-h-0"
            >
              <span>进入下一阶段</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onFinishAllStages}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-[var(--correct)] px-3 py-1 text-xs font-semibold text-white transition hover:brightness-95 sm:min-h-0"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>完成模考交卷</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[var(--paper-border)] bg-white p-1 text-[var(--ink-muted)] hover:text-[var(--wrong)] sm:min-h-0 sm:min-w-0"
            title="退出分阶段限制（保留当前作答）"
            aria-label="退出分阶段模考"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Stage Progress Bar */}
      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/80">
        <div
          className={`h-full rounded-full transition-all ${
            isCritical
              ? "bg-rose-500"
              : isWarning
                ? "bg-amber-500"
                : "bg-[var(--accent)]"
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
