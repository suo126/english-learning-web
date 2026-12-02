import {
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const attempts = sqliteTable("attempts", {
  id: text("id").primaryKey(),
  paperId: text("paper_id").notNull(),
  scope: text("scope").notNull(), // "full" | "listening" | "reading" | "writing" | "translation" | unitId
  mode: text("mode").notNull(), // "practice" | "exam"
  answersJson: text("answers_json").notNull(),
  eliminatedJson: text("eliminated_json").notNull().default("{}"),
  objectiveCorrect: integer("objective_correct").notNull().default(0),
  objectiveTotal: integer("objective_total").notNull().default(0),
  estimatedScore: real("estimated_score"),
  durationSec: integer("duration_sec").notNull().default(0),
  submittedAt: text("submitted_at").notNull(),
});

export const wrongQuestions = sqliteTable(
  "wrong_questions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    paperId: text("paper_id").notNull(),
    paperTitle: text("paper_title").notNull(),
    unitId: text("unit_id").notNull(),
    unitTitle: text("unit_title").notNull(),
    partType: text("part_type").notNull(), // "listening" | "reading"
    questionId: text("question_id").notNull(),
    questionNumber: integer("question_number").notNull(),
    promptSnapshot: text("prompt_snapshot").notNull(),
    userAnswer: text("user_answer").notNull(),
    correctAnswer: text("correct_answer").notNull(),
    wrongCount: integer("wrong_count").notNull().default(1),
    status: text("status").notNull().default("unresolved"), // "unresolved" | "resolved"
    note: text("note").notNull().default(""),
    errorTags: text("error_tags").notNull().default("[]"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("wrong_paper_question_idx").on(table.paperId, table.questionId),
  ]
);

export const vocabEntries = sqliteTable("vocab_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  word: text("word").notNull().unique(),
  phonetic: text("phonetic").notNull().default(""),
  meaning: text("meaning").notNull(),
  contextSentence: text("context_sentence").notNull().default(""),
  paperId: text("paper_id"),
  unitId: text("unit_id"),
  note: text("note").notNull().default(""),
  mastered: integer("mastered").notNull().default(0),
  reviewCount: integer("review_count").notNull().default(0),
  easeFactor: real("ease_factor").notNull().default(2.5),
  intervalDays: integer("interval_days").notNull().default(0),
  nextReviewAt: text("next_review_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const dictCache = sqliteTable("dict_cache", {
  word: text("word").primaryKey(),
  phonetic: text("phonetic").notNull().default(""),
  audioUrl: text("audio_url").notNull().default(""),
  zhSummary: text("zh_summary").notNull().default(""),
  meaningsJson: text("meanings_json").notNull(),
  source: text("source").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

export const aiCache = sqliteTable("ai_cache", {
  cacheKey: text("cache_key").primaryKey(),
  kind: text("kind").notNull(),
  model: text("model").notNull(),
  contentJson: text("content_json").notNull(),
  createdAt: text("created_at").notNull(),
});

export type AttemptRow = typeof attempts.$inferSelect;
export type WrongQuestionRow = typeof wrongQuestions.$inferSelect;
export type VocabEntryRow = typeof vocabEntries.$inferSelect;
export type DictCacheRow = typeof dictCache.$inferSelect;
export type AiCacheRow = typeof aiCache.$inferSelect;
