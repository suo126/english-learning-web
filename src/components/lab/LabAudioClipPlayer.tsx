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
  const loopRef = useRef(false);
  const speedRef = useRef<number>(1.0);
  const startSec = Math.max(0, startMs / 1000);
  const endSec = Math.max(startSec + 0.5, endMs / 1000);
  const clipDuration = Math.max(0.5, endSec - startSec);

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

  // Reset clip state when source or timestamp window changes
  useEffect(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    setIsPlaying(false);
    setIsLoading(false);
    setElapsedSec(0);
    setLoopCount(0);
    setAudioError(null);
    pendingSeekSecRef.current = null;
  }, [audioUrl, startMs, endMs]);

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
      }
    },
    [safeSeek]
  );

  const incrementPlayCount = useCallback(() => {
    setPlayCount((prev) => {
      const next = prev + 1;
      onPlayCountChange?.(next);
      return next;
    });
  }, [onPlayCountChange]);

  const startClip = useCallback(
    (forceFromStart: boolean) => {
      const audio = audioRef.current;
      if (!audio || !audioUrl) return;
      setAudioError(null);
      audio.playbackRate = speedRef.current;

      if (audio.readyState === 0) {
        pendingSeekSecRef.current = startSec;
        setIsLoading(true);
        audio.load();
      } else {
        const outOfRange =
          forceFromStart ||
          audio.currentTime < startSec - 0.1 ||
          audio.currentTime >= endSec - 0.08;
        if (outOfRange) {
          const sought = safeSeek(audio, startSec);
          pendingSeekSecRef.current = sought ? null : startSec;
          setElapsedSec(0);
        }
      }

      // Invoke audio.play() synchronously in the user gesture stack (required on iOS Safari)
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            setIsPlaying(true);
            setIsLoading(false);
            applyPendingSeekIfReady(audio);
            if (forceFromStart) incrementPlayCount();
          })
          .catch(() => {
            setIsPlaying(false);
            setIsLoading(false);
            setAudioError(
              "音频暂时无法播放（请确认手机未静音，或点击下方朗读兜底）。"
            );
          });
      }
    },
    [audioUrl, startSec, endSec, safeSeek, applyPendingSeekIfReady, incrementPlayCount]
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

  // High-resolution window guard so A-B loop wraps cleanly at endSec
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
      if (t >= endSec - 0.04) {
        if (loopRef.current) {
          safeSeek(audio, startSec);
          setElapsedSec(0);
          setLoopCount((c) => c + 1);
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
  }, [isPlaying, startSec, endSec, clipDuration, safeSeek, applyPendingSeekIfReady]);

  // Keyboard shortcuts: Space (play/pause) & R (replay), never hijacking inputs
  useEffect(() => {
    if (!keyboardEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        replayClip();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [keyboardEnabled, togglePlay, replayClip]);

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
            audio.playbackRate = speedRef.current;
            applyPendingSeekIfReady(audio);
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
              safeSeek(audio, startSec);
              setElapsedSec(0);
              setLoopCount((c) => c + 1);
              void audio.play().catch(() => setIsPlaying(false));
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

      <div className="flex flex-wrap items-center gap-2">
        {audioUrl ? (
          <>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "暂停当前原声句" : "播放当前原声句"}
              className="lab-tappable inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {isLoading ? "缓冲中…" : isPlaying ? "暂停" : "播放原声"}
              </span>
            </button>

            <button
              type="button"
              onClick={replayClip}
              aria-label="从句首重播"
              title="重播本句 (R)"
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]/50"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>重播</span>
            </button>

            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              aria-pressed={loop}
              aria-label={loop ? "关闭单句 A-B 循环" : "开启单句 A-B 循环"}
              className={`lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                loop
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <Repeat1 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{loop ? "A-B 循环中" : "A-B 循环"}</span>
            </button>
          </>
        ) : (
          <span className="inline-flex min-h-[44px] items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>当前套卷暂无在线音频</span>
          </span>
        )}

        {/* Speed Selector */}
        <div
          role="group"
          aria-label="播放倍速"
          className="ml-auto flex items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1"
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
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Progress bar & window metadata */}
      <div className="mt-3 space-y-1.5">
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper-subtle)]"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-100 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)] tabular-nums">
          <span>
            原声片段 {formatClock(startMs)}–{formatClock(endMs)}（
            {clipDuration.toFixed(1)}s）· {formatSpeed(speed)}
            {loop ? ` · 循环已开${loopCount > 0 ? ` (${loopCount})` : ""}` : ""}
            {playCount > 0 ? ` · 已听 ${playCount} 遍` : ""}
          </span>
          <span className="hidden sm:inline">
            {keyboardEnabled ? "快捷键：Space 播放/暂停 · R 重播本句" : ""}
          </span>
        </div>
      </div>

      {audioError && (
        <div
          role="status"
          aria-live="polite"
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{audioError}</span>
          </span>
          {fallbackText && (
            <button
              type="button"
              onClick={speakFallback}
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900"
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
