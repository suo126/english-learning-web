"use client";

import { Languages, Sparkles } from "lucide-react";
import type { TranslationSection } from "@/lib/schema/paper";
import { TokenizedText } from "./TokenizedText";

interface TranslationViewProps {
  section: TranslationSection;
  isReview: boolean;
  value: string;
  onChange: (text: string) => void;
  onWordClick: (word: string, contextSentence: string, rect: DOMRect) => void;
}

export function TranslationView({
  section,
  isReview,
  value,
  onChange,
  onWordClick,
}: TranslationViewProps) {
  const sentenceBreakdown = section.sentenceBreakdown ?? [];

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left: Source Chinese + Translation Editor */}
      <section className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs lg:col-span-6 sm:p-6">
        <div className="border-b border-[var(--paper-border)] pb-3">
          <div className="text-xs font-semibold text-[var(--accent)]">
            {section.title} {section.topicTag ? `· ${section.topicTag}` : ""}
          </div>
          <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">
            汉译英专项作答
          </h2>
        </div>

        <p className="text-xs italic text-[var(--ink-muted)]">
          {section.directions}
        </p>

        <div className="rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-[15px] leading-loose text-[var(--ink)]">
          {section.sourceZh}
        </div>

        <div>
          <label
            htmlFor="translation-editor"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]"
          >
            <Languages className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>你的英文译文</span>
          </label>
          <textarea
            id="translation-editor"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={10}
            placeholder="Translate the Chinese paragraph above into English..."
            className="font-reading w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-4 text-[15px] leading-relaxed text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none"
          />
        </div>
      </section>

      {/* Right: Reference & Sentence Breakdown */}
      <section className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-5 shadow-xs lg:col-span-6 sm:p-6">
        <h3 className="border-b border-[var(--paper-border)] pb-3 text-sm font-bold text-[var(--ink)]">
          参考译文与逐句拆解
        </h3>

        {!isReview ? (
          <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-6 text-center text-xs text-[var(--ink-muted)]">
            交卷或切换至「复盘态」后，将展示完整参考译文与逐句断句/重难点讲解。
          </div>
        ) : (
          <div className="space-y-5">
            {section.referenceEn ? (
              <div className="rounded-xl bg-[var(--paper-bg)] p-4">
                <div className="mb-1.5 text-xs font-semibold text-[var(--accent)]">
                  完整参考译文（支持点词查词）
                </div>
                <p className="font-reading text-sm leading-relaxed text-[var(--ink)]">
                  <TokenizedText
                    text={section.referenceEn}
                    allowWordLookup={true}
                    onWordClick={onWordClick}
                  />
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-5 text-xs leading-relaxed text-[var(--ink-muted)]">
                当前试卷为 Core 层入库数据，未预置参考译文与逐句拆解；二期接入 AI 批改后可一键生成参考译文与润色并写入本地缓存。
              </div>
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
                        allowWordLookup={true}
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

            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                二期规划：将接入四级翻译 15 分制 AI 批改与地道表达润色建议。
              </span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
