"use client";

import { useMemo } from "react";
import { BookMarked, Check, X } from "lucide-react";
import type { Paragraph } from "@/lib/schema/paper";

const PASSAGE_STOP_WORDS = new Set([
  "about",
  "above",
  "after",
  "again",
  "against",
  "almost",
  "already",
  "always",
  "among",
  "another",
  "around",
  "because",
  "become",
  "becomes",
  "before",
  "began",
  "begin",
  "behind",
  "being",
  "below",
  "between",
  "beyond",
  "cannot",
  "could",
  "course",
  "different",
  "during",
  "early",
  "either",
  "enough",
  "every",
  "example",
  "family",
  "first",
  "found",
  "getting",
  "given",
  "going",
  "great",
  "group",
  "having",
  "however",
  "human",
  "important",
  "including",
  "large",
  "later",
  "least",
  "level",
  "likely",
  "little",
  "local",
  "making",
  "might",
  "money",
  "month",
  "months",
  "national",
  "never",
  "number",
  "often",
  "order",
  "other",
  "others",
  "people",
  "person",
  "place",
  "point",
  "possible",
  "power",
  "present",
  "problem",
  "public",
  "question",
  "rather",
  "really",
  "reason",
  "result",
  "right",
  "school",
  "second",
  "sense",
  "service",
  "several",
  "should",
  "since",
  "small",
  "social",
  "something",
  "state",
  "still",
  "story",
  "students",
  "study",
  "system",
  "taking",
  "their",
  "there",
  "these",
  "thing",
  "things",
  "think",
  "those",
  "though",
  "three",
  "through",
  "times",
  "today",
  "together",
  "under",
  "until",
  "using",
  "water",
  "where",
  "whether",
  "which",
  "while",
  "white",
  "whole",
  "without",
  "woman",
  "women",
  "working",
  "world",
  "would",
  "years",
  "young",
]);

interface CoreWordItem {
  word: string;
  count: number;
  contextSentence: string;
}

interface PassageVocabDrawerProps {
  paragraphs: Paragraph[];
  vocabStatusMap?: Map<string, "learning" | "mastered">;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onClose: () => void;
}

export function PassageVocabDrawer({
  paragraphs,
  vocabStatusMap,
  onWordClick,
  onClose,
}: PassageVocabDrawerProps) {
  const coreWords = useMemo<CoreWordItem[]>(() => {
    const map = new Map<
      string,
      { display: string; count: number; contextSentence: string }
    >();

    for (const para of paragraphs) {
      for (const sent of para.sentences) {
        const cleanSent = sent.en.replace(/\{\{(\d+)\}\}/g, "___");
        const matches = sent.en.match(/\b[A-Za-z]{6,}\b/g) ?? [];
        for (const raw of matches) {
          const lower = raw.toLowerCase();
          if (PASSAGE_STOP_WORDS.has(lower)) continue;
          // Skip mid-sentence proper nouns
          if (/^[A-Z]/.test(raw) && !sent.en.startsWith(raw)) continue;
          const prev = map.get(lower);
          if (prev) {
            prev.count += 1;
          } else {
            map.set(lower, {
              display: lower,
              count: 1,
              contextSentence: cleanSent,
            });
          }
        }
      }
    }

    return Array.from(map.values())
      .sort((a, b) => {
        // Prioritize repeated content words, then longer academic words
        if (b.count !== a.count) return b.count - a.count;
        return b.display.length - a.display.length;
      })
      .slice(0, 18)
      .map((item) => ({
        word: item.display,
        count: item.count,
        contextSentence: item.contextSentence,
      }));
  }, [paragraphs]);

  return (
    <div className="mb-4 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/35 p-3.5">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
          <BookMarked className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>本篇高频核心词预习（点击任意词查释义并加入生词本）</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-[var(--ink-muted)] hover:bg-white/80 hover:text-[var(--ink)]"
          aria-label="收起核心词表"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {coreWords.length === 0 ? (
        <p className="text-xs text-[var(--ink-muted)]">本篇暂无提取到高频长词。</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {coreWords.map((item) => {
            const status = vocabStatusMap?.get(item.word);
            return (
              <button
                key={item.word}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onWordClick(
                    item.word,
                    item.contextSentence,
                    e.currentTarget.getBoundingClientRect()
                  );
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-reading text-xs font-medium transition ${
                  status === "mastered"
                    ? "border-emerald-200 bg-emerald-50/80 text-emerald-800"
                    : status === "learning"
                      ? "border-amber-300 bg-amber-50 text-amber-900"
                      : "border-[var(--paper-border)] bg-white text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                }`}
              >
                <span>{item.word}</span>
                {item.count > 1 && (
                  <span className="font-sans text-[10px] text-[var(--ink-muted)]">
                    ×{item.count}
                  </span>
                )}
                {status === "mastered" && (
                  <Check className="h-3 w-3 text-[var(--correct)]" />
                )}
                {status === "learning" && (
                  <span className="font-sans text-[9px] font-bold text-amber-700">
                    在背
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
