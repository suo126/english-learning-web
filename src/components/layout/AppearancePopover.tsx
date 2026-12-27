"use client";

import { useEffect, useRef, useState } from "react";
import { Leaf, Moon, SlidersHorizontal, Sun } from "lucide-react";
import {
  applyReadingPreferences,
  DEFAULT_READING_PREFS,
  readReadingPreferences,
  saveReadingPreferences,
  type ReadingFontSize,
  type ReadingLineHeight,
  type ReadingPreferences,
  type ReadingTheme,
} from "@/lib/preferences/reading";

const THEMES: Array<{
  id: ReadingTheme;
  label: string;
  swatch: string;
  icon: typeof Sun;
}> = [
  { id: "paper", label: "暖纸", swatch: "bg-[#faf8f3] border-[#d8d1c4]", icon: Sun },
  { id: "sage", label: "护眼绿", swatch: "bg-[#ebf2ea] border-[#c4d4c2]", icon: Leaf },
  { id: "dark", label: "夜间", swatch: "bg-[#1a1d21] border-[#3a4048]", icon: Moon },
];

const FONT_SIZES: Array<{ id: ReadingFontSize; label: string }> = [
  { id: "sm", label: "标准" },
  { id: "md", label: "舒适" },
  { id: "lg", label: "大号" },
];

const LINE_HEIGHTS: Array<{ id: ReadingLineHeight; label: string }> = [
  { id: "compact", label: "紧凑" },
  { id: "normal", label: "适中" },
  { id: "relaxed", label: "宽松" },
];

export function AppearancePopover() {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<ReadingPreferences>(DEFAULT_READING_PREFS);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const loaded = readReadingPreferences();
    setPrefs(loaded);
    applyReadingPreferences(loaded);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const updatePrefs = (patch: Partial<ReadingPreferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveReadingPreferences(next);
  };

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="阅读外观与主题设置"
        title="主题与阅读字号设置"
        className={`lab-tappable inline-flex h-11 w-11 items-center justify-center rounded-lg border sm:h-8 sm:w-auto sm:gap-1 sm:px-2.5 ${
          open
            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
            : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:border-[var(--accent)]/50 hover:text-[var(--ink)]"
        }`}
      >
        {prefs.theme === "dark" ? (
          <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : prefs.theme === "sage" ? (
          <Leaf className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="hidden text-xs font-medium lg:inline">外观</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="阅读偏好设置"
          className="origin-top-right absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xl"
        >
          <div className="space-y-3.5 text-xs">
            {/* Theme */}
            <div>
              <div className="mb-1.5 font-semibold text-[var(--ink)]">
                阅读主题
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {THEMES.map((t) => {
                  const Icon = t.icon;
                  const active = prefs.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updatePrefs({ theme: t.id })}
                      className={`lab-tappable flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 font-medium ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/30"
                          : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full border ${t.swatch}`}
                      >
                        <Icon
                          aria-hidden="true"
                          className={`h-3 w-3 ${
                            t.id === "dark" ? "text-amber-300" : "text-slate-700"
                          }`}
                        />
                      </span>
                      <span className="text-[11px]">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Font Size */}
            <div>
              <div className="mb-1.5 font-semibold text-[var(--ink)]">
                英文阅读字号
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {FONT_SIZES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={prefs.fontSize === s.id}
                    onClick={() => updatePrefs({ fontSize: s.id })}
                    className={`lab-tappable min-h-[40px] rounded-lg border py-1.5 text-[11px] font-medium ${
                      prefs.fontSize === s.id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Line Height */}
            <div>
              <div className="mb-1.5 font-semibold text-[var(--ink)]">
                英文行距
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {LINE_HEIGHTS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={prefs.lineHeight === l.id}
                    onClick={() => updatePrefs({ lineHeight: l.id })}
                    className={`lab-tappable min-h-[40px] rounded-lg border py-1.5 text-[11px] font-medium ${
                      prefs.lineHeight === l.id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
