"use client";

import { useEffect, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import {
  ONE_LINE_WRONG_REASON_TAGS,
  normalizeWrongReasonText,
  readWrongReason,
  writeWrongReason,
} from "@/lib/practice/wrong-reason";

export interface WrongReasonPickerProps {
  userId?: string | null;
  paperId: string;
  questionId: string;
  compact?: boolean;
  value?: string;
  onChange?: (text: string) => void;
  onInteract?: () => void;
}

export function WrongReasonPicker({
  userId = null,
  paperId,
  questionId,
  compact = false,
  value,
  onChange,
  onInteract,
}: WrongReasonPickerProps) {
  const isControlled = value !== undefined;
  const [draftText, setDraftText] = useState("");
  const [savedText, setSavedText] = useState("");

  useEffect(() => {
    if (isControlled) return;
    const stored = readWrongReason(userId, paperId, questionId);
    const next = stored?.text ?? "";
    setDraftText(next);
    setSavedText(next);
  }, [isControlled, userId, paperId, questionId]);

  useEffect(() => {
    if (!isControlled) return;
    const normalizedProp = normalizeWrongReasonText(value ?? "");
    setSavedText(normalizedProp);
    setDraftText((prev) =>
      normalizeWrongReasonText(prev) === normalizedProp ? prev : normalizedProp
    );
  }, [isControlled, value]);

  const effectiveSaved = isControlled
    ? normalizeWrongReasonText(value ?? "")
    : savedText;

  const handleChipClick = (tag: string) => {
    const nextRaw = effectiveSaved === tag ? "" : tag;
    const entry = writeWrongReason(userId, paperId, questionId, nextRaw);
    const nextSaved = entry?.text ?? "";
    setDraftText(nextSaved);
    setSavedText(nextSaved);
    onChange?.(nextSaved);
    onInteract?.();
  };

  const handleInputChange = (raw: string) => {
    const capped = raw.slice(0, 60);
    setDraftText(capped);
    const entry = writeWrongReason(userId, paperId, questionId, capped);
    const nextSaved = entry?.text ?? "";
    setSavedText(nextSaved);
    onChange?.(nextSaved);
    onInteract?.();
  };

  const handleInputBlur = () => {
    setDraftText((prev) => normalizeWrongReasonText(prev));
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`rounded-xl border border-amber-300/80 bg-amber-50/55 ${
        compact ? "p-2.5" : "p-3"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950">
          <Sparkles className="h-3.5 w-3.5 text-amber-700" />
          <span>一句话错因（可选）</span>
        </span>
        {effectiveSaved && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
            <Check className="h-3 w-3 text-amber-700" />
            <span>已记在本机</span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {ONE_LINE_WRONG_REASON_TAGS.map((tag) => {
          const active = effectiveSaved === tag;
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={active}
              onClick={() => handleChipClick(tag)}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-full border px-3 py-1 text-xs font-medium transition sm:min-h-0 sm:px-2.5 sm:py-0.5 sm:text-[11px] ${
                active
                  ? "border-amber-600 bg-amber-600 text-white shadow-xs"
                  : "border-amber-300 bg-[var(--paper-surface)] text-amber-950 hover:border-amber-500 hover:bg-amber-100/70"
              }`}
            >
              {tag}
            </button>
          );
        })}
      </div>

      <input
        type="text"
        value={draftText}
        maxLength={60}
        onChange={(e) => handleInputChange(e.target.value)}
        onBlur={handleInputBlur}
        aria-label="一句话错因（可选）"
        placeholder="一句话错因（可选）：如「生词没认出」…"
        className="mt-2 min-h-[44px] w-full rounded-lg border border-amber-300/90 bg-[var(--paper-surface)] px-3 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70 focus:border-amber-600 focus:outline-none sm:min-h-0"
      />
    </div>
  );
}
