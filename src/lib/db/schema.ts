import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull().default("guest"), // "guest" | "account"
    email: text("email"),
    passwordHash: text("password_hash"),
    guestTokenHash: text("guest_token_hash"),
    displayName: text("display_name"),
    targetExamDate: text("target_exam_date"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    mergedInto: text("merged_into"),
  },
  (table) => [
    uniqueIndex("users_email_idx").on(table.email),
    uniqueIndex("users_guest_token_idx").on(table.guestTokenHash),
  ]
);

export const attempts = sqliteTable(
  "attempts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .default("legacy")
      .references(() => users.id, { onDelete: "cascade" }),
    paperId: text("paper_id").notNull(),
    paperHash: text("paper_hash").notNull().default(""),
    scope: text("scope").notNull(), // "full" | "listening" | "reading" | "writing" | "translation" | unitId
    mode: text("mode").notNull(), // "practice" | "exam"
    answersJson: text("answers_json").notNull(),
    eliminatedJson: text("eliminated_json").notNull().default("{}"),
    objectiveCorrect: integer("objective_correct").notNull().default(0),
    objectiveTotal: integer("objective_total").notNull().default(0),
    estimatedScore: real("estimated_score"),
    durationSec: integer("duration_sec").notNull().default(0),
    submittedAt: text("submitted_at").notNull(),
  },
  (table) => [
    index("attempts_user_time_idx").on(table.userId, table.submittedAt),
    index("attempts_user_paper_idx").on(table.userId, table.paperId),
  ]
);

export const wrongQuestions = sqliteTable(
  "wrong_questions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .default("legacy")
      .references(() => users.id, { onDelete: "cascade" }),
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
    correctStreak: integer("correct_streak").notNull().default(0),
    status: text("status").notNull().default("unresolved"), // "unresolved" | "resolved"
    nextReviewAt: text("next_review_at"),
    lastAnsweredAt: text("last_answered_at"),
    note: text("note").notNull().default(""),
    errorTags: text("error_tags").notNull().default("[]"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("wrong_user_paper_question_idx").on(
      table.userId,
      table.paperId,
      table.questionId
    ),
    index("wrong_user_due_idx").on(
      table.userId,
      table.status,
      table.nextReviewAt
    ),
  ]
);

export const vocabEntries = sqliteTable(
  "vocab_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .default("legacy")
      .references(() => users.id, { onDelete: "cascade" }),
    word: text("word").notNull(),
    phonetic: text("phonetic").notNull().default(""),
    meaning: text("meaning").notNull(),
    contextSentence: text("context_sentence").notNull().default(""),
    paperId: text("paper_id"),
    unitId: text("unit_id"),
    sentenceId: text("sentence_id"),
    note: text("note").notNull().default(""),
    mastered: integer("mastered").notNull().default(0),
    reviewCount: integer("review_count").notNull().default(0),
    easeFactor: real("ease_factor").notNull().default(2.5),
    intervalDays: integer("interval_days").notNull().default(0),
    nextReviewAt: text("next_review_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("vocab_user_word_idx").on(table.userId, table.word),
    index("vocab_user_due_idx").on(
      table.userId,
      table.mastered,
      table.nextReviewAt
    ),
  ]
);

export const dictCache = sqliteTable("dict_cache", {
  word: text("word").primaryKey(),
  phonetic: text("phonetic").notNull().default(""),
  audioUrl: text("audio_url").notNull().default(""),
  zhSummary: text("zh_summary").notNull().default(""),
  meaningsJson: text("meanings_json").notNull(),
  source: text("source").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

export const subjectiveGrades = sqliteTable(
  "subjective_grades",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .default("legacy")
      .references(() => users.id, { onDelete: "cascade" }),
    paperId: text("paper_id").notNull(),
    kind: text("kind").notNull(), // "writing" | "translation"
    textHash: text("text_hash").notNull(),
    source: text("source").notNull(), // "ai" | "offline"
    model: text("model").notNull().default(""),
    score15: real("score15").notNull(),
    score106: real("score106").notNull(),
    reportJson: text("report_json").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("subjective_user_paper_kind_hash_idx").on(
      table.userId,
      table.paperId,
      table.kind,
      table.textHash
    ),
    index("subjective_user_paper_kind_time_idx").on(
      table.userId,
      table.paperId,
      table.kind,
      table.updatedAt
    ),
  ]
);

export const userPaperState = sqliteTable(
  "user_paper_state",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .default("legacy")
      .references(() => users.id, { onDelete: "cascade" }),
    paperId: text("paper_id").notNull(),
    highlightsJson: text("highlights_json").notNull().default("{}"),
    notesJson: text("notes_json").notNull().default("{}"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("user_paper_state_user_paper_idx").on(
      table.userId,
      table.paperId
    ),
  ]
);

export const labContextCards = sqliteTable(
  "lab_context_cards",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerKey: text("owner_key").notNull().default("lab_owner"),
    expression: text("expression").notNull(),
    expressionKey: text("expression_key").notNull(),
    meaning: text("meaning").notNull().default(""),
    phonetic: text("phonetic").notNull().default(""),
    sentenceEn: text("sentence_en").notNull(),
    sentenceZh: text("sentence_zh").notNull().default(""),
    sourceKind: text("source_kind").notNull().default("listening"), // "listening" | "reading"
    paperId: text("paper_id").notNull(),
    paperTitle: text("paper_title").notNull().default(""),
    unitId: text("unit_id").notNull().default(""),
    sentenceId: text("sentence_id").notNull().default(""),
    startMs: integer("start_ms"),
    endMs: integer("end_ms"),
    deck: text("deck").notNull().default("CET-4 Lab"),
    note: text("note").notNull().default(""),
    stability: real("stability").notNull().default(0),
    difficulty: real("difficulty").notNull().default(5.0),
    elapsedDays: real("elapsed_days").notNull().default(0),
    scheduledDays: integer("scheduled_days").notNull().default(0),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    state: text("state").notNull().default("new"), // "new" | "learning" | "review" | "relearning"
    lastReviewAt: text("last_review_at"),
    nextReviewAt: text("next_review_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("lab_cards_owner_expr_sent_idx").on(
      table.ownerKey,
      table.expressionKey,
      table.paperId,
      table.sentenceId
    ),
    index("lab_cards_owner_due_idx").on(table.ownerKey, table.nextReviewAt),
  ]
);

export type UserRow = typeof users.$inferSelect;
export type AttemptRow = typeof attempts.$inferSelect;
export type WrongQuestionRow = typeof wrongQuestions.$inferSelect;
export type VocabEntryRow = typeof vocabEntries.$inferSelect;
export type DictCacheRow = typeof dictCache.$inferSelect;
export type SubjectiveGradeRow = typeof subjectiveGrades.$inferSelect;
export type UserPaperStateRow = typeof userPaperState.$inferSelect;
export type LabContextCardRow = typeof labContextCards.$inferSelect;
