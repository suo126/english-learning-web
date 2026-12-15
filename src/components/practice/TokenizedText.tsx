"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  ReadingReferent,
  ReadingSentenceAnatomy,
} from "@/lib/ai/reading-analysis-schema";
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
  sentenceId?: string;
  interactionTool?: "lookup" | "highlight";
  highlightedTokens?: Set<string>;
  onToggleTokenHighlight?: (tokenKey: string) => void;
  anatomy?: ReadingSentenceAnatomy | null;
  showBackbone?: boolean;
  showReferents?: boolean;
  onJumpToReferent?: (sentenceId: string) => void;
  vocabStatusMap?: Map<string, "learning" | "mastered">;
  showVocabMarks?: boolean;
}

type BackboneRole = "turn" | "predicate" | "subject" | "object" | "modifier";

interface RawPart {
  partIdx: number;
  text: string;
  start: number;
  end: number;
  kind: "blank" | "word" | "sep";
  backboneRole: BackboneRole | null;
  referentIdx: number;
}

// Splits into {{number}} blanks, English words (with optional internal apostrophe/hyphen
// and an optional possessive trailing apostrophe), or separators/punctuation.
const TOKEN_RE = /(\{\{\d+\}\}|[A-Za-z]+(?:['’-][A-Za-z]+)*['’]?)/g;

const BACKBONE_CLASSES: Record<BackboneRole, string> = {
  modifier: "text-[var(--ink-muted)]/55 underline decoration-dotted underline-offset-2",
  subject: "rounded bg-sky-100/90 px-0.5 font-semibold text-sky-950",
  predicate:
    "rounded bg-emerald-100/95 px-0.5 font-bold text-emerald-950 underline decoration-emerald-500 decoration-2 underline-offset-2",
  object: "rounded bg-indigo-100/80 px-0.5 font-medium text-indigo-950",
  turn: "rounded bg-rose-100 px-1 font-bold text-rose-800 ring-1 ring-rose-300/70",
};

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildBoundaryRegex(phrase: string, global = true): RegExp | null {
  const trimmed = phrase.trim();
  if (!trimmed) return null;
  const escaped = escapeRegExp(trimmed);
  const prefix = /^[A-Za-z0-9_]/.test(trimmed) ? "\\b" : "";
  const suffix = /[A-Za-z0-9_]$/.test(trimmed) ? "\\b" : "";
  return new RegExp(`${prefix}${escaped}${suffix}`, global ? "gi" : "i");
}

function findSubstringRange(
  text: string,
  phrase: string
): [number, number] | null {
  const trimmed = phrase.trim();
  if (!trimmed) return null;
  let idx = text.indexOf(trimmed);
  if (idx < 0) {
    idx = text.toLowerCase().indexOf(trimmed.toLowerCase());
  }
  if (idx < 0) return null;
  return [idx, idx + trimmed.length];
}

function ReferentSpan({
  referent,
  interactionTool,
  onJumpToReferent,
  children,
}: {
  referent: ReadingReferent;
  interactionTool: "lookup" | "highlight";
  onJumpToReferent?: (sentenceId: string) => void;
  children: React.ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const isOpen = hovered || pinned;

  useEffect(() => {
    if (!pinned) return;
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPinned(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  return (
    <span
      ref={wrapRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={(e) => {
        if (interactionTool === "highlight") return;
        e.stopPropagation();
        setPinned((prev) => !prev);
      }}
      className="relative inline border-b-2 border-dashed border-violet-500/80 bg-violet-50/60 px-0.5 cursor-pointer"
    >
      {children}
      {interactionTool === "highlight" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setPinned((prev) => !prev);
          }}
          className="ml-0.5 inline-flex align-super rounded bg-violet-100 px-1 font-sans text-[10px] font-bold text-violet-700 hover:bg-violet-200"
          title={`指代：${referent.refersTo}`}
        >
          指
        </button>
      )}
      {isOpen && (
        <span
          role="tooltip"
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full z-30 mt-1.5 flex w-max max-w-[260px] flex-wrap items-center gap-1.5 rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 font-sans text-[11px] font-normal leading-snug text-slate-800 shadow-lg ring-1 ring-black/5"
        >
          <span className="font-medium text-violet-900">
            ← 指代：{referent.refersTo}
          </span>
          {referent.targetSentenceId && onJumpToReferent && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPinned(false);
                setHovered(false);
                onJumpToReferent(referent.targetSentenceId!);
              }}
              className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold text-white transition hover:bg-violet-700"
            >
              跳回指代句
            </button>
          )}
        </span>
      )}
    </span>
  );
}

export function TokenizedText({
  text,
  allowWordLookup,
  onWordClick,
  blankResolver,
  sentenceId,
  interactionTool = "lookup",
  highlightedTokens,
  onToggleTokenHighlight,
  anatomy,
  showBackbone = false,
  showReferents = false,
  onJumpToReferent,
  vocabStatusMap,
  showVocabMarks = false,
}: TokenizedTextProps) {
  const activeBackbone = Boolean(showBackbone && anatomy);
  const activeReferents = Boolean(
    showReferents && anatomy && anatomy.referents.length > 0
  );

  const annotatedParts = useMemo<RawPart[]>(() => {
    const splitParts = text.split(TOKEN_RE);
    const roleAt = activeBackbone
      ? new Array<BackboneRole | null>(text.length).fill(null)
      : null;
    const refAt = activeReferents
      ? new Array<number>(text.length).fill(-1)
      : null;

    // Mask out {{number}} blanks so annotations never split a blank token
    const blankMask = new Array<boolean>(text.length).fill(false);
    const blankRanges: Array<[number, number]> = [];
    {
      let cursor = 0;
      for (const part of splitParts) {
        const end = cursor + part.length;
        if (/^\{\{\d+\}\}$/.test(part)) {
          blankRanges.push([cursor, end]);
          for (let i = cursor; i < end; i++) blankMask[i] = true;
        }
        cursor = end;
      }
    }

    if (roleAt && anatomy) {
      const fillRole = (
        start: number,
        end: number,
        role: BackboneRole
      ) => {
        const clampedStart = Math.max(0, start);
        const clampedEnd = Math.min(text.length, end);
        for (let i = clampedStart; i < clampedEnd; i++) {
          if (!blankMask[i] && roleAt[i] === null) {
            roleAt[i] = role;
          }
        }
      };

      // Priority: turnWords > predicate > subject > object > modifiers
      for (const tw of anatomy.turnWords) {
        const re = buildBoundaryRegex(tw, true);
        if (re) {
          let m: RegExpExecArray | null;
          while ((m = re.exec(text)) !== null) {
            fillRole(m.index, m.index + m[0].length, "turn");
            if (m[0].length === 0) break;
          }
        } else {
          const range = findSubstringRange(text, tw);
          if (range) fillRole(range[0], range[1], "turn");
        }
      }

      if (anatomy.predicate) {
        const range = findSubstringRange(text, anatomy.predicate);
        if (range) fillRole(range[0], range[1], "predicate");
      }
      if (anatomy.subject) {
        const range = findSubstringRange(text, anatomy.subject);
        if (range) fillRole(range[0], range[1], "subject");
      }
      if (anatomy.object) {
        const range = findSubstringRange(text, anatomy.object);
        if (range) fillRole(range[0], range[1], "object");
      }
      for (const mod of anatomy.modifiers) {
        const range = findSubstringRange(text, mod);
        if (range) fillRole(range[0], range[1], "modifier");
      }
    }

    if (refAt && anatomy) {
      anatomy.referents.forEach((refItem, rIdx) => {
        const re = buildBoundaryRegex(refItem.pronoun, false);
        let start = -1;
        let end = -1;
        if (re) {
          const m = re.exec(text);
          if (m) {
            start = m.index;
            end = m.index + m[0].length;
          }
        } else {
          const range = findSubstringRange(text, refItem.pronoun);
          if (range) {
            start = range[0];
            end = range[1];
          }
        }
        if (start >= 0 && end > start) {
          for (let i = start; i < end; i++) {
            if (!blankMask[i] && refAt[i] === -1) {
              refAt[i] = rIdx;
            }
          }
        }
      });
    }

    const result: RawPart[] = [];
    let cursor = 0;
    for (let idx = 0; idx < splitParts.length; idx++) {
      const part = splitParts[idx];
      const start = cursor;
      const end = cursor + part.length;
      cursor = end;
      if (!part) continue;

      const isBlank = /^\{\{\d+\}\}$/.test(part);
      const isWord = !isBlank && /^[A-Za-z]/.test(part);

      let backboneRole: BackboneRole | null = null;
      if (roleAt && !isBlank) {
        for (let i = start; i < end; i++) {
          if (roleAt[i] !== null) {
            backboneRole = roleAt[i];
            break;
          }
        }
      }

      let referentIdx = -1;
      if (refAt && !isBlank) {
        for (let i = start; i < end; i++) {
          if (refAt[i] >= 0) {
            referentIdx = refAt[i];
            break;
          }
        }
      }

      result.push({
        partIdx: idx,
        text: part,
        start,
        end,
        kind: isBlank ? "blank" : isWord ? "word" : "sep",
        backboneRole,
        referentIdx,
      });
    }

    return result;
  }, [text, activeBackbone, activeReferents, anatomy]);

  const cleanContextSentence = useMemo(
    () => text.replace(/\{\{(\d+)\}\}/g, "___"),
    [text]
  );

  const renderSinglePart = (part: RawPart) => {
    // Inline Banked Cloze blank placeholder {{26}}
    if (part.kind === "blank" && blankResolver) {
      const blankMatch = /^\{\{(\d+)\}\}$/.exec(part.text);
      if (blankMatch) {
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
              key={`blank-${qNum}-${part.partIdx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                info.onSelectBlank(info.questionId);
              }}
              className={`mx-1 inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 font-sans text-xs font-semibold align-baseline transition ${pillStyle}`}
            >
              <span className="shrink-0 tabular-nums tracking-normal">
                {qNum}
              </span>
              {chosenWord ? (
                <span className="whitespace-nowrap">
                  {chosenWord.key}. {chosenWord.text}
                </span>
              ) : (
                <span className="whitespace-nowrap opacity-70">____</span>
              )}
              {info.isReview && !isCorrect && correctWord && (
                <span className="ml-1 whitespace-nowrap rounded bg-white/80 px-1 text-[11px] text-[var(--correct)]">
                  → {correctWord.key}. {correctWord.text}
                </span>
              )}
            </button>
          );
        }
      }
    }

    if (part.kind === "word") {
      const tokKey = sentenceId ? `tok:${sentenceId}:${part.partIdx}` : "";
      const isHighlighted = Boolean(tokKey && highlightedTokens?.has(tokKey));
      const lowerToken = part.text.toLowerCase().replace(/['’]s?$/, "");
      const vocabState =
        showVocabMarks && allowWordLookup && vocabStatusMap
          ? (vocabStatusMap.get(lowerToken) ??
            (lowerToken.endsWith("s")
              ? vocabStatusMap.get(lowerToken.slice(0, -1))
              : undefined) ??
            (lowerToken.endsWith("ed")
              ? vocabStatusMap.get(lowerToken.slice(0, -2))
              : undefined) ??
            (lowerToken.endsWith("ing")
              ? vocabStatusMap.get(lowerToken.slice(0, -3))
              : undefined))
          : undefined;
      const isLearningVocab = vocabState === "learning";
      const canHighlightClick =
        interactionTool === "highlight" &&
        Boolean(onToggleTokenHighlight) &&
        Boolean(tokKey);
      const canLookupClick =
        interactionTool !== "highlight" &&
        allowWordLookup &&
        part.referentIdx < 0;

      if (canHighlightClick || canLookupClick || isHighlighted || isLearningVocab) {
        return (
          <span
            key={`w-${part.partIdx}`}
            title={isLearningVocab ? "生词本复习中（点击查看释义）" : undefined}
            onClick={
              canHighlightClick
                ? (e) => {
                    e.stopPropagation();
                    onToggleTokenHighlight?.(tokKey);
                  }
                : canLookupClick
                  ? (e) => {
                      e.stopPropagation();
                      const selText = window.getSelection()?.toString().trim() ?? "";
                      if (selText.includes(" ")) return;
                      onWordClick(
                        part.text,
                        cleanContextSentence,
                        e.currentTarget.getBoundingClientRect()
                      );
                    }
                  : undefined
            }
            className={`rounded transition-colors ${
              isHighlighted
                ? "bg-amber-200/90 text-amber-950 px-[2px]"
                : isLearningVocab
                  ? "border-b-2 border-dashed border-amber-500/75 bg-amber-50/45 px-[1px]"
                  : "px-[1px]"
            } ${
              canHighlightClick
                ? "cursor-pointer hover:bg-amber-100/80"
                : canLookupClick
                  ? "cursor-pointer hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  : ""
            }`}
          >
            {part.text}
          </span>
        );
      }
    }

    return <React.Fragment key={`t-${part.partIdx}`}>{part.text}</React.Fragment>;
  };

  // Group contiguous parts by referentIdx (outer) and backboneRole (inner)
  // so multi-word spans look continuous while preserving word-level tokens inside
  if (!activeBackbone && !activeReferents) {
    return <>{annotatedParts.map(renderSinglePart)}</>;
  }

  type BackboneGroup = {
    role: BackboneRole | null;
    parts: RawPart[];
  };
  type ReferentGroup = {
    referentIdx: number;
    backboneGroups: BackboneGroup[];
  };

  const groups: ReferentGroup[] = [];
  for (const part of annotatedParts) {
    const rIdx = part.kind === "blank" ? -1 : part.referentIdx;
    const role = part.kind === "blank" ? null : part.backboneRole;

    let lastRef = groups[groups.length - 1];
    if (
      !lastRef ||
      lastRef.referentIdx !== rIdx ||
      part.kind === "blank" ||
      (lastRef.backboneGroups[0]?.parts[0]?.kind === "blank")
    ) {
      lastRef = { referentIdx: rIdx, backboneGroups: [] };
      groups.push(lastRef);
    }

    let lastRole = lastRef.backboneGroups[lastRef.backboneGroups.length - 1];
    if (!lastRole || lastRole.role !== role) {
      lastRole = { role, parts: [] };
      lastRef.backboneGroups.push(lastRole);
    }
    lastRole.parts.push(part);
  }

  return (
    <>
      {groups.map((refGroup, gIdx) => {
        const inner = refGroup.backboneGroups.map((bGroup, bIdx) => {
          const rendered = bGroup.parts.map(renderSinglePart);
          if (!bGroup.role) {
            return (
              <React.Fragment key={`bg-${gIdx}-${bIdx}`}>
                {rendered}
              </React.Fragment>
            );
          }
          return (
            <span
              key={`bg-${gIdx}-${bIdx}`}
              className={BACKBONE_CLASSES[bGroup.role]}
            >
              {rendered}
            </span>
          );
        });

        if (refGroup.referentIdx >= 0 && anatomy?.referents[refGroup.referentIdx]) {
          const refItem = anatomy.referents[refGroup.referentIdx];
          return (
            <ReferentSpan
              key={`ref-${gIdx}-${refGroup.referentIdx}`}
              referent={refItem}
              interactionTool={interactionTool}
              onJumpToReferent={onJumpToReferent}
            >
              {inner}
            </ReferentSpan>
          );
        }

        return <React.Fragment key={`rg-${gIdx}`}>{inner}</React.Fragment>;
      })}
    </>
  );
}
