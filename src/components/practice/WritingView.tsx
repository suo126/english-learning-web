"use client";

import { useState } from "react";
import { Languages, PenTool } from "lucide-react";
import type { StudyMode } from "@/lib/practice/modes";
import type { WritingSection } from "@/lib/schema/paper";
import type { SubjectiveGradeReport } from "@/lib/scoring/subjective";
import { countEnglishWords } from "@/lib/scoring/word-count";
import { SubjectiveGradePanel } from "./SubjectiveGradePanel";
import { TokenizedText } from "./TokenizedText";

interface WritingViewProps {
  paperId: string;
  section: WritingSection;
  studyMode: StudyMode;
  unitSubmitted: boolean;
  value: string;
  onChange: (text: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onGraded?: (kind: "writing" | "translation", report: SubjectiveGradeReport) => void;
  restoredFromDraft?: boolean;
}

export function WritingView({
  paperId,
  section,
  studyMode,
  unitSubmitted,
  value,
  onChange,
  onWordClick,
  onGraded,
  restoredFromDraft = false,
}: WritingViewProps) {
  const [showZh, setShowZh] = useState(false);

  const isStrictBlindExam =
    (studyMode === "exam" || studyMode === "wrong") && !unitSubmitted;
  const isReadingOnly = studyMode === "reading";
  const isAnalysisMode = studyMode === "analysis";
  const showDraftEditor =
    studyMode === "study" || studyMode === "exam" || studyMode === "wrong";
  const showReference = !isStrictBlindExam;
  const showGradePanel = !isReadingOnly && !isAnalysisMode;
  const allowWordLookup = !isStrictBlindExam;

  const words = countEnglishWords(value);
  const inRange = words >= section.minWords && words <= section.maxWords;
  const outlinePoints = section.outlinePoints ?? [];
  const modelEssay = section.modelEssay ?? [];
  const hasEssayZh = modelEssay.some((p) =>
    p.sentences.some((s) => Boolean(s.zh))
  );
  const hasAnyReference = outlinePoints.length > 0 || modelEssay.length > 0;

  const referenceContent = (
    <div className="space-y-5">
      {!hasAnyReference && !isReadingOnly && (
        <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-5 text-xs leading-relaxed text-[var(--ink-muted)]">
          {showGradePanel
            ? "本卷暂未提供参考范文。"
            : "本卷暂未提供审题要点或参考范文。"}
        </div>
      )}

      {outlinePoints.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-semibold text-[var(--accent)]">
            审题与立意要点
          </div>
          <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            {outlinePoints.map((pt, idx) => (
              <li
                key={idx}
                className="rounded-lg bg-[var(--paper-bg)] px-3 py-2"
              >
                {idx + 1}. {pt}
              </li>
            ))}
          </ul>
        </div>
      )}

      {modelEssay.length > 0 && (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-[var(--accent)]">
            参考范文（支持点词查词）
          </div>
          {modelEssay.map((para, pIdx) => (
            <div
              key={para.id}
              className="space-y-1.5 rounded-xl bg-[var(--paper-bg)] p-4"
            >
              <div className="text-[11px] font-semibold text-[var(--ink-muted)]">
                第 {pIdx + 1} 段
              </div>
              <p className="font-reading text-sm leading-relaxed text-[var(--ink)]">
                {para.sentences.map((s, sIdx) => (
                  <span key={s.id}>
                    <TokenizedText
                      text={s.en}
                      allowWordLookup={allowWordLookup}
                      onWordClick={onWordClick}
                    />
                    {sIdx < para.sentences.length - 1 ? " " : ""}
                  </span>
                ))}
              </p>
              {showZh && (
                <p className="border-t border-[var(--paper-border)] pt-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {para.sentences.map((s) => s.zh).filter(Boolean).join("")}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (isReadingOnly) {
    return (
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="space-y-5 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs lg:col-span-12 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-3">
            <div>
              <div className="text-xs font-semibold text-[var(--accent)]">
                {section.title} {section.topicType ? `· ${section.topicType}` : ""}
              </div>
              <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">
                写作题目与范文精读（建议 {section.minWords}–{section.maxWords} 词）
              </h2>
            </div>
            {hasEssayZh && (
              <button
                type="button"
                onClick={() => setShowZh((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] px-2.5 py-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                <Languages className="h-3.5 w-3.5" />
                <span>{showZh ? "隐藏译文" : "范文双语"}</span>
              </button>
            )}
          </div>

          <div className="rounded-xl bg-[var(--paper-subtle)]/70 p-4 font-reading text-sm leading-relaxed text-[var(--ink)]">
            <TokenizedText
              text={section.directions}
              allowWordLookup={allowWordLookup}
              onWordClick={onWordClick}
            />
          </div>

          {hasAnyReference && referenceContent}
        </section>
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left: Prompt + Optional Writing Editor */}
      <section
        className={`space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs sm:p-6 ${
          showDraftEditor ? "lg:col-span-7" : "lg:col-span-5"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-border)] pb-3">
          <div>
            <div className="text-xs font-semibold text-[var(--accent)]">
              {section.title} {section.topicType ? `· ${section.topicType}` : ""}
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">
              {showDraftEditor
                ? `在线写作区（建议 ${section.minWords}–${section.maxWords} 词）`
                : `写作原题要求（建议 ${section.minWords}–${section.maxWords} 词）`}
            </h2>
          </div>
          {showDraftEditor && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${
                words === 0
                  ? "bg-[var(--paper-subtle)] text-[var(--ink-muted)]"
                  : inRange
                    ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                    : "bg-amber-50 text-amber-800"
              }`}
            >
              当前 {words} 词
            </span>
          )}
        </div>

        <div className="rounded-xl bg-[var(--paper-subtle)]/70 p-4 font-reading text-sm leading-relaxed text-[var(--ink)]">
          <TokenizedText
            text={section.directions}
            allowWordLookup={allowWordLookup}
            onWordClick={onWordClick}
          />
        </div>

        {showDraftEditor && (
          <div>
            <label
              htmlFor="writing-editor"
              className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--ink)]"
            >
              <PenTool className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>你的作文草稿（自动保存，交卷时随作答记录归档）</span>
              {restoredFromDraft && value.trim().length > 0 && (
                <span
                  aria-live="polite"
                  className="ml-auto text-[11px] font-normal text-[var(--ink-muted)]"
                >
                  已恢复草稿
                </span>
              )}
            </label>
            <textarea
              id="writing-editor"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              rows={13}
              placeholder="Write your CET-4 essay here…"
              className="font-reading w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-[15px] leading-relaxed text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none"
            />
            <p className="mt-1.5 text-right text-[10px] text-[var(--ink-muted)]">
              按英文词数统计（中文字符不计入）
            </p>
          </div>
        )}
      </section>

      {/* Right: Outline & Model Essay */}
      <section
        className={`space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs sm:p-6 ${
          showDraftEditor ? "lg:col-span-5" : "lg:col-span-7"
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--paper-border)] pb-3">
          <h3 className="text-sm font-bold text-[var(--ink)]">
            {modelEssay.length > 0 ? "审题思路与参考范文" : "审题思路"}
          </h3>
          {showReference && hasEssayZh && (
            <button
              type="button"
              onClick={() => setShowZh((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] px-2.5 py-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>{showZh ? "隐藏译文" : "范文双语"}</span>
            </button>
          )}
        </div>

        {showGradePanel &&
          (isStrictBlindExam ? (
            <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-xs leading-relaxed text-[var(--ink-muted)]">
              <div className="mb-1 text-sm font-bold text-[var(--ink)]">
                四级作文 15 分制本地估分
              </div>
              考试模式下已隐藏实时批改，请交卷或切换至「解析模式 /
              精学模式」查看估分与建议。
            </div>
          ) : (
            <SubjectiveGradePanel
              paperId={paperId}
              section={section}
              kind="writing"
              text={value}
              onWordClick={onWordClick}
              onGraded={onGraded}
            />
          ))}

        {!showReference ? (
          <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-5 text-center text-xs text-[var(--ink-muted)]">
            {studyMode === "wrong"
              ? "错题重考模式下，提交后可查看审题立意要点、参考范文与 AI 批改。"
              : "考试模式下，完成写作并提交后可查看审题立意要点、参考范文与 AI 批改。"}
          </div>
        ) : (
          referenceContent
        )}
      </section>
    </div>
  );
}
