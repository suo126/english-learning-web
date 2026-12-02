"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookmarkPlus,
  Check,
  Database,
  Globe,
  Loader2,
  Volume2,
  X,
} from "lucide-react";
import type { DictLookupResult } from "@/lib/dict/service";

export interface SelectedWordState {
  word: string;
  contextSentence: string;
  x: number;
  y: number;
}

interface WordPopoverProps {
  selected: SelectedWordState | null;
  paperId: string;
  unitId: string;
  onClose: () => void;
}

export function WordPopover({
  selected,
  paperId,
  unitId,
  onClose,
}: WordPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<DictLookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [customMeaning, setCustomMeaning] = useState("");

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSaved(false);
    setData(null);
    setCustomMeaning("");

    fetch(`/api/dict?word=${encodeURIComponent(selected.word)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("查词失败");
        return (await res.json()) as DictLookupResult;
      })
      .then((json) => {
        if (cancelled) return;
        setData(json);
        const firstDef = json.meanings[0]?.definitions[0]?.en ?? "";
        const combined = [json.zhSummary, firstDef].filter(Boolean).join(" · ");
        setCustomMeaning(combined);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message || "查词失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selected]);

  // Close on Escape or when the outer page/pane scrolls (ignore scrolls inside popover itself)
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && popoverRef.current?.contains(target)) return;
      // On desktop floating mode, dismiss on scroll so it never detaches from the clicked word
      if (window.innerWidth >= 640) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [selected, onClose]);

  if (!selected) return null;

  const speakFallback = (w: string) => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const utter = new SpeechSynthesisUtterance(w);
      utter.lang = "en-US";
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    }
  };

  const playPronunciation = () => {
    if (data?.audioUrl) {
      const audio = new Audio(data.audioUrl);
      audio.play().catch(() => speakFallback(selected.word));
    } else {
      speakFallback(selected.word);
    }
  };

  const handleSaveVocab = async () => {
    const meaningText =
      customMeaning.trim() ||
      data?.zhSummary ||
      data?.meanings[0]?.definitions[0]?.en ||
      "待补充释义";
    setSaving(true);
    try {
      const res = await fetch("/api/review/vocab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: data?.word || selected.word,
          phonetic: data?.phonetic || "",
          meaning: meaningText,
          contextSentence: selected.contextSentence,
          paperId,
          unitId,
        }),
      });
      if (res.ok) setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  // Clamp desktop floating popover inside viewport; on mobile (<640px) CSS docks it cleanly as a bottom card
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const width = 336;
  const left = Math.max(12, Math.min(selected.x - width / 2, vw - width - 12));
  const top =
    selected.y + 300 > vh ? Math.max(64, selected.y - 280) : selected.y + 12;

  return (
    <div
      ref={popoverRef}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-50 w-[336px] rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl max-sm:!bottom-20 max-sm:!left-3 max-sm:!right-3 max-sm:!top-auto max-sm:!w-auto"
      style={{ left, top }}
      role="dialog"
      aria-label="点词释义"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-reading text-lg font-bold text-[var(--ink)]">
              {data?.word || selected.word}
            </span>
            <button
              type="button"
              onClick={playPronunciation}
              className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--accent)]"
              title="朗读发音"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          </div>
          {data?.phonetic && (
            <div className="text-xs text-[var(--ink-muted)]">{data.phonetic}</div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {data && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                data.fromCache
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-800"
              }`}
              title={
                data.fromCache
                  ? "已命中本地离线缓存"
                  : "在线词典查询并已写入本地缓存"
              }
            >
              {data.fromCache ? (
                <>
                  <Database className="h-3 w-3" />
                  离线缓存
                </>
              ) : (
                <>
                  <Globe className="h-3 w-3" />
                  已缓存
                </>
              )}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)]"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1 text-xs">
        {loading && (
          <div className="flex items-center gap-2 py-4 text-[var(--ink-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            <span>正在查词（首次查询将自动缓存在本地）...</span>
          </div>
        )}

        {error && <div className="text-[var(--wrong)]">{error}</div>}

        {!loading && data && (
          <>
            {data.zhSummary && (
              <div className="rounded-lg bg-[var(--accent-soft)] px-2.5 py-1.5 text-sm font-medium text-[var(--ink)]">
                {data.zhSummary}
              </div>
            )}

            {data.meanings.length > 0 ? (
              <div className="space-y-2">
                {data.meanings.slice(0, 2).map((group, idx) => (
                  <div key={`${group.partOfSpeech}-${idx}`}>
                    <span className="inline-block rounded bg-[var(--paper-subtle)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--ink-muted)]">
                      {group.partOfSpeech}
                    </span>
                    <ul className="mt-1 space-y-1 text-[var(--ink)]">
                      {group.definitions.slice(0, 2).map((def, dIdx) => (
                        <li key={dIdx} className="leading-snug">
                          • {def.en}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : !data.zhSummary ? (
              <div className="space-y-1.5 text-[var(--ink-muted)]">
                <p>当前未收录该变形词，可手动填写释义加入生词本：</p>
                <input
                  type="text"
                  value={customMeaning}
                  onChange={(e) => setCustomMeaning(e.target.value)}
                  placeholder="输入中文释义..."
                  className="w-full rounded-lg border border-[var(--paper-border)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Footer: Context + Add to Vocab */}
      <div className="mt-3 border-t border-[var(--paper-border)] pt-3">
        <p className="mb-2.5 line-clamp-2 text-[11px] italic text-[var(--ink-muted)]">
          “{selected.contextSentence}”
        </p>
        <button
          type="button"
          disabled={loading || saving || saved}
          onClick={handleSaveVocab}
          className={`flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
            saved
              ? "bg-[var(--correct-soft)] text-[var(--correct)]"
              : "bg-[var(--accent)] text-white hover:brightness-95 disabled:opacity-50"
          }`}
        >
          {saved ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>已加入生词本</span>
            </>
          ) : saving ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>保存中...</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>一键加入生词本</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
