"use client";

import { Languages } from "lucide-react";
import type { StudyMode } from "@/lib/practice/modes";
import type { TranslationSection } from "@/lib/schema/paper";
import type { SubjectiveGradeReport } from "@/lib/scoring/subjective";
import { SubjectiveGradePanel } from "./SubjectiveGradePanel";
import { TokenizedText } from "./TokenizedText";

interface TranslationViewProps {
  paperId: string;
  section: TranslationSection;
  studyMode: StudyMode;
  unitSubmitted: boolean;
  value: string;
  onChange: (text: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
  onGraded?: (kind: "writing" | "translation", report: SubjectiveGradeReport) => void;
  restoredFromDraft?: boolean;
}

export function TranslationView({
  paperId,
  section,
  studyMode,
  unitSubmitted,
  value,
  onChange,
  onWordClick,
  onGraded,
  restoredFromDraft = false,
}: TranslationViewProps) {
  const sentenceBreakdown = section.sentenceBreakdown ?? [];

  const isStrictBlindExam =
    (studyMode === "exam" || studyMode === "wrong") && !unitSubmitted;
  const isReadingOnly = studyMode === "reading";
  const isAnalysisMode = studyMode === "analysis";
  const showDraftEditor =
    studyMode === "study" || studyMode === "exam" || studyMode === "wrong";
  const showReference = !isStrictBlindExam;
  const showGradePanel = !isReadingOnly && !isAnalysisMode;
  const allowWordLookup = !isStrictBlindExam;
  const hasAnyReference =
    Boolean(section.referenceEn) || sentenceBreakdown.length > 0;

  const referenceContent = (
    <div className="space-y-5">
      {section.referenceEn ? (
        <div className="rounded-xl bg-[var(--paper-bg)] p-4">
          <div className="mb-1.5 text-xs font-semibold text-[var(--accent)]">
            完整参考译文（支持点词查词）
          </div>
          <p className="font-reading text-sm leading-relaxed text-[var(--ink)]">
            <TokenizedText
              text={section.referenceEn}
              allowWordLookup={allowWordLookup}
              onWordClick={onWordClick}
            />
          </p>
        </div>
      ) : (
        !isReadingOnly && (
          <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-5 text-xs leading-relaxed text-[var(--ink-muted)]">
            本卷暂未提供参考译文。
          </div>
        )
      )}

      {sentenceBreakdown.length > 0 && (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-[var(--accent)]">
            逐句对照与句法要点
          </div>
          {sentenceBreakdown.map((item, idx) => (
            <div
              key={item.id}
              className="space-y-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)]/60 p-3.5 text-xs"
            >
              <div className="font-medium text-[var(--ink)]">
                {idx + 1}. {item.zh}
              </div>
              <div className="font-reading text-[13px] leading-relaxed text-[var(--correct)]">
                <TokenizedText
                  text={item.refEn}
                  allowWordLookup={allowWordLookup}
                  onWordClick={onWordClick}
                />
              </div>
              {item.notes && (
                <div className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  要点：{item.notes}
                </div>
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
          <div className="border-b border-[var(--paper-border)] pb-3">
            <div className="text-xs font-semibold text-[var(--accent)]">
              {section.title} {section.topicTag ? `· ${section.topicTag}` : ""}
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">
              汉译英原文与参考译文精读
            </h2>
          </div>

          <p className="text-xs italic text-[var(--ink-muted)]">
            <TokenizedText
              text={section.directions}
              allowWordLookup={allowWordLookup}
              onWordClick={onWordClick}
            />
          </p>

          <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-[15px] leading-loose text-[var(--ink)]">
            {section.sourceZh}
          </div>

          {hasAnyReference && referenceContent}
        </section>
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left: Source Chinese + Optional Translation Editor */}
      <section className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs lg:col-span-6 sm:p-6">
        <div className="border-b border-[var(--paper-border)] pb-3">
          <div className="text-xs font-semibold text-[var(--accent)]">
            {section.title} {section.topicTag ? `· ${section.topicTag}` : ""}
          </div>
          <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">
            {showDraftEditor ? "汉译英专项作答" : "汉译英原题文本"}
          </h2>
        </div>

        <p className="text-xs italic text-[var(--ink-muted)]">
          <TokenizedText
            text={section.directions}
            allowWordLookup={allowWordLookup}
            onWordClick={onWordClick}
          />
        </p>

        <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-[15px] leading-loose text-[var(--ink)]">
          {section.sourceZh}
        </div>

        {showDraftEditor && (
          <div>
            <label
              htmlFor="translation-editor"
              className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--ink)]"
            >
              <Languages className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>你的英文译文</span>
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
              id="translation-editor"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              rows={10}
              placeholder="Translate the Chinese paragraph above into English…"
              className="font-reading w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-[15px] leading-relaxed text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none"
            />
          </div>
        )}
      </section>

      {/* Right: Reference & Sentence Breakdown */}
      <section className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs lg:col-span-6 sm:p-6">
        <h3 className="border-b border-[var(--paper-border)] pb-3 text-sm font-bold text-[var(--ink)]">
          {section.referenceEn ? "参考译文与逐句拆解" : "翻译提示"}
        </h3>

        {showGradePanel &&
          (isStrictBlindExam ? (
            <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-xs leading-relaxed text-[var(--ink-muted)]">
              <div className="mb-1 text-sm font-bold text-[var(--ink)]">
                四级翻译 15 分制本地估分
              </div>
              考试模式下已隐藏实时批改，请交卷或切换至「解析模式 /
              精学模式」查看估分与建议。
            </div>
          ) : (
            <SubjectiveGradePanel
              paperId={paperId}
              section={section}
              kind="translation"
              text={value}
              onWordClick={onWordClick}
              onGraded={onGraded}
            />
          ))}

        {!showReference ? (
          <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-5 text-center text-xs text-[var(--ink-muted)]">
            {studyMode === "wrong"
              ? "错题重考模式下，提交后将展示完整参考译文、逐句拆解与 AI 批改。"
              : "考试模式下，提交后将展示完整参考译文、逐句拆解与 AI 批改。"}
          </div>
        ) : (
          referenceContent
        )}
      </section>
    </div>
  );
}
