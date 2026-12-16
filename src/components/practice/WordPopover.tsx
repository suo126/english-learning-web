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
  const [saveError, setSaveError] = useState<string | null>(null);
  const [customMeaning, setCustomMeaning] = useState("");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSaved(false);
    setSaveError(null);
    setData(null);
    setCustomMeaning("");

    fetch(`/api/dict?word=${encodeURIComponent(selected.word)}`)
      .then(async (res) => {
        const payload = (await res.json().catch(() => null)) as
          | (DictLookupResult & {
              error?: { message?: string } | string;
            })
          | null;
        if (!res.ok) {
          const message =
            typeof payload?.error === "string"
              ? payload.error
              : payload?.error?.message;
          throw new Error(message || "查词失败，请稍后重试");
        }
        if (!payload) throw new Error("查词失败，请稍后重试");
        return payload;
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
  }, [selected, retryTick]);

  // Close on Escape or when the outer page/pane scrolls (ignore scrolls inside popover itself)
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && popoverRef.current?.contains(target)) return;
      onClose();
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
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [selected, onClose]);

  if (!selected) return null;

  const manualMeaning = customMeaning.trim();
  const hasUsableDefinition = Boolean(
    data &&
      data.status === "ok" &&
      (data.zhSummary.trim().length > 0 ||
        data.meanings.some((group) =>
          group.definitions.some((def) => def.en.trim().length > 0)
        ))
  );
  const canSaveVocab =
    !loading &&
    !saving &&
    !saved &&
    (hasUsableDefinition || manualMeaning.length > 0);
  const savedWord = (data?.originalWord || selected.word)
    .replace(/['’]$/, "")
    .trim();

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
    if (!canSaveVocab) return;
    const meaningText =
      manualMeaning ||
      data?.zhSummary?.trim() ||
      data?.meanings[0]?.definitions[0]?.en?.trim() ||
      "";
    if (!meaningText || !savedWord) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/review/vocab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: savedWord,
          phonetic: data?.phonetic || "",
          meaning: meaningText,
          contextSentence: selected.contextSentence,
          paperId,
          unitId,
        }),
      });
      if (res.ok) {
        setSaved(true);
        window.dispatchEvent(
          new CustomEvent("cet4-vocab-changed", {
            detail: { word: savedWord.toLowerCase(), status: "learning" },
          })
        );
      } else {
        setSaveError("加入生词本失败，请稍后重试。");
      }
    } catch {
      setSaveError("网络异常，未能保存到生词本，请重试。");
    } finally {
      setSaving(false);
    }
  };

  // Clamp desktop floating popover inside viewport; on mobile (<640px) CSS docks it cleanly as a bottom card
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const width = Math.min(336, Math.max(0, vw - 24));
  const left = Math.max(12, Math.min(selected.x - width / 2, vw - width - 12));
  const top =
    selected.y + 300 > vh ? Math.max(64, selected.y - 280) : selected.y + 12;

  return (
    <div
      ref={popoverRef}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-50 w-[min(336px,calc(100vw_-_24px))] max-w-[calc(100vw_-_24px)] rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-2xl max-sm:!bottom-20 max-sm:!left-3 max-sm:!right-3 max-sm:!top-auto max-sm:!w-auto"
      style={{ left, top }}
      role="dialog"
      aria-label="点词释义"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-reading text-lg font-bold text-[var(--ink)]">
              {selected.word}
            </span>
            <button
              type="button"
              onClick={playPronunciation}
              className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--accent)]"
              title="朗读发音"
              aria-label="朗读发音"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          </div>
          {data?.phonetic && (
            <div className="text-xs text-[var(--ink-muted)]">{data.phonetic}</div>
          )}
          {data?.matchedWord && data.matchedWord !== data.word && (
            <div className="text-[10px] text-[var(--ink-muted)]">
              已按原形 {data.matchedWord} 查询
            </div>
          )}
          {data?.properNoun && (
            <div className="text-[10px] text-[var(--ink-muted)]">
              专有名词，保留原词大小写
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {data && data.status === "ok" && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                data.fromCache || data.offlineFallback
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-800"
              }`}
              title={
                data.fromCache
                  ? "已命中本地离线缓存"
                  : data.offlineFallback
                    ? "在线词典不可用，已使用内置离线词库"
                    : "在线词典查询并已写入本地缓存"
              }
            >
              {data.fromCache || data.offlineFallback ? (
                <>
                  <Database className="h-3 w-3" />
                  {data.fromCache ? "离线缓存" : "本地词库"}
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
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)]"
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

        {error && (
          <div className="space-y-2 py-1 text-[var(--wrong)]">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setRetryTick((tick) => tick + 1)}
              className="min-h-[40px] rounded-lg border border-[var(--wrong)]/40 px-3 text-[11px] font-medium text-[var(--wrong)] hover:bg-[var(--wrong-soft)]"
            >
              重试
            </button>
          </div>
        )}

        {!loading && data && data.status === "not-found" && (
          <div className="space-y-1.5 text-[var(--ink-muted)]">
            <p>
              {data.properNoun
                ? `「${selected.word}」疑似专有名词，词典暂未收录标准释义。可手动填写释义加入生词本：`
                : `词典未收录「${selected.word}」，可能是专有名词或罕见变形。可手动填写释义加入生词本：`}
            </p>
            <input
              type="text"
              value={customMeaning}
              onChange={(e) => setCustomMeaning(e.target.value)}
              placeholder="输入中文释义..."
              className="min-h-[40px] w-full rounded-lg border border-[var(--paper-border)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        )}

        {!loading && data && data.status === "upstream-error" && (
          <div className="space-y-1.5 text-[var(--ink-muted)]">
            <p>
              在线词典暂不可用，未能获取「{selected.word}」的释义。可手动填写释义加入生词本：
            </p>
            <input
              type="text"
              value={customMeaning}
              onChange={(e) => setCustomMeaning(e.target.value)}
              placeholder="输入中文释义..."
              className="min-h-[40px] w-full rounded-lg border border-[var(--paper-border)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        )}

        {!loading && data && data.status === "ok" && (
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
            ) : null}

            {data.meanings.length > 0 && !data.zhSummary && (
              <p className="text-[11px] text-[var(--ink-muted)]">
                中文释义源暂不可用，以上为英文释义。
              </p>
            )}
          </>
        )}
      </div>

      {/* Footer: Context + Add to Vocab */}
      <div className="mt-3 border-t border-[var(--paper-border)] pt-3">
        <p className="mb-2.5 line-clamp-2 text-[11px] italic text-[var(--ink-muted)]">
          “{selected.contextSentence}”
        </p>
        {saveError && (
          <p className="mb-2 text-[11px] font-medium text-[var(--wrong)]" role="alert">
            {saveError}
          </p>
        )}
        <button
          type="button"
          disabled={!canSaveVocab}
          onClick={handleSaveVocab}
          className={`flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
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
          ) : loading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>查词中…</span>
            </>
          ) : !hasUsableDefinition && !manualMeaning ? (
            <>
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>暂无可用释义</span>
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
