"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Eye, RotateCcw } from "lucide-react";
import { TokenizedText } from "./TokenizedText";

const DICTATION_STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "against",
  "almost",
  "already",
  "always",
  "another",
  "around",
  "because",
  "before",
  "being",
  "between",
  "could",
  "during",
  "every",
  "first",
  "found",
  "going",
  "great",
  "having",
  "however",
  "might",
  "never",
  "other",
  "people",
  "really",
  "right",
  "should",
  "since",
  "small",
  "something",
  "still",
  "their",
  "there",
  "these",
  "thing",
  "things",
  "think",
  "those",
  "three",
  "through",
  "today",
  "under",
  "until",
  "using",
  "where",
  "which",
  "while",
  "without",
  "woman",
  "world",
  "would",
  "years",
  "young",
]);

interface BlankSegment {
  kind: "text" | "blank";
  text: string;
  blankIdx?: number;
}

function buildDictationSegments(sentenceText: string): {
  segments: BlankSegment[];
  targets: string[];
} {
  // Split preserving word tokens and surrounding punctuation/whitespace
  const rawTokens = sentenceText.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/);
  const candidateIndices: Array<{ tokenIdx: number; score: number }> = [];

  for (let i = 0; i < rawTokens.length; i += 1) {
    const tok = rawTokens[i];
    if (!/^[A-Za-z]{5,}$/.test(tok)) continue;
    const lower = tok.toLowerCase();
    if (DICTATION_STOP_WORDS.has(lower)) continue;
    // Skip likely proper nouns in middle of sentence (capitalized after first token)
    if (i > 1 && /^[A-Z]/.test(tok)) continue;
    // Prefer longer content words, spread out across sentence
    candidateIndices.push({ tokenIdx: i, score: tok.length });
  }

  const maxBlanks =
    candidateIndices.length >= 6 ? 3 : candidateIndices.length >= 3 ? 2 : 1;

  // Pick well-spaced highest-scoring candidates
  const sorted = [...candidateIndices].sort(
    (a, b) => b.score - a.score || a.tokenIdx - b.tokenIdx
  );
  const pickedSet = new Set<number>();
  for (const cand of sorted) {
    if (pickedSet.size >= maxBlanks) break;
    const tooClose = Array.from(pickedSet).some(
      (idx) => Math.abs(idx - cand.tokenIdx) <= 2
    );
    if (!tooClose) pickedSet.add(cand.tokenIdx);
  }

  const targets: string[] = [];
  const segments: BlankSegment[] = [];
  let textBuffer = "";

  for (let i = 0; i < rawTokens.length; i += 1) {
    const tok = rawTokens[i];
    if (!tok) continue;
    if (pickedSet.has(i)) {
      if (textBuffer) {
        segments.push({ kind: "text", text: textBuffer });
        textBuffer = "";
      }
      const blankIdx = targets.length;
      targets.push(tok);
      segments.push({ kind: "blank", text: tok, blankIdx });
    } else {
      textBuffer += tok;
    }
  }
  if (textBuffer) {
    segments.push({ kind: "text", text: textBuffer });
  }

  return { segments, targets };
}

interface ListeningDictationSentenceProps {
  sentenceId: string;
  speaker?: string;
  text: string;
  resetSeed: number;
  showFirstLetterHint: boolean;
  allowWordLookup: boolean;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onFocusSentence?: () => void;
  onStatusChange?: (sentenceId: string, solved: boolean) => void;
}

export function ListeningDictationSentence({
  sentenceId,
  speaker,
  text,
  resetSeed,
  showFirstLetterHint,
  allowWordLookup,
  onWordClick,
  onFocusSentence,
  onStatusChange,
}: ListeningDictationSentenceProps) {
  const { segments, targets } = useMemo(
    () => buildDictationSegments(text),
    [text]
  );

  const [values, setValues] = useState<string[]>(() => targets.map(() => ""));
  const [checkedWrong, setCheckedWrong] = useState<boolean[]>(() =>
    targets.map(() => false)
  );
  const [revealed, setRevealed] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const prevSolvedRef = useRef(false);

  useEffect(() => {
    setValues(targets.map(() => ""));
    setCheckedWrong(targets.map(() => false));
    setRevealed(false);
    prevSolvedRef.current = false;
  }, [resetSeed, sentenceId, targets]);

  const solvedFlags = useMemo(
    () =>
      targets.map(
        (target, idx) =>
          (values[idx] ?? "").trim().toLowerCase() === target.toLowerCase()
      ),
    [targets, values]
  );

  const allSolved = targets.length > 0 && solvedFlags.every(Boolean);

  useEffect(() => {
    if (allSolved !== prevSolvedRef.current) {
      prevSolvedRef.current = allSolved;
      onStatusChange?.(sentenceId, allSolved);
    }
  }, [allSolved, onStatusChange, sentenceId]);

  if (targets.length === 0 || revealed) {
    return (
      <div className="space-y-1.5">
        <p className="font-reading text-[15px] leading-relaxed text-[var(--ink)]">
          {speaker && (
            <span className="mr-1.5 inline-flex rounded bg-[var(--ink)] px-1.5 py-0.5 font-sans text-[11px] font-bold text-white">
              {speaker}
            </span>
          )}
          <TokenizedText
            text={text}
            allowWordLookup={allowWordLookup}
            onWordClick={onWordClick}
          />
        </p>
        {revealed && targets.length > 0 && (
          <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
            <span>
              关键词：
              <strong className="font-mono text-[var(--accent)]">
                {targets.join(" / ")}
              </strong>
              （点击上方任意词可查词入生词本）
            </span>
            <button
              type="button"
              onClick={() => {
                setRevealed(false);
                setValues(targets.map(() => ""));
                setCheckedWrong(targets.map(() => false));
              }}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              <span>再听写一次</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="font-reading text-[15px] leading-loose text-[var(--ink)]">
        {speaker && (
          <span className="mr-1.5 inline-flex rounded bg-[var(--ink)] px-1.5 py-0.5 font-sans text-[11px] font-bold text-white">
            {speaker}
          </span>
        )}
        {segments.map((seg, sIdx) => {
          if (seg.kind === "text") {
            return (
              <TokenizedText
                key={sIdx}
                text={seg.text}
                allowWordLookup={allowWordLookup}
                onWordClick={onWordClick}
              />
            );
          }

          const bIdx = seg.blankIdx ?? 0;
          const target = seg.text;
          const val = values[bIdx] ?? "";
          const isSolved = solvedFlags[bIdx];
          const isWrong = checkedWrong[bIdx] && !isSolved;
          const widthCh = Math.max(6, Math.min(18, target.length + 2));

          return (
            <input
              key={`${sentenceId}-blank-${bIdx}`}
              ref={(el) => {
                inputRefs.current[bIdx] = el;
              }}
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={val}
              readOnly={isSolved}
              placeholder={
                showFirstLetterHint
                  ? `${target[0]}${"·".repeat(Math.min(5, target.length - 1))}`
                  : "听写关键词"
              }
              style={{ width: `${widthCh}ch` }}
              onFocus={() => onFocusSentence?.()}
              onChange={(e) => {
                const nextVal = e.target.value;
                setValues((prev) => {
                  const copy = [...prev];
                  copy[bIdx] = nextVal;
                  return copy;
                });
                if (checkedWrong[bIdx]) {
                  setCheckedWrong((prev) => {
                    const copy = [...prev];
                    copy[bIdx] = false;
                    return copy;
                  });
                }
                if (nextVal.trim().toLowerCase() === target.toLowerCase()) {
                  const nextInput = inputRefs.current[bIdx + 1];
                  if (nextInput) nextInput.focus();
                }
              }}
              onBlur={() => {
                if (val.trim().length > 0 && !isSolved) {
                  setCheckedWrong((prev) => {
                    const copy = [...prev];
                    copy[bIdx] = true;
                    return copy;
                  });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (!isSolved) {
                    setCheckedWrong((prev) => {
                      const copy = [...prev];
                      copy[bIdx] = true;
                      return copy;
                    });
                  } else {
                    inputRefs.current[bIdx + 1]?.focus();
                  }
                }
              }}
              className={`mx-1 inline-block rounded-md border-b-2 px-1.5 py-0.5 font-mono text-[13px] transition focus:outline-none ${
                isSolved
                  ? "border-[var(--correct)] bg-[var(--correct-soft)] font-semibold text-[var(--correct)]"
                  : isWrong
                    ? "border-[var(--wrong)] bg-[var(--wrong-soft)] text-[var(--wrong)]"
                    : "border-[var(--accent)]/60 bg-white text-[var(--ink)] focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]/30"
              }`}
              aria-label={`第 ${bIdx + 1} 处听写关键词`}
            />
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[var(--ink-muted)]">
          {allSolved ? (
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--correct)]">
              <Check className="h-3 w-3" />
              本句关键词全部听写正确！
            </span>
          ) : (
            `已填对 ${solvedFlags.filter(Boolean).length} / ${targets.length} 个关键词`
          )}
        </span>
        {!allSolved && (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="inline-flex items-center gap-1 font-medium text-[var(--ink-muted)] hover:text-[var(--accent)]"
          >
            <Eye className="h-3 w-3" />
            <span>揭晓答案</span>
          </button>
        )}
      </div>
    </div>
  );
}
