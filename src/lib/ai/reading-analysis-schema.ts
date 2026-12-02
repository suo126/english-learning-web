import { z } from "zod";

export const ReadingPolaritySchema = z.enum([
  "positive",
  "negative",
  "contrast",
  "neutral",
]);

export type ReadingPolarity = z.infer<typeof ReadingPolaritySchema>;

export const ReadingReferentSchema = z.object({
  /** Exact token or short phrase in the sentence, e.g. "it", "this", "that drop", "the move" */
  pronoun: z.string().min(1),
  /** Concrete Chinese/English explanation of what it refers to */
  refersTo: z.string().min(1),
  /** Optional target sentence.id in the passage to jump back and highlight */
  targetSentenceId: z.string().optional(),
});

export type ReadingReferent = z.infer<typeof ReadingReferentSchema>;

export const ReadingSentenceAnatomySchema = z.object({
  sentenceId: z.string().min(1),
  /** Exact contiguous English substring(s) forming the core subject */
  subject: z.string().default(""),
  /** Exact contiguous English substring(s) forming the core predicate verb phrase */
  predicate: z.string().default(""),
  /** Exact contiguous English substring(s) forming the core object / complement */
  object: z.string().default(""),
  /** Optional modifier / parenthetical clauses to visually dim */
  modifiers: z.array(z.string()).default([]),
  /** Explicit contrast or implicit negative trigger words in the sentence */
  turnWords: z.array(z.string()).default([]),
  /** Semantic polarity of the sentence */
  polarity: ReadingPolaritySchema.default("neutral"),
  /** Short Chinese polarity/tone note */
  polarityNote: z.string().default(""),
  /** Empty-subject / pronoun referents in this sentence */
  referents: z.array(ReadingReferentSchema).default([]),
  /** One-line plain Chinese summary of the sentence backbone */
  backboneZh: z.string().default(""),
});

export type ReadingSentenceAnatomy = z.infer<typeof ReadingSentenceAnatomySchema>;

export const ReadingPassageMapItemSchema = z.object({
  paragraphId: z.string().min(1),
  paragraphLabel: z.string().default(""),
  mainIdea: z.string().min(1),
  /** Emotional / logical shift tag, e.g. "引出现象", "转折批判", "实验佐证", "对策展望" */
  toneShift: z.string().default(""),
  polarity: ReadingPolaritySchema.default("neutral"),
});

export type ReadingPassageMapItem = z.infer<typeof ReadingPassageMapItemSchema>;

export const ReadingSynonymPairSchema = z.object({
  passagePhrase: z.string().min(1),
  optionPhrase: z.string().min(1),
});

export type ReadingSynonymPair = z.infer<typeof ReadingSynonymPairSchema>;

export const ReadingDistractorSchema = z.object({
  key: z.string().min(1),
  /** Whether this distractor uses original passage words as a surface trap */
  isOriginalWordTrap: z.boolean().default(false),
  /** Trap category label, e.g. "原词诱饵", "时间/主体错位", "因果倒置", "极性反转", "指代错位", "无中生有" */
  trapLabel: z.string().default("逻辑错位"),
  /** Concise explanation of why this option is wrong */
  reason: z.string().min(1),
});

export type ReadingDistractor = z.infer<typeof ReadingDistractorSchema>;

export const ReadingClozeGapSchema = z.object({
  /** Required part of speech, e.g. "形容词 (adj.)", "动词原形 (v.)", "不可数名词 (n.)" */
  requiredPos: z.string().default(""),
  /** Syntactic role in sentence backbone, e.g. "系动词 feels 后作表语" */
  syntaxRole: z.string().default(""),
  /** Expected semantic polarity in context */
  contextPolarity: ReadingPolaritySchema.default("neutral"),
  /** Word-bank candidates sharing the same POS with brief elimination notes */
  samePosCandidates: z
    .array(
      z.object({
        key: z.string().min(1),
        word: z.string().min(1),
        pos: z.string().default(""),
        verdict: z.string().min(1),
      })
    )
    .default([]),
});

export type ReadingClozeGap = z.infer<typeof ReadingClozeGapSchema>;

export const ReadingQuestionAnalysisSchema = z.object({
  questionId: z.string().min(1),
  questionNumber: z.number().int().positive(),
  /** Question type label, e.g. "细节事实题", "态度推断题", "段落信息匹配", "选词填空·词性语境" */
  questionType: z.string().default("阅读理解"),
  /** Keywords highlighted in the question stem */
  stemKeywords: z.array(z.string()).default([]),
  /** Matched paragraph label/range, e.g. "第 2 段" or "B 段" */
  paragraphRange: z.string().default(""),
  /** Exact evidence sentence IDs (overrides heuristic evidenceSentenceIds) */
  evidenceSentenceIds: z.array(z.string()).default([]),
  /** Trap / method topic IDs for auto-pinning in Tab 4 (防坑专题) */
  trapTags: z.array(z.string()).default([]),
  /** Pre-option prediction before looking at choices */
  prePrediction: z.string().default(""),
  /** Correct answer letter */
  correctKey: z.string().min(1),
  /** Passage-to-option synonym / paraphrase pairs */
  synonymPairs: z.array(ReadingSynonymPairSchema).default([]),
  /** Complete reasoning for the correct option */
  correctReasoning: z.string().default(""),
  /** Per-distractor breakdown (for careful_reading) */
  distractors: z.array(ReadingDistractorSchema).default([]),
  /** Specialized gap & POS breakdown (for banked_cloze) */
  clozeGap: ReadingClozeGapSchema.optional(),
});

export type ReadingQuestionAnalysis = z.infer<
  typeof ReadingQuestionAnalysisSchema
>;

export const ReadingUnitAnalysisSchema = z.object({
  paperId: z.string().min(1),
  unitId: z.string().min(1),
  unitType: z.enum(["careful_reading", "long_reading", "banked_cloze"]),
  passageMap: z.array(ReadingPassageMapItemSchema).default([]),
  /** Question-to-paragraph zone mapping summary */
  questionZones: z
    .array(
      z.object({
        questionRange: z.string().min(1),
        paragraphHint: z.string().min(1),
        focus: z.string().default(""),
      })
    )
    .default([]),
  /** Core pitfalls to watch out for in this specific passage */
  corePitfalls: z.array(z.string()).default([]),
  /** Sentence-level Chinese translations keyed by sentence.id */
  sentenceTranslations: z.record(z.string(), z.string()).default({}),
  /** Long/evidence sentence backbone, polarity, turn words, and referents */
  sentenceAnatomy: z.array(ReadingSentenceAnatomySchema).default([]),
  /** Per-question deep analysis */
  questions: z.array(ReadingQuestionAnalysisSchema).default([]),
});

export type ReadingUnitAnalysis = z.infer<typeof ReadingUnitAnalysisSchema>;
