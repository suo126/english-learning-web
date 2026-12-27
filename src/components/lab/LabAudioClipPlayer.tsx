"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  Pause,
  Play,
  Repeat1,
  RotateCcw,
  Volume2,
} from "lucide-react";

const LAB_SPEEDS = [0.75, 1.0, 1.25] as const;

export interface LabAudioClipHandle {
  /** Synchronously trigger replay inside a user click gesture (iOS Safari safe) */
  replay: () => void;
}

interface LabAudioClipPlayerProps {
  audioUrl: string | null;
  startMs: number;
  endMs: number;
  fallbackText?: string;
  /** Enable Space (play/pause) and R (replay) shortcuts when no text input is focused */
  keyboardEnabled?: boolean;
  compact?: boolean;
  onPlayCountChange?: (plays: number) => void;
}

function formatClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatSpeed(s: number): string {
  return `${s.toFixed(s === 1 ? 1 : 2).replace(/\.00$/, ".0")}×`;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return false;
}

function isInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      "button, a, summary, [role='button'], [role='tab'], [role='menuitem']"
    )
  );
}

export const LabAudioClipPlayer = forwardRef<
  LabAudioClipHandle,
  LabAudioClipPlayerProps
>(function LabAudioClipPlayer(
  {
    audioUrl,
    startMs,
    endMs,
    fallbackText,
    keyboardEnabled = false,
    compact = false,
    onPlayCountChange,
  },
  ref
) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekSecRef = useRef<number | null>(null);
  const pendingLoopWrapRef = useRef<boolean>(false);
  const loopRef = useRef(false);
  const speedRef = useRef<number>(1.0);
  const playCountRef = useRef<number>(0);
  const clipGenRef = useRef<number>(0);

  const safeStartMs = Number.isFinite(startMs) && startMs >= 0 ? startMs : 0;
  const safeEndMs =
    Number.isFinite(endMs) && endMs > safeStartMs ? endMs : safeStartMs + 500;
  const startSec = safeStartMs / 1000;
  const rawEndSec = Math.max(startSec + 0.5, safeEndMs / 1000);

  const [audioDurationSec, setAudioDurationSec] = useState<number | null>(null);
  const effectiveEndSec =
    audioDurationSec !== null &&
    Number.isFinite(audioDurationSec) &&
    audioDurationSec > 0
      ? Math.max(startSec, Math.min(rawEndSec, audioDurationSec))
      : rawEndSec;
  const isStartPastDuration =
    audioDurationSec !== null &&
    Number.isFinite(audioDurationSec) &&
    audioDurationSec > 0 &&
    startSec >= audioDurationSec - 0.1;
  const clipDuration = Math.max(0.5, effectiveEndSec - startSec);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [speed, setSpeed] = useState<number>(1.0);
  const [loop, setLoop] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [playCount, setPlayCount] = useState(0);
  const [loopCount, setLoopCount] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [ttsSpeaking, setTtsSpeaking] = useState(false);

  loopRef.current = loop;
  speedRef.current = speed;

  // Reset known duration when the underlying audio asset changes
  useEffect(() => {
    setAudioDurationSec(null);
  }, [audioUrl]);

  // Reset clip state when source or timestamp window changes
  useEffect(() => {
    clipGenRef.current += 1;
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    playCountRef.current = 0;
    setTtsSpeaking(false);
    setIsPlaying(false);
    setIsLoading(false);
    setElapsedSec(0);
    setPlayCount(0);
    setLoopCount(0);
    setAudioError(null);
    pendingSeekSecRef.current = null;
    pendingLoopWrapRef.current = false;
  }, [audioUrl, safeStartMs, safeEndMs]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const safeSeek = useCallback((audio: HTMLAudioElement, targetSec: number) => {
    try {
      if (audio.seekable.length > 0) {
        const min = audio.seekable.start(0);
        const max = audio.seekable.end(audio.seekable.length - 1);
        if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
          const clamped = Math.max(min, Math.min(max, targetSec));
          audio.currentTime = clamped;
          return Math.abs(audio.currentTime - clamped) < 1.5;
        }
      }
      if (audio.readyState >= 1) {
        audio.currentTime = targetSec;
        return Math.abs(audio.currentTime - targetSec) < 1.5;
      }
    } catch {
      // iOS Safari may throw before range/metadata is ready
    }
    return false;
  }, []);

  const applyPendingSeekIfReady = useCallback(
    (audio: HTMLAudioElement) => {
      const target = pendingSeekSecRef.current;
      if (target === null) return;
      if (safeSeek(audio, target)) {
        pendingSeekSecRef.current = null;
        if (pendingLoopWrapRef.current) {
          pendingLoopWrapRef.current = false;
          setLoopCount((c) => c + 1);
        }
      }
    },
    [safeSeek]
  );

  const incrementPlayCount = useCallback(() => {
    const next = playCountRef.current + 1;
    playCountRef.current = next;
    setPlayCount(next);
    onPlayCountChange?.(next);
  }, [onPlayCountChange]);

  const startClip = useCallback(
    (forceFromStart: boolean) => {
      const audio = audioRef.current;
      if (!audio || !audioUrl) return;
      if (isStartPastDuration) {
        setLoop(false);
        setIsPlaying(false);
        setAudioError(
          "该句起始时间戳超出音频时长，已停止播放（可点击下方浏览器朗读兜底）。"
        );
        return;
      }

      setAudioError(null);
      audio.playbackRate = speedRef.current;
      const gen = clipGenRef.current;
      let startingFromClipStart = forceFromStart;

      if (audio.readyState === 0) {
        pendingSeekSecRef.current = startSec;
        pendingLoopWrapRef.current = false;
        startingFromClipStart = true;
        setIsLoading(true);
        audio.load();
      } else {
        const outOfRange =
          forceFromStart ||
          audio.ended ||
          audio.currentTime < startSec - 0.1 ||
          audio.currentTime >= effectiveEndSec - 0.08;
        if (outOfRange) {
          const sought = safeSeek(audio, startSec);
          pendingSeekSecRef.current = sought ? null : startSec;
          pendingLoopWrapRef.current = false;
          startingFromClipStart = true;
          setElapsedSec(0);
        } else if (Math.abs(audio.currentTime - startSec) < 0.25) {
          startingFromClipStart = true;
        }
      }

      // Invoke audio.play() synchronously in the user gesture stack (required on iOS Safari)
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            if (gen !== clipGenRef.current) return;
            setIsPlaying(true);
            setIsLoading(false);
            applyPendingSeekIfReady(audio);
            if (startingFromClipStart) incrementPlayCount();
          })
          .catch((err: unknown) => {
            if (gen !== clipGenRef.current) return;
            if (
              err instanceof DOMException &&
              err.name === "AbortError"
            ) {
              return;
            }
            setIsPlaying(false);
            setIsLoading(false);
            setAudioError(
              "音频暂时无法播放（请确认手机未静音，或点击下方朗读兜底）。"
            );
          });
      }
    },
    [
      audioUrl,
      isStartPastDuration,
      startSec,
      effectiveEndSec,
      safeSeek,
      applyPendingSeekIfReady,
      incrementPlayCount,
    ]
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (!audio.paused) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    startClip(false);
  }, [audioUrl, startClip]);

  const replayClip = useCallback(() => {
    startClip(true);
  }, [startClip]);

  useImperativeHandle(
    ref,
    () => ({
      replay: replayClip,
    }),
    [replayClip]
  );

  const speakFallback = useCallback(() => {
    if (
      !fallbackText ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window)
    ) {
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(fallbackText);
    utter.lang = "en-US";
    utter.rate = speedRef.current;
    utter.onstart = () => setTtsSpeaking(true);
    utter.onend = () => setTtsSpeaking(false);
    utter.onerror = () => setTtsSpeaking(false);
    window.speechSynthesis.speak(utter);
    incrementPlayCount();
  }, [fallbackText, incrementPlayCount]);

  // High-resolution window guard so A-B loop wraps cleanly at effectiveEndSec
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      const audio = audioRef.current;
      if (!audio || audio.paused) return;
      if (pendingSeekSecRef.current !== null) {
        applyPendingSeekIfReady(audio);
        return;
      }
      const t = audio.currentTime;
      setElapsedSec(Math.max(0, Math.min(clipDuration, t - startSec)));
      if (t >= effectiveEndSec - 0.04) {
        if (loopRef.current) {
          if (isStartPastDuration) {
            audio.pause();
            setLoop(false);
            setIsPlaying(false);
            setAudioError(
              "该句起始时间戳超出音频时长，已停止循环（可点击下方浏览器朗读兜底）。"
            );
            return;
          }
          const sought = safeSeek(audio, startSec);
          setElapsedSec(0);
          if (sought) {
            setLoopCount((c) => c + 1);
          } else {
            pendingSeekSecRef.current = startSec;
            pendingLoopWrapRef.current = true;
          }
          if (audio.paused) {
            void audio.play().catch(() => {});
          }
        } else {
          audio.pause();
          safeSeek(audio, startSec);
          setIsPlaying(false);
          setElapsedSec(0);
        }
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    startSec,
    effectiveEndSec,
    clipDuration,
    isStartPastDuration,
    safeSeek,
    applyPendingSeekIfReady,
  ]);

  // Keyboard shortcuts: Space (play/pause), R (replay), L (A-B loop), never hijacking inputs or focused controls
  useEffect(() => {
    if (!keyboardEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (e.code === "Space") {
        if (isInteractiveControl(e.target)) return;
        e.preventDefault();
        togglePlay();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        replayClip();
      } else if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        setLoop((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [keyboardEnabled, togglePlay, replayClip]);

  const seekWithinClip = useCallback(
    (nextElapsedSec: number) => {
      const clamped = Math.max(0, Math.min(clipDuration, nextElapsedSec));
      setElapsedSec(clamped);
      const audio = audioRef.current;
      if (!audio || !audioUrl || isStartPastDuration) return;
      const targetSec = Math.min(effectiveEndSec - 0.05, startSec + clamped);
      const sought = safeSeek(audio, Math.max(startSec, targetSec));
      if (!sought) {
        pendingSeekSecRef.current = Math.max(startSec, targetSec);
      }
    },
    [clipDuration, audioUrl, isStartPastDuration, effectiveEndSec, startSec, safeSeek]
  );

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekWithinClip(ratio * clipDuration);
  };

  const handleTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekWithinClip(elapsedSec - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seekWithinClip(elapsedSec + 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      seekWithinClip(0);
    } else if (e.key === "End") {
      e.preventDefault();
      seekWithinClip(Math.max(0, clipDuration - 0.5));
    }
  };

  const progressPct = Math.min(
    100,
    Math.max(0, (elapsedSec / clipDuration) * 100)
  );

  return (
    <div
      className={`rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] ${
        compact ? "p-3" : "p-4"
      }`}
    >
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          playsInline
          onLoadedMetadata={(e) => {
            const audio = e.currentTarget;
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setAudioDurationSec(audio.duration);
            }
            audio.playbackRate = speedRef.current;
            applyPendingSeekIfReady(audio);
          }}
          onDurationChange={(e) => {
            const audio = e.currentTarget;
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setAudioDurationSec(audio.duration);
            }
          }}
          onCanPlay={(e) => {
            applyPendingSeekIfReady(e.currentTarget);
          }}
          onPlaying={(e) => {
            const audio = e.currentTarget;
            audio.playbackRate = speedRef.current;
            applyPendingSeekIfReady(audio);
            setIsPlaying(true);
            setIsLoading(false);
            setAudioError(null);
          }}
          onPause={() => {
            setIsPlaying(false);
          }}
          onEnded={(e) => {
            const audio = e.currentTarget;
            if (loopRef.current) {
              const dur =
                Number.isFinite(audio.duration) && audio.duration > 0
                  ? audio.duration
                  : audioDurationSec;
              if (dur !== null && startSec >= dur - 0.1) {
                setLoop(false);
                setIsPlaying(false);
                setElapsedSec(0);
                setAudioError(
                  "该句起始时间戳超出音频时长，已停止循环（可点击下方浏览器朗读兜底）。"
                );
                return;
              }
              const sought = safeSeek(audio, startSec);
              setElapsedSec(0);
              if (sought) {
                setLoopCount((c) => c + 1);
              } else {
                pendingSeekSecRef.current = startSec;
                pendingLoopWrapRef.current = true;
              }
              const gen = clipGenRef.current;
              void audio.play().catch((err: unknown) => {
                if (
                  gen !== clipGenRef.current ||
                  (err instanceof DOMException && err.name === "AbortError")
                ) {
                  return;
                }
                setIsPlaying(false);
              });
              return;
            }
            setIsPlaying(false);
            setElapsedSec(0);
          }}
          onError={() => {
            setIsPlaying(false);
            setIsLoading(false);
            setAudioError(
              "原声音频加载失败（离线或网络受限时可点击右侧浏览器朗读兜底）。"
            );
          }}
        />
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {audioUrl ? (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "暂停当前原声句" : "播放当前原声句"}
              className="lab-tappable inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-95 sm:flex-none sm:gap-2 sm:px-4 sm:text-sm"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {isLoading ? "缓冲中…" : isPlaying ? "暂停" : "播放原声"}
              </span>
              {isPlaying && (
                <span
                  aria-hidden="true"
                  className="ml-0.5 inline-flex h-3 items-end gap-[2px]"
                >
                  <span className="lab-eq-bar h-3 w-[2px] rounded-full bg-current" />
                  <span
                    className="lab-eq-bar h-3 w-[2px] rounded-full bg-current"
                    style={{ animationDelay: "180ms" }}
                  />
                  <span
                    className="lab-eq-bar h-3 w-[2px] rounded-full bg-current"
                    style={{ animationDelay: "360ms" }}
                  />
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={replayClip}
              aria-label="从句首重播"
              title="重播本句 (R)"
              className="lab-tappable inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]/50 sm:px-3"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>重播</span>
            </button>

            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              aria-pressed={loop}
              aria-label={loop ? "关闭单句 A-B 循环" : "开启单句 A-B 循环"}
              title="单句 A-B 循环 (L)"
              className={`lab-tappable inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-medium sm:px-3 ${
                loop
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <Repeat1 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{loop ? "A-B 循环中" : "A-B 循环"}</span>
            </button>
          </div>
        ) : (
          <span className="inline-flex min-h-[44px] items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>当前套卷暂无在线音频</span>
          </span>
        )}

        {/* Speed Selector */}
        <div className="flex items-center justify-between gap-2 sm:ml-auto">
          <span className="text-[11px] font-medium text-[var(--ink-muted)] tabular-nums sm:hidden">
            {elapsedSec.toFixed(1)}s / {clipDuration.toFixed(1)}s
          </span>
          <div
            role="group"
            aria-label="播放倍速"
            className="flex items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1"
          >
            {LAB_SPEEDS.map((s) => {
              const active = speed === s;
              const label = formatSpeed(s);
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  aria-pressed={active}
                  aria-label={`播放倍速 ${label}`}
                  className={`lab-tappable min-h-[44px] min-w-[44px] rounded-lg px-2 text-xs font-semibold tabular-nums ${
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/20"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive A-B clip progress bar & window metadata */}
      <div className="mt-3 space-y-1.5">
        <div
          role="slider"
          tabIndex={audioUrl ? 0 : -1}
          aria-label="单句音频进度"
          aria-valuemin={0}
          aria-valuemax={Number(clipDuration.toFixed(1))}
          aria-valuenow={Number(elapsedSec.toFixed(1))}
          aria-valuetext={`${elapsedSec.toFixed(1)} 秒 / ${clipDuration.toFixed(1)} 秒`}
          onClick={audioUrl ? handleTrackClick : undefined}
          onKeyDown={audioUrl ? handleTrackKeyDown : undefined}
          className={`group flex h-5 w-full touch-pan-y items-center ${
            audioUrl ? "cursor-pointer" : "cursor-default"
          }`}
        >
          <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--paper-subtle)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-100 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)] tabular-nums">
          <span>
            原声 {formatClock(safeStartMs)}–
            {formatClock(Math.round(effectiveEndSec * 1000))}（
            <span className="hidden sm:inline">{elapsedSec.toFixed(1)}s / </span>
            {clipDuration.toFixed(1)}s）· {formatSpeed(speed)}
            {loop ? ` · 循环已开${loopCount > 0 ? ` (${loopCount})` : ""}` : ""}
            {playCount > 0 ? ` · 已听 ${playCount} 遍` : ""}
          </span>
          {keyboardEnabled && (
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <kbd className="rounded border border-[var(--paper-border)] bg-[var(--paper-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ink)]">
                Space
              </kbd>
              <span>播放</span>
              <kbd className="rounded border border-[var(--paper-border)] bg-[var(--paper-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ink)]">
                R
              </kbd>
              <span>重播</span>
              <kbd className="rounded border border-[var(--paper-border)] bg-[var(--paper-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ink)]">
                L
              </kbd>
              <span>循环</span>
            </span>
          )}
        </div>
      </div>

      {audioError && (
        <div
          role="status"
          aria-live="polite"
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{audioError}</span>
          </span>
          {fallbackText && (
            <button
              type="button"
              onClick={speakFallback}
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-amber-300 bg-[var(--paper-surface)] px-3 text-xs font-semibold text-amber-900"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{ttsSpeaking ? "朗读中…" : "浏览器朗读兜底"}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
});
