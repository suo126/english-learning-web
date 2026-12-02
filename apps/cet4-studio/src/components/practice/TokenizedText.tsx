"use client";

import React from "react";
import type { Option } from "@/lib/schema/paper";

interface BlankSlotInfo {
  questionId: string;
  number: number;
  selectedKey?: string;
  correctKey: string;
  wordBank: Option[];
  isReview: boolean;
  isActive: boolean;
  onSelectBlank: (questionId: string) => void;
}

interface TokenizedTextProps {
  text: string;
  allowWordLookup: boolean;
  onWordClick: (word: string, sentenceText: string, rect: DOMRect) => void;
  blankResolver?: (questionNumber: number) => BlankSlotInfo | null;
}

// Splits into {{number}} blanks, English words (with optional apostrophe/hyphen), or separators/punctuation
const TOKEN_RE = /(\{\{\d+\}\}|[A-Za-z]+(?:['’-][A-Za-z]+)*)/g;

export function TokenizedText({
  text,
  allowWordLookup,
  onWordClick,
  blankResolver,
}: TokenizedTextProps) {
  const parts = text.split(TOKEN_RE);

  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;

        // Inline Banked Cloze blank placeholder {{26}}
        const blankMatch = /^\{\{(\d+)\}\}$/.exec(part);
        if (blankMatch && blankResolver) {
          const qNum = Number(blankMatch[1]);
          const info = blankResolver(qNum);
          if (info) {
            const chosenWord = info.wordBank.find(
              (w) => w.key === info.selectedKey
            );
            const correctWord = info.wordBank.find(
              (w) => w.key === info.correctKey
            );
            const isCorrect =
              info.selectedKey && info.selectedKey === info.correctKey;

            let pillStyle =
              "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]";
            if (info.isReview) {
              pillStyle = isCorrect
                ? "border-[var(--correct)]/40 bg-[var(--correct-soft)] text-[var(--correct)]"
                : "border-[var(--wrong)]/40 bg-[var(--wrong-soft)] text-[var(--wrong)]";
            } else if (info.isActive) {
              pillStyle =
                "border-[var(--accent)] bg-[var(--accent)] text-white";
            }

            return (
              <button
                key={`blank-${qNum}-${idx}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  info.onSelectBlank(info.questionId);
                }}
                className={`mx-1 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-sans text-xs font-semibold align-baseline transition ${pillStyle}`}
              >
                <span>{qNum}</span>
                {chosenWord ? (
                  <span>
                    {chosenWord.key}. {chosenWord.text}
                  </span>
                ) : (
                  <span className="opacity-70">____</span>
                )}
                {info.isReview && !isCorrect && correctWord && (
                  <span className="ml-1 rounded bg-white/80 px-1 text-[11px] text-[var(--correct)]">
                    → {correctWord.key}. {correctWord.text}
                  </span>
                )}
              </button>
            );
          }
        }

        // Clickable English word
        if (/^[A-Za-z]/.test(part) && allowWordLookup) {
          return (
            <span
              key={`w-${idx}`}
              onClick={(e) => {
                e.stopPropagation();
                onWordClick(
                  part,
                  text.replace(/\{\{(\d+)\}\}/g, "___"),
                  e.currentTarget.getBoundingClientRect()
                );
              }}
              className="cursor-pointer rounded px-[1px] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
            >
              {part}
            </span>
          );
        }

        return <React.Fragment key={`t-${idx}`}>{part}</React.Fragment>;
      })}
    </>
  );
}
