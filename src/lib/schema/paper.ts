import { z } from "zod";

/**
 * ============================================================================
 * Two-Layer Paper Contract: Core (Required for batch ingest) + Enriched (Optional)
 * ============================================================================
 * - Core layer: paper metadata, prompts, options, correct answers, passage/script
 *   text, and audio filenames. Lightweight subagents & batch-convert only need
 *   to satisfy Core.
 * - Enriched layer: sentence-level Chinese translations (`zh`), `evidenceSentenceIds`,
 *   `explanation`, `outlinePoints`, `modelEssay`, `referenceEn`, `sentenceBreakdown`,
 *   and sentence timestamps (`startMs`/`endMs`). All are `.optional()` and can be
 *   generated on demand in Review mode via LLM + `ai_cache`.
 */

const NormalizedKeySchema = z
  .string()
  .trim()
  .min(1)
  .transform((v) => v.toUpperCase());

// ----------------------------------------------------------------------------
// 1. Primitives: Sentence / Paragraph / Option / ObjectiveQuestion
// ----------------------------------------------------------------------------

export const SentenceCoreSchema = z.object({
  id: z.string().min(1, "Sentence id is required"),
  en: z.string().min(1, "Sentence English text is required"),
  speaker: z.string().optional(),
});

export const SentenceEnrichedSchema = z.object({
  zh: z.string().optional(),
  startMs: z.number().int().nonnegative().optional(),
  endMs: z.number().int().positive().optional(),
});

export const SentenceSchema = SentenceCoreSchema.merge(
  SentenceEnrichedSchema
).refine(
  (s) =>
    (s.startMs === undefined && s.endMs === undefined) ||
    (s.startMs !== undefined && s.endMs !== undefined && s.endMs > s.startMs),
  {
    message:
      "Sentence startMs and endMs must both be set with endMs > startMs",
  }
);

export const ParagraphSchema = z.object({
  id: z.string().min(1),
  label: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .optional(),
  sentences: z.array(SentenceSchema).min(1),
});

export const OptionCoreSchema = z.object({
  key: NormalizedKeySchema,
  text: z.string().min(1),
});

export const OptionEnrichedSchema = z.object({
  zh: z.string().optional(),
});

export const OptionSchema = OptionCoreSchema.merge(OptionEnrichedSchema);

export const ObjectiveQuestionCoreSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  prompt: z.string().optional(),
  options: z.array(OptionSchema).optional(),
  answer: NormalizedKeySchema,
});

export const ObjectiveQuestionEnrichedSchema = z.object({
  promptZh: z.string().optional(),
  evidenceSentenceIds: z.array(z.string()).optional(),
  explanation: z.string().optional(),
  scoreWeight: z.number().positive().optional(),
});

export const ObjectiveQuestionSchema = ObjectiveQuestionCoreSchema.merge(
  ObjectiveQuestionEnrichedSchema
);

// ----------------------------------------------------------------------------
// 2. Part I: Writing (Core + Enriched)
// ----------------------------------------------------------------------------

export const WritingCoreSchema = z.object({
  id: z.string().default("part1-writing"),
  title: z.string().default("Part I Writing"),
  directions: z.string().min(1),
  topicType: z.string().optional(),
  timeLimitMinutes: z.number().int().positive().default(30),
  minWords: z.number().int().positive().default(120),
  maxWords: z.number().int().positive().default(180),
});

export const WritingEnrichedSchema = z.object({
  outlinePoints: z.array(z.string()).optional(),
  modelEssay: z.array(ParagraphSchema).optional(),
});

export const WritingSectionSchema = WritingCoreSchema.merge(
  WritingEnrichedSchema
);

// ----------------------------------------------------------------------------
// 3. Part II: Listening (Supports standalone unit audioFile OR shared audio slice)
// ----------------------------------------------------------------------------

export const ListeningUnitCoreSchema = z.object({
  id: z.string().min(1),
  section: z.enum(["section_a", "section_b", "section_c"]),
  sectionLabel: z.string().min(1),
  title: z.string().min(1),
  directions: z.string().optional(),
  /**
   * Unit-level standalone audio file (e.g. "section-a-1.mp3"), plays from 0ms to end
   * when audioStartMs/audioEndMs are omitted. Falls back to `parts.listening.audioFile`.
   */
  audioFile: z.string().min(1).optional(),
  transcript: z.array(ParagraphSchema).min(1),
  questions: z.array(ObjectiveQuestionSchema).min(1),
});

export const ListeningUnitEnrichedSchema = z.object({
  audioStartMs: z.number().int().nonnegative().optional(),
  audioEndMs: z.number().int().positive().optional(),
});

export const ListeningUnitSchema = ListeningUnitCoreSchema.merge(
  ListeningUnitEnrichedSchema
).refine(
  (u) =>
    u.audioStartMs === undefined ||
    u.audioEndMs === undefined ||
    u.audioEndMs > u.audioStartMs,
  {
    message: "Listening unit audioEndMs must be greater than audioStartMs",
  }
);

export const ListeningPartSchema = z.object({
  title: z.string().default("Part II Listening Comprehension"),
  timeLimitMinutes: z.number().int().positive().default(25),
  /** Optional shared paper-level audio file when all units share one track */
  audioFile: z.string().min(1).optional(),
  units: z.array(ListeningUnitSchema).min(1),
});

// ----------------------------------------------------------------------------
// 4. Part III: Reading
// ----------------------------------------------------------------------------

export const BankedClozeUnitSchema = z.object({
  id: z.string().min(1),
  type: z.literal("banked_cloze"),
  sectionLabel: z.string().default("Section A · 选词填空"),
  title: z.string().min(1),
  directions: z.string().optional(),
  wordBank: z.array(OptionSchema).min(10),
  paragraphs: z.array(ParagraphSchema).min(1),
  questions: z.array(ObjectiveQuestionSchema).min(1),
});

export const LongReadingUnitSchema = z.object({
  id: z.string().min(1),
  type: z.literal("long_reading"),
  sectionLabel: z.string().default("Section B · 长篇阅读"),
  title: z.string().min(1),
  directions: z.string().optional(),
  paragraphs: z.array(ParagraphSchema).min(1),
  questions: z.array(ObjectiveQuestionSchema).min(1),
});

export const CarefulReadingUnitSchema = z.object({
  id: z.string().min(1),
  type: z.literal("careful_reading"),
  sectionLabel: z.string().default("Section C · 仔细阅读"),
  title: z.string().min(1),
  directions: z.string().optional(),
  paragraphs: z.array(ParagraphSchema).min(1),
  questions: z.array(ObjectiveQuestionSchema).min(1),
});

export const ReadingUnitSchema = z.discriminatedUnion("type", [
  BankedClozeUnitSchema,
  LongReadingUnitSchema,
  CarefulReadingUnitSchema,
]);

export const ReadingPartSchema = z.object({
  title: z.string().default("Part III Reading Comprehension"),
  timeLimitMinutes: z.number().int().positive().default(40),
  units: z.array(ReadingUnitSchema).min(1),
});

// ----------------------------------------------------------------------------
// 5. Part IV: Translation (Core + Enriched)
// ----------------------------------------------------------------------------

export const TranslationSentenceSchema = z.object({
  id: z.string().min(1),
  zh: z.string().min(1),
  refEn: z.string().min(1),
  notes: z.string().optional(),
});

export const TranslationCoreSchema = z.object({
  id: z.string().default("part4-translation"),
  title: z.string().default("Part IV Translation"),
  directions: z.string().min(1),
  topicTag: z.string().optional(),
  timeLimitMinutes: z.number().int().positive().default(30),
  sourceZh: z.string().min(1),
});

export const TranslationEnrichedSchema = z.object({
  referenceEn: z.string().min(1).optional(),
  sentenceBreakdown: z.array(TranslationSentenceSchema).optional(),
});

export const TranslationSectionSchema = TranslationCoreSchema.merge(
  TranslationEnrichedSchema
);

// ----------------------------------------------------------------------------
// 6. Root Paper Schema (Core + Enriched compatible)
// ----------------------------------------------------------------------------

export const PaperSchema = z.object({
  schemaVersion: z.literal("1.0").default("1.0"),
  id: z
    .string()
    .regex(/^[a-z0-9-]+$/, "paper.id must be kebab-case (a-z, 0-9, -)"),
  examType: z.enum(["cet4", "cet6"]).default("cet4"),
  title: z.string().min(1),
  year: z.number().int().min(1990).max(2100),
  month: z.number().int().min(1).max(12),
  setNumber: z.number().int().min(1).max(10).default(1),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  tags: z.array(z.string()).default([]),
  description: z.string().optional(),
  parts: z
    .object({
      writing: WritingSectionSchema.optional(),
      listening: ListeningPartSchema.optional(),
      reading: ReadingPartSchema.optional(),
      translation: TranslationSectionSchema.optional(),
    })
    .refine(
      (p) =>
        Boolean(p.writing || p.listening || p.reading || p.translation),
      { message: "parts must contain at least one section" }
    ),
});

export type Sentence = z.infer<typeof SentenceSchema>;
export type Paragraph = z.infer<typeof ParagraphSchema>;
export type Option = z.infer<typeof OptionSchema>;
export type ObjectiveQuestion = z.infer<typeof ObjectiveQuestionSchema>;
export type WritingSection = z.infer<typeof WritingSectionSchema>;
export type ListeningUnit = z.infer<typeof ListeningUnitSchema>;
export type ListeningPart = z.infer<typeof ListeningPartSchema>;
export type ReadingUnit = z.infer<typeof ReadingUnitSchema>;
export type ReadingPart = z.infer<typeof ReadingPartSchema>;
export type TranslationSection = z.infer<typeof TranslationSectionSchema>;
export type Paper = z.infer<typeof PaperSchema>;

export interface PaperValidationIssue {
  path: string;
  message: string;
}

/**
 * Resolves the effective audio filename for a listening unit.
 * Priority: unit-level `audioFile` > paper-level `parts.listening.audioFile`.
 */
export function resolveUnitAudioFile(
  unit: ListeningUnit,
  listeningPart?: ListeningPart
): string | null {
  return unit.audioFile?.trim() || listeningPart?.audioFile?.trim() || null;
}

/**
 * Performs semantic and cross-reference validation beyond structural Zod parsing.
 * Strictly enforces Core layer integrity while keeping Enriched fields optional
 * (e.g., missing sentence timestamps, missing zh translations, or omitted
 * evidenceSentenceIds pass silently without error).
 */
export function validatePaperIntegrity(
  paper: Paper,
  expectedFolderId?: string
): PaperValidationIssue[] {
  const issues: PaperValidationIssue[] = [];

  if (expectedFolderId && paper.id !== expectedFolderId) {
    issues.push({
      path: "id",
      message: `paper.id ("${paper.id}") does not match directory name ("${expectedFolderId}")`,
    });
  }

  const seenSentenceIds = new Set<string>();
  const seenQuestionIds = new Set<string>();
  const seenUnitIds = new Set<string>();

  const registerUnitId = (id: string, path: string) => {
    if (seenUnitIds.has(id)) {
      issues.push({ path, message: `Duplicate unit id "${id}"` });
    }
    seenUnitIds.add(id);
  };

  const registerParagraphs = (
    paragraphs: Paragraph[],
    pathPrefix: string
  ): Set<string> => {
    const localIds = new Set<string>();
    paragraphs.forEach((p, pIdx) => {
      p.sentences.forEach((s, sIdx) => {
        if (seenSentenceIds.has(s.id)) {
          issues.push({
            path: `${pathPrefix}.paragraphs[${pIdx}].sentences[${sIdx}].id`,
            message: `Duplicate sentence id "${s.id}"`,
          });
        }
        seenSentenceIds.add(s.id);
        localIds.add(s.id);
      });
    });
    return localIds;
  };

  // Part I: Writing
  if (paper.parts.writing) {
    registerUnitId(paper.parts.writing.id, "parts.writing.id");
    if (paper.parts.writing.modelEssay?.length) {
      registerParagraphs(
        paper.parts.writing.modelEssay,
        "parts.writing.modelEssay"
      );
    }
  }

  // Part II: Listening
  if (paper.parts.listening) {
    const listeningPart = paper.parts.listening;
    listeningPart.units.forEach((unit, uIdx) => {
      const unitPath = `parts.listening.units[${uIdx}]`;
      registerUnitId(unit.id, `${unitPath}.id`);
      const localSentenceIds = registerParagraphs(unit.transcript, unitPath);

      // Soft-publish: audioFile is optional; missing audio is allowed and displayed gracefully in UI
      // (When audioFile IS provided, validate-dir.ts verifies the file exists on disk.)

      // Sentence timestamps are optional; only validate monotonicity when present
      let prevStart = -1;
      unit.transcript.forEach((p, pIdx) => {
        p.sentences.forEach((s, sIdx) => {
          if (s.startMs !== undefined && s.endMs !== undefined) {
            if (s.startMs < prevStart) {
              issues.push({
                path: `${unitPath}.transcript[${pIdx}].sentences[${sIdx}].startMs`,
                message: `Timestamp startMs (${s.startMs}) must be monotonically non-decreasing (prev ${prevStart})`,
              });
            }
            prevStart = s.startMs;
          }
        });
      });

      unit.questions.forEach((q, qIdx) => {
        const qPath = `${unitPath}.questions[${qIdx}]`;
        if (seenQuestionIds.has(q.id)) {
          issues.push({
            path: `${qPath}.id`,
            message: `Duplicate question id "${q.id}"`,
          });
        }
        seenQuestionIds.add(q.id);

        if (!q.options || q.options.length < 2) {
          issues.push({
            path: `${qPath}.options`,
            message: `Listening question ${q.number} must define options`,
          });
        } else if (!q.options.some((o) => o.key === q.answer)) {
          issues.push({
            path: `${qPath}.answer`,
            message: `Answer "${q.answer}" not found in question ${q.number} options`,
          });
        }

        // Enriched field: only validate references when provided
        q.evidenceSentenceIds?.forEach((evId) => {
          if (!localSentenceIds.has(evId)) {
            issues.push({
              path: `${qPath}.evidenceSentenceIds`,
              message: `Evidence sentence id "${evId}" does not exist in unit "${unit.id}"`,
            });
          }
        });
      });
    });
  }

  // Part III: Reading
  if (paper.parts.reading) {
    paper.parts.reading.units.forEach((unit, uIdx) => {
      const unitPath = `parts.reading.units[${uIdx}]`;
      registerUnitId(unit.id, `${unitPath}.id`);
      const localSentenceIds = registerParagraphs(unit.paragraphs, unitPath);

      const paragraphLabels = new Set(
        unit.paragraphs.map((p) => p.label).filter((l): l is string => Boolean(l))
      );

      unit.questions.forEach((q, qIdx) => {
        const qPath = `${unitPath}.questions[${qIdx}]`;
        if (seenQuestionIds.has(q.id)) {
          issues.push({
            path: `${qPath}.id`,
            message: `Duplicate question id "${q.id}"`,
          });
        }
        seenQuestionIds.add(q.id);

        if (unit.type === "banked_cloze") {
          if (!unit.wordBank.some((w) => w.key === q.answer)) {
            issues.push({
              path: `${qPath}.answer`,
              message: `Banked cloze answer "${q.answer}" not found in wordBank`,
            });
          }
        } else if (unit.type === "long_reading") {
          if (!paragraphLabels.has(q.answer)) {
            issues.push({
              path: `${qPath}.answer`,
              message: `Long reading answer "${q.answer}" does not match any paragraph label`,
            });
          }
        } else if (unit.type === "careful_reading") {
          if (!q.options || q.options.length < 2) {
            issues.push({
              path: `${qPath}.options`,
              message: `Careful reading question ${q.number} must define options`,
            });
          } else if (!q.options.some((o) => o.key === q.answer)) {
            issues.push({
              path: `${qPath}.answer`,
              message: `Answer "${q.answer}" not found in question ${q.number} options`,
            });
          }
        }

        // Enriched field: only validate references when provided
        q.evidenceSentenceIds?.forEach((evId) => {
          if (!localSentenceIds.has(evId)) {
            issues.push({
              path: `${qPath}.evidenceSentenceIds`,
              message: `Evidence sentence id "${evId}" does not exist in unit "${unit.id}"`,
            });
          }
        });
      });
    });
  }

  // Part IV: Translation
  if (paper.parts.translation) {
    registerUnitId(paper.parts.translation.id, "parts.translation.id");
  }

  return issues;
}
