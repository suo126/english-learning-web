-- M0 Migration: Multi-user isolation & legacy data preservation
-- Safe to run on both fresh databases and existing single-user studio.db files.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'guest',
  email TEXT,
  password_hash TEXT,
  guest_token_hash TEXT,
  display_name TEXT,
  target_exam_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  merged_into TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users(email);
CREATE UNIQUE INDEX IF NOT EXISTS users_guest_token_idx ON users(guest_token_hash);

INSERT OR IGNORE INTO users (id, kind, display_name, created_at, updated_at)
VALUES ('legacy', 'account', '本地历史数据', datetime('now'), datetime('now'));

-- 1) attempts: scope records by user_id
ALTER TABLE attempts ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE attempts ADD COLUMN paper_hash TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS attempts_user_time_idx ON attempts(user_id, submitted_at);
CREATE INDEX IF NOT EXISTS attempts_user_paper_idx ON attempts(user_id, paper_id);

-- 2) wrong_questions: replace global unique index with (user_id, paper_id, question_id)
DROP INDEX IF EXISTS wrong_paper_question_idx;
ALTER TABLE wrong_questions ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE wrong_questions ADD COLUMN correct_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wrong_questions ADD COLUMN next_review_at TEXT;
ALTER TABLE wrong_questions ADD COLUMN last_answered_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS wrong_user_paper_question_idx
  ON wrong_questions(user_id, paper_id, question_id);
CREATE INDEX IF NOT EXISTS wrong_user_due_idx
  ON wrong_questions(user_id, status, next_review_at);

-- 3) vocab_entries: rebuild table to drop column-level UNIQUE(word) in favor of UNIQUE(user_id, word)
CREATE TABLE IF NOT EXISTS vocab_entries_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL DEFAULT 'legacy',
  word TEXT NOT NULL,
  phonetic TEXT NOT NULL DEFAULT '',
  meaning TEXT NOT NULL,
  context_sentence TEXT NOT NULL DEFAULT '',
  paper_id TEXT,
  unit_id TEXT,
  sentence_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  mastered INTEGER NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  ease_factor REAL NOT NULL DEFAULT 2.5,
  interval_days INTEGER NOT NULL DEFAULT 0,
  next_review_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, word)
);

INSERT OR IGNORE INTO vocab_entries_new (
  id, user_id, word, phonetic, meaning, context_sentence, paper_id, unit_id,
  note, mastered, review_count, ease_factor, interval_days, next_review_at,
  created_at, updated_at
)
SELECT
  id, 'legacy', word, phonetic, meaning, context_sentence, paper_id, unit_id,
  note, mastered, review_count, ease_factor, interval_days, next_review_at,
  created_at, updated_at
FROM vocab_entries;

DROP TABLE vocab_entries;
ALTER TABLE vocab_entries_new RENAME TO vocab_entries;
CREATE UNIQUE INDEX IF NOT EXISTS vocab_user_word_idx ON vocab_entries(user_id, word);
CREATE INDEX IF NOT EXISTS vocab_user_due_idx ON vocab_entries(user_id, mastered, next_review_at);

-- 4) Drop runtime AI cache table
DROP TABLE IF EXISTS ai_cache;
