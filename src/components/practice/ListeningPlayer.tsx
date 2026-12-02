"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Crosshair,
  Eye,
  EyeOff,
  Headphones,
  Languages,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Strikethrough,
  XCircle,
} from "lucide-react";
import type { ListeningUnit, Sentence } from "@/lib/schema/paper";
import { AiExplainBox } from "./AiExplainBox";
import { TokenizedText } from "./TokenizedText";

interface ListeningPlayerProps {
  paperId: string;
  defaultAudioFile?: string;
  unit: ListeningUnit;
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

const SPEEDS = [0.75, 1.0, 1.25, 1.5];

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function ListeningPlayer({
  paperId,
  defaultAudioFile,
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
}: ListeningPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const allSentences = useMemo<Sentence[]>(
    () => unit.transcript.flatMap((p) => p.sentences),
    [unit.transcript]
  );

  // Detect whether this unit has sentence-level timestamps
  const hasSentenceTimestamps = useMemo(
    () =>
      allSentences.some(
        (s) => s.startMs !== undefined && s.endMs !== undefined
      ),
    [allSentences]
  );

  const hasAnyZh = useMemo(
    () => allSentences.some((s) => Boolean(s.zh)),
    [allSentences]
  );

  // Unit-level standalone audio plays from 0ms to natural end unless explicit offsets are given
  const isStandaloneUnitAudio =
    Boolean(unit.audioFile?.trim()) &&
    unit.audioStartMs === undefined &&
    unit.audioEndMs === undefined;

  // Shared full-paper continuous audio (e.g., 25-min MP3 shared across 8 units without offsets):
  // switching between listening units MUST preserve playback progress & play state!
  const isSharedContinuousTrack =
    !unit.audioFile?.trim() &&
    Boolean(defaultAudioFile?.trim()) &&
    unit.audioStartMs === undefined &&
    unit.audioEndMs === undefined;

  const sliceStartSec = isStandaloneUnitAudio || isSharedContinuousTrack
    ? 0
    : (unit.audioStartMs ?? 0) / 1000;
  const sliceEndSec = isStandaloneUnitAudio || isSharedContinuousTrack
    ? null
    : unit.audioEndMs !== undefined
      ? unit.audioEndMs / 1000
      : null;

  const audioFile = unit.audioFile?.trim() || defaultAudioFile?.trim() || "";
  const hasAudio = audioFile.length > 0;
  const audioSrc = hasAudio
    ? `/api/papers/${encodeURIComponent(paperId)}/audio?file=${encodeURIComponent(audioFile)}`
    : "";

  const prevAudioSrcRef = useRef<string>(audioSrc);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(sliceStartSec);
  const [totalDurationSec, setTotalDurationSec] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1.0);

  // Blind listening mask: default ON during practice/exam ONLY when audio exists
  const [blindMask, setBlindMask] = useState(hasAudio && !isReview);
  const [peekedIds, setPeekedIds] = useState<Record<string, boolean>>({});
  const [showZh, setShowZh] = useState(false);

  // Sentence-loop state (when hasSentenceTimestamps is true)
  const [loopSentenceId, setLoopSentenceId] = useState<string | null>(null);

  // Manual A-B loop state (graceful fallback when timestamps are missing)
  const [pointA, setPointA] = useState<number | null>(null);
  const [pointB, setPointB] = useState<number | null>(null);
  const [abLoopActive, setAbLoopActive] = useState(false);

  const [highlightedSentenceIds, setHighlightedSentenceIds] = useState<string[]>(
    []
  );

  // Reset duration & audio playback ONLY when switching to a genuinely different audio file
  useEffect(() => {
    if (prevAudioSrcRef.current !== audioSrc) {
      prevAudioSrcRef.current = audioSrc;
      setTotalDurationSec(0);
      setAudioError(null);
      setIsPlaying(false);
      setCurrentSec(sliceStartSec);
      setPointA(null);
      setPointB(null);
      setAbLoopActive(false);
    }
  }, [audioSrc, sliceStartSec]);

  // Reset per-unit transcript UI when unit changes; keep continuous shared audio playing!
  useEffect(() => {
    const audio = audioRef.current;
    if (!isSharedContinuousTrack) {
      if (audio) {
        audio.pause();
        if (audio.readyState >= 1) {
          audio.currentTime = sliceStartSec;
        }
      }
      setIsPlaying(false);
      setCurrentSec(sliceStartSec);
      setPointA(null);
      setPointB(null);
      setAbLoopActive(false);
    }
    setLoopSentenceId(null);
    setPeekedIds({});
    setHighlightedSentenceIds([]);
  }, [unit.id, isSharedContinuousTrack, sliceStartSec]);

  // Sync default blind mask when toggling review/practice without interrupting shared audio
  useEffect(() => {
    setBlindMask(hasAudio && !isReview);
  }, [isReview, hasAudio]);

  // Keep playbackRate synced
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  // Focus question on deep link / answer sheet click
  useEffect(() => {
    if (!focusedQuestionId) return;
    const el = questionRefs.current[focusedQuestionId];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (isReview) {
      const q = unit.questions.find((item) => item.id === focusedQuestionId);
      const evIds = q?.evidenceSentenceIds ?? [];
      if (evIds.length > 0) {
        setHighlightedSentenceIds(evIds);
      }
    }
  }, [focusedQuestionId, isReview, unit.questions]);

  const durationReady = sliceEndSec !== null || totalDurationSec > 0;
  const effectiveEndSec =
    sliceEndSec ?? (totalDurationSec > 0 ? totalDurationSec : sliceStartSec + 1);
  const unitDurationSec = Math.max(1, effectiveEndSec - sliceStartSec);
  const relativeSec = Math.max(
    0,
    Math.min(unitDurationSec, currentSec - sliceStartSec)
  );

  const activeSentenceId = useMemo(() => {
    if (!hasSentenceTimestamps) return null;
    const ms = currentSec * 1000;
    const hit = allSentences.find(
      (s) =>
        s.startMs !== undefined &&
        s.endMs !== undefined &&
        ms >= s.startMs - 80 &&
        ms <= s.endMs + 120
    );
    return hit?.id ?? null;
  }, [hasSentenceTimestamps, currentSec, allSentences]);

  const handleTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const t = audio.currentTime;
    setCurrentSec(t);

    // 1. Single-sentence loop (timestamped mode)
    if (hasSentenceTimestamps && loopSentenceId) {
      const target = allSentences.find((s) => s.id === loopSentenceId);
      if (target?.startMs !== undefined && target?.endMs !== undefined) {
        if (t >= target.endMs / 1000) {
          audio.currentTime = target.startMs / 1000;
          return;
        }
      }
    }

    // 2. Manual A-B loop (fallback mode)
    if (
      !hasSentenceTimestamps &&
      abLoopActive &&
      pointA !== null &&
      pointB !== null &&
      pointB > pointA
    ) {
      if (t >= pointB || t < pointA - 0.25) {
        audio.currentTime = pointA;
        return;
      }
    }

    // 3. Respect unit audio slice end
    if (sliceEndSec !== null && t >= sliceEndSec) {
      audio.pause();
      audio.currentTime = sliceStartSec;
      setIsPlaying(false);
    }
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      if (audio.readyState === 0) {
        audio.load();
      }
      if (
        !isSharedContinuousTrack &&
        (audio.currentTime < sliceStartSec ||
          (sliceEndSec !== null && audio.currentTime >= sliceEndSec - 0.1))
      ) {
        audio.currentTime = sliceStartSec;
      }
      audio.playbackRate = speed;
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setAudioError(null);
        })
        .catch(() => {
          setIsPlaying(false);
          setAudioError("浏览器未能开始播放，请再次点击播放或检查音量设置。");
        });
    }
  };

  const seekRelativeToUnit = (relSec: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(unitDurationSec, relSec));
    audio.currentTime = sliceStartSec + clamped;
    setCurrentSec(sliceStartSec + clamped);
  };

  const nudgeSec = (delta: number) => {
    seekRelativeToUnit(relativeSec + delta);
  };

  const playSentence = (sentence: Sentence, loop = false) => {
    if (sentence.startMs === undefined) return;
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = sentence.startMs / 1000;
    setCurrentSec(sentence.startMs / 1000);
    setLoopSentenceId(loop ? sentence.id : null);
    audio.playbackRate = speed;
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => {});
  };

  const replayEvidence = (sentenceIds: string[]) => {
    setHighlightedSentenceIds(sentenceIds);
    if (!hasSentenceTimestamps || sentenceIds.length === 0) return;
    const target = allSentences.find((s) => s.id === sentenceIds[0]);
    if (target && target.startMs !== undefined) {
      // Reveal if masked so user can study the evidence sentence
      setPeekedIds((prev) => ({ ...prev, [target.id]: true }));
      playSentence(target, false);
    }
  };

  const handleSetPointA = () => {
    const abs = sliceStartSec + relativeSec;
    setPointA(abs);
    if (pointB !== null && pointB <= abs) {
      setPointB(null);
      setAbLoopActive(false);
    }
  };

  const handleSetPointB = () => {
    const abs = sliceStartSec + relativeSec;
    if (pointA === null) {
      setPointA(sliceStartSec);
    }
    const effectiveA = pointA ?? sliceStartSec;
    if (abs > effectiveA + 0.3) {
      setPointB(abs);
      setAbLoopActive(true);
      if (audioRef.current) {
        audioRef.current.currentTime = effectiveA;
        audioRef.current
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => {});
      }
    }
  };

  const clearAbLoop = () => {
    setPointA(null);
    setPointB(null);
    setAbLoopActive(false);
  };

  const allowWordLookup = !isExamMode || isReview;
  const hideScriptCompletely = hasAudio && isExamMode && !isReview;

  const pointAPercent =
    pointA !== null
      ? Math.max(0, Math.min(100, ((pointA - sliceStartSec) / unitDurationSec) * 100))
      : null;
  const pointBPercent =
    pointB !== null
      ? Math.max(0, Math.min(100, ((pointB - sliceStartSec) / unitDurationSec) * 100))
      : null;

  return (
    <div className="space-y-4">
      {/* Hidden native audio element — mounted only when audioFile exists */}
      {hasAudio && (
        <audio
          key={audioSrc}
          ref={audioRef}
          src={audioSrc}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setTotalDurationSec(el.duration);
            }
            el.playbackRate = speed;
            if (sliceStartSec > 0) {
              el.currentTime = sliceStartSec;
            }
            setAudioError(null);
          }}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setTotalDurationSec(d);
            }
          }}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentSec(sliceStartSec);
          }}
          onError={() => {
            setIsPlaying(false);
            setAudioError(`音频加载失败：${audioFile}`);
          }}
        />
      )}

      {/* Audio Control Bar (sticky so controls stay reachable while scrolling questions) */}
      <section className="sticky top-14 z-20 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)]/95 p-3.5 shadow-sm backdrop-blur sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Headphones className="h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--accent)]">
                  {unit.sectionLabel}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    !hasAudio
                      ? "bg-amber-50 text-amber-800"
                      : hasSentenceTimestamps
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-[var(--paper-subtle)] text-[var(--ink-muted)]"
                  }`}
                >
                  {!hasAudio
                    ? "暂无音频 · 仅显示原文与题目"
                    : hasSentenceTimestamps
                      ? "句级同步 · 点句跳转与单句循环"
                      : "手动 A-B 复读模式"}
                </span>
                {hasAudio && isSharedContinuousTrack && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    整卷连续音轨 · 切篇不断播
                  </span>
                )}
                {hasAudio && isStandaloneUnitAudio && (
                  <span className="rounded-full bg-[var(--paper-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                    {audioFile}
                  </span>
                )}
              </div>
              <h2 className="text-base font-bold text-[var(--ink)]">
                {unit.title}
              </h2>
            </div>
          </div>

          {/* Speed + Script Mask + Bilingual Toggles */}
          <div className="flex flex-wrap items-center gap-2">
            {hasAudio && (
              <div className="flex items-center rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] p-0.5 text-xs">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`rounded-md px-2 py-1 font-medium transition ${
                      speed === s
                        ? "bg-[var(--accent)] text-white"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            )}

            {hasAudio && !hideScriptCompletely && (
              <button
                type="button"
                onClick={() => {
                  setBlindMask((v) => !v);
                  setPeekedIds({});
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  blindMask
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {blindMask ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>盲听遮盖中</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    <span>显示原文</span>
                  </>
                )}
              </button>
            )}

            {isReview && hasAnyZh && (
              <button
                type="button"
                onClick={() => setShowZh((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  showZh
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)]"
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                <span>{showZh ? "隐藏译文" : "双语对照"}</span>
              </button>
            )}
          </div>
        </div>

        {!hasAudio && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            暂无音频，仅显示原文/题目。后续将 MP3 放入{" "}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">
              content/papers/{paperId}/
            </code>{" "}
            并在对应单元补上 <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">audioFile</code> 即可启用播放。
          </div>
        )}

        {hasAudio && audioError && (
          <div className="mt-3 rounded-lg bg-[var(--wrong-soft)] px-3 py-2 text-xs text-[var(--wrong)]">
            {audioError}
          </div>
        )}

        {/* Transport & Progress Bar */}
        {hasAudio && (
          <>
            <div className="mt-3 flex flex-col gap-2.5 sm:mt-4 sm:flex-row sm:items-center sm:gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => nudgeSec(-5)}
              className="rounded-lg border border-[var(--paper-border)] p-2 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
              title="后退 5 秒"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-xs transition hover:brightness-95"
              aria-label={isPlaying ? "暂停" : "播放"}
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => nudgeSec(5)}
              className="rounded-lg border border-[var(--paper-border)] p-2 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
              title="快进 5 秒"
            >
              <RotateCw className="h-4 w-4" />
            </button>
          </div>

          {/* Scrubber with optional A-B visual range */}
          <div className="relative flex w-full items-center gap-2.5 sm:flex-1 sm:gap-3">
            <span className="w-10 text-right font-mono text-xs text-[var(--ink-muted)]">
              {formatSec(relativeSec)}
            </span>
            <div className="relative flex-1">
              {!hasSentenceTimestamps &&
                pointAPercent !== null &&
                pointBPercent !== null && (
                  <div
                    className="pointer-events-none absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-[var(--accent)]/35"
                    style={{
                      left: `${pointAPercent}%`,
                      width: `${Math.max(1, pointBPercent - pointAPercent)}%`,
                    }}
                  />
                )}
              <input
                type="range"
                min={0}
                max={unitDurationSec}
                step={0.1}
                value={relativeSec}
                onChange={(e) => seekRelativeToUnit(Number(e.target.value))}
                className="relative z-10 w-full accent-[var(--accent)] cursor-pointer"
                aria-label="音频进度条"
              />
            </div>
            <span className="w-11 font-mono text-xs text-[var(--ink-muted)]">
              {durationReady ? formatSec(unitDurationSec) : "--:--"}
            </span>
          </div>
        </div>

        {/* Mode-specific secondary bar: Sentence loop indicator OR Manual A-B Loop controls */}
        {hasSentenceTimestamps ? (
          loopSentenceId && (
            <div className="mt-3 flex items-center justify-between rounded-lg bg-[var(--accent-soft)] px-3 py-1.5 text-xs text-[var(--accent)]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Repeat1 className="h-3.5 w-3.5" />
                正在单句循环精听（点击右侧取消）
              </span>
              <button
                type="button"
                onClick={() => setLoopSentenceId(null)}
                className="font-semibold underline"
              >
                取消单句循环
              </button>
            </div>
          )
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-amber-900">
                手动 A-B 复读：
              </span>
              <button
                type="button"
                onClick={handleSetPointA}
                className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-950 hover:bg-amber-100"
              >
                设 A 点{pointA !== null ? ` (${formatSec(pointA - sliceStartSec)})` : ""}
              </button>
              <button
                type="button"
                onClick={handleSetPointB}
                className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-950 hover:bg-amber-100"
              >
                设 B 点{pointB !== null ? ` (${formatSec(pointB - sliceStartSec)})` : ""}
              </button>
              {pointA !== null && pointB !== null && (
                <>
                  <button
                    type="button"
                    onClick={() => setAbLoopActive((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                      abLoopActive
                        ? "bg-[var(--accent)] text-white"
                        : "border border-amber-300 bg-white text-amber-950"
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    <span>{abLoopActive ? "A-B 循环中" : "开启 A-B 循环"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearAbLoop}
                    className="text-amber-800 underline hover:text-amber-950"
                  >
                    清除
                  </button>
                </>
              )}
            </div>
            <span className="text-[11px] text-amber-800">
              播放到想反复听的起点按「设 A 点」，终点按「设 B 点」即自动循环
            </span>
          </div>
        )}
          </>
        )}
      </section>

      {/* Split Workspace: Transcript (left) + Questions (right) */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Transcript */}
        <section className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs lg:col-span-7 lg:max-h-[calc(100vh-20rem)] lg:overflow-y-auto">
          {unit.directions && (
            <p className="mb-4 rounded-xl bg-[var(--paper-subtle)]/70 px-3.5 py-2 text-xs italic text-[var(--ink-muted)]">
              {unit.directions}
            </p>
          )}

          {hideScriptCompletely ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] px-6 py-16 text-center">
              <EyeOff className="h-8 w-8 text-[var(--ink-muted)]" />
              <p className="mt-3 text-sm font-semibold text-[var(--ink)]">
                考试模式已隐藏听力原文
              </p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                交卷进入复盘态后，将自动展示完整听力原文、中文译文与定位句回听。
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="mb-2 flex items-center justify-between text-xs text-[var(--ink-muted)]">
                <span>
                  {blindMask
                    ? "盲听模式：点击任意被遮盖的句子可单独偷看"
                    : hasSentenceTimestamps
                      ? "点击句子左侧播放键跳转，点击循环图标单句精听，点单词查释义"
                      : "点单词可查释义并加入生词本"}
                </span>
              </div>

              {allSentences.map((sentence, idx) => {
                const isActive = activeSentenceId === sentence.id;
                const isLooping = loopSentenceId === sentence.id;
                const isHighlighted = highlightedSentenceIds.includes(
                  sentence.id
                );
                const isMasked = blindMask && !peekedIds[sentence.id];

                return (
                  <div
                    key={sentence.id}
                    className={`rounded-xl border p-3 transition ${
                      isHighlighted
                        ? "border-amber-400 bg-amber-50/80"
                        : isActive
                          ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]/60"
                          : "border-[var(--paper-border)] bg-[var(--paper-bg)]/50"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {hasSentenceTimestamps && sentence.startMs !== undefined && (
                        <div className="mt-0.5 flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => playSentence(sentence, false)}
                            className={`rounded-md p-1.5 transition ${
                              isActive
                                ? "bg-[var(--accent)] text-white"
                                : "bg-white text-[var(--ink-muted)] ring-1 ring-[var(--paper-border)] hover:text-[var(--accent)]"
                            }`}
                            title={`跳转到 ${formatSec(sentence.startMs / 1000 - sliceStartSec)}`}
                          >
                            <Play className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              isLooping
                                ? setLoopSentenceId(null)
                                : playSentence(sentence, true)
                            }
                            className={`rounded-md p-1.5 transition ${
                              isLooping
                                ? "bg-[var(--accent)] text-white"
                                : "bg-white text-[var(--ink-muted)] ring-1 ring-[var(--paper-border)] hover:text-[var(--accent)]"
                            }`}
                            title={isLooping ? "取消单句循环" : "单句循环精听"}
                          >
                            <Repeat1 className="h-3 w-3" />
                          </button>
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        {isMasked ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPeekedIds((prev) => ({
                                ...prev,
                                [sentence.id]: true,
                              }))
                            }
                            className="flex w-full items-center justify-between rounded-lg border border-dashed border-[var(--paper-border)] bg-white/80 px-3 py-2 text-left text-xs text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            <span>
                              {sentence.speaker
                                ? `[${sentence.speaker}] `
                                : ""}
                              第 {idx + 1} 句已遮盖（点击单句展开）
                            </span>
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <>
                            <p className="font-reading text-[15px] leading-relaxed text-[var(--ink)]">
                              {sentence.speaker && (
                                <span className="mr-1.5 inline-flex rounded bg-[var(--ink)] px-1.5 py-0.5 font-sans text-[11px] font-bold text-white">
                                  {sentence.speaker}
                                </span>
                              )}
                              <TokenizedText
                                text={sentence.en}
                                allowWordLookup={allowWordLookup}
                                onWordClick={onWordClick}
                              />
                            </p>
                            {isReview && showZh && sentence.zh && (
                              <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                                {sentence.zh}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Listening Questions */}
        <section className="space-y-4 lg:col-span-5 lg:max-h-[calc(100vh-20rem)] lg:overflow-y-auto lg:pr-1">
          <div className="flex items-center justify-between rounded-xl border border-[var(--paper-border)] bg-[var(--paper-subtle)]/70 px-3.5 py-2 text-[11px] text-[var(--ink-muted)]">
            <span>点击选答案 · 右键或点右侧划线图标可排除干扰项</span>
            <span className="font-semibold text-[var(--ink)]">
              共 {unit.questions.length} 题
            </span>
          </div>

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
                    <div>
                      {q.prompt && (
                        <p className="text-sm font-medium leading-snug text-[var(--ink)]">
                          <TokenizedText
                            text={q.prompt}
                            allowWordLookup={allowWordLookup}
                            onWordClick={onWordClick}
                          />
                        </p>
                      )}
                      {isReview && q.promptZh && (
                        <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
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
                            replayEvidence(q.evidenceSentenceIds ?? []);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                        >
                          <Crosshair className="h-3 w-3" />
                          {hasSentenceTimestamps ? "回听定位句" : "高亮定位句"}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {q.options && (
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
      </div>
    </div>
  );
}
