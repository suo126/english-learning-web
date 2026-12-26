import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "studio.db");

const globalForDb = globalThis as unknown as {
  __cet4Client?: Client;
  __cet4Db?: LibSQLDatabase<typeof schema>;
  __cet4ReadyPromise?: Promise<void>;
};

export function getClient(): Client {
  if (!globalForDb.__cet4Client) {
    const customDbPath = process.env.CET4_DB_PATH?.trim();
    const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
    const tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim();

    if (customDbPath) {
      const resolvedPath = path.resolve(customDbPath);
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
      globalForDb.__cet4Client = createClient({
        url: pathToFileURL(resolvedPath).href,
      });
    } else if (tursoUrl) {
      globalForDb.__cet4Client = createClient({
        url: tursoUrl,
        ...(tursoAuthToken ? { authToken: tursoAuthToken } : {}),
      });
    } else {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const fileUrl = pathToFileURL(DB_PATH).href;
      globalForDb.__cet4Client = createClient({ url: fileUrl });
    }
  }
  return globalForDb.__cet4Client;
}

export function getDb(): LibSQLDatabase<typeof schema> {
  if (!globalForDb.__cet4Db) {
    globalForDb.__cet4Db = drizzle(getClient(), { schema });
  }
  return globalForDb.__cet4Db;
}

const INIT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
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
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users(email);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_guest_token_idx ON users(guest_token_hash);`,
  `INSERT OR IGNORE INTO users (id, kind, display_name, created_at, updated_at)
    VALUES ('legacy', 'account', '本地历史数据', datetime('now'), datetime('now'));`,
  `CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT 'legacy' REFERENCES users(id) ON DELETE CASCADE,
    paper_id TEXT NOT NULL,
    paper_hash TEXT NOT NULL DEFAULT '',
    scope TEXT NOT NULL,
    mode TEXT NOT NULL,
    answers_json TEXT NOT NULL,
    eliminated_json TEXT NOT NULL DEFAULT '{}',
    objective_correct INTEGER NOT NULL DEFAULT 0,
    objective_total INTEGER NOT NULL DEFAULT 0,
    estimated_score REAL,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    submitted_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS wrong_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL DEFAULT 'legacy' REFERENCES users(id) ON DELETE CASCADE,
    paper_id TEXT NOT NULL,
    paper_title TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    unit_title TEXT NOT NULL,
    part_type TEXT NOT NULL,
    question_id TEXT NOT NULL,
    question_number INTEGER NOT NULL,
    prompt_snapshot TEXT NOT NULL,
    user_answer TEXT NOT NULL,
    correct_answer TEXT NOT NULL,
    wrong_count INTEGER NOT NULL DEFAULT 1,
    correct_streak INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'unresolved',
    next_review_at TEXT,
    last_answered_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    error_tags TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS vocab_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL DEFAULT 'legacy' REFERENCES users(id) ON DELETE CASCADE,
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
  );`,
  `CREATE TABLE IF NOT EXISTS dict_cache (
    word TEXT PRIMARY KEY,
    phonetic TEXT NOT NULL DEFAULT '',
    audio_url TEXT NOT NULL DEFAULT '',
    zh_summary TEXT NOT NULL DEFAULT '',
    meanings_json TEXT NOT NULL,
    source TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS subjective_grades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL DEFAULT 'legacy' REFERENCES users(id) ON DELETE CASCADE,
    paper_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    text_hash TEXT NOT NULL,
    source TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    score15 REAL NOT NULL,
    score106 REAL NOT NULL,
    report_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS subjective_user_paper_kind_hash_idx ON subjective_grades(user_id, paper_id, kind, text_hash);`,
  `CREATE INDEX IF NOT EXISTS subjective_user_paper_kind_time_idx ON subjective_grades(user_id, paper_id, kind, updated_at);`,
  `CREATE TABLE IF NOT EXISTS user_paper_state (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL DEFAULT 'legacy' REFERENCES users(id) ON DELETE CASCADE,
    paper_id TEXT NOT NULL,
    highlights_json TEXT NOT NULL DEFAULT '{}',
    notes_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS user_paper_state_user_paper_idx ON user_paper_state(user_id, paper_id);`,
  `CREATE TABLE IF NOT EXISTS lab_context_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL DEFAULT 'lab_owner',
    expression TEXT NOT NULL,
    expression_key TEXT NOT NULL,
    meaning TEXT NOT NULL DEFAULT '',
    phonetic TEXT NOT NULL DEFAULT '',
    sentence_en TEXT NOT NULL,
    sentence_zh TEXT NOT NULL DEFAULT '',
    source_kind TEXT NOT NULL DEFAULT 'listening',
    paper_id TEXT NOT NULL,
    paper_title TEXT NOT NULL DEFAULT '',
    unit_id TEXT NOT NULL DEFAULT '',
    sentence_id TEXT NOT NULL DEFAULT '',
    start_ms INTEGER,
    end_ms INTEGER,
    deck TEXT NOT NULL DEFAULT 'CET-4 Lab',
    note TEXT NOT NULL DEFAULT '',
    stability REAL NOT NULL DEFAULT 0,
    difficulty REAL NOT NULL DEFAULT 5.0,
    elapsed_days REAL NOT NULL DEFAULT 0,
    scheduled_days INTEGER NOT NULL DEFAULT 0,
    reps INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'new',
    last_review_at TEXT,
    next_review_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS lab_cards_owner_expr_sent_idx ON lab_context_cards(owner_key, expression_key, paper_id, sentence_id);`,
  `CREATE INDEX IF NOT EXISTS lab_cards_owner_due_idx ON lab_context_cards(owner_key, next_review_at);`,
];

async function getTableColumns(
  client: Client,
  tableName: string
): Promise<Set<string>> {
  const info = await client.execute(`PRAGMA table_info(${tableName});`);
  return new Set(info.rows.map((r) => String(r.name ?? r[1] ?? "")));
}

async function getTableIndexes(
  client: Client,
  tableName: string
): Promise<Map<string, boolean>> {
  const info = await client.execute(`PRAGMA index_list(${tableName});`);
  const map = new Map<string, boolean>();
  for (const r of info.rows) {
    const name = String(r.name ?? r[1] ?? "");
    const unique = Number(r.unique ?? r[2] ?? 0) === 1;
    if (name) map.set(name, unique);
  }
  return map;
}

export async function ensureDbReady(): Promise<LibSQLDatabase<typeof schema>> {
  const client = getClient();
  if (!globalForDb.__cet4ReadyPromise) {
    globalForDb.__cet4ReadyPromise = (async () => {
      for (const sql of INIT_STATEMENTS) {
        await client.execute(sql);
      }

      // 1) Migrate attempts table if upgrading from legacy single-user DB
      const attemptCols = await getTableColumns(client, "attempts");
      if (!attemptCols.has("user_id")) {
        await client.execute(
          "ALTER TABLE attempts ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy';"
        );
      }
      if (!attemptCols.has("paper_hash")) {
        await client.execute(
          "ALTER TABLE attempts ADD COLUMN paper_hash TEXT NOT NULL DEFAULT '';"
        );
      }
      await client.execute(
        "CREATE INDEX IF NOT EXISTS attempts_user_time_idx ON attempts(user_id, submitted_at);"
      );
      await client.execute(
        "CREATE INDEX IF NOT EXISTS attempts_user_paper_idx ON attempts(user_id, paper_id);"
      );

      // 2) Migrate wrong_questions table and replace legacy global unique index
      const wrongCols = await getTableColumns(client, "wrong_questions");
      if (!wrongCols.has("user_id")) {
        await client.execute(
          "ALTER TABLE wrong_questions ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy';"
        );
      }
      if (!wrongCols.has("correct_streak")) {
        await client.execute(
          "ALTER TABLE wrong_questions ADD COLUMN correct_streak INTEGER NOT NULL DEFAULT 0;"
        );
      }
      if (!wrongCols.has("next_review_at")) {
        await client.execute(
          "ALTER TABLE wrong_questions ADD COLUMN next_review_at TEXT;"
        );
      }
      if (!wrongCols.has("last_answered_at")) {
        await client.execute(
          "ALTER TABLE wrong_questions ADD COLUMN last_answered_at TEXT;"
        );
      }
      if (!wrongCols.has("error_tags")) {
        await client.execute(
          "ALTER TABLE wrong_questions ADD COLUMN error_tags TEXT NOT NULL DEFAULT '[]';"
        );
      }
      await client.execute("DROP INDEX IF EXISTS wrong_paper_question_idx;");
      await client.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS wrong_user_paper_question_idx ON wrong_questions(user_id, paper_id, question_id);"
      );
      await client.execute(
        "CREATE INDEX IF NOT EXISTS wrong_user_due_idx ON wrong_questions(user_id, status, next_review_at);"
      );

      // 3) Migrate vocab_entries: if user_id is missing or old autoindex on (word) exists, rebuild table
      const vocabCols = await getTableColumns(client, "vocab_entries");
      const vocabIndexes = await getTableIndexes(client, "vocab_entries");
      const hasLegacyWordUnique = Array.from(vocabIndexes.entries()).some(
        ([idxName, isUnique]) =>
          isUnique && idxName.startsWith("sqlite_autoindex_vocab_entries") && !vocabCols.has("user_id")
      );

      if (!vocabCols.has("user_id") || hasLegacyWordUnique) {
        const hasReviewCount = vocabCols.has("review_count");
        const hasEaseFactor = vocabCols.has("ease_factor");
        const hasIntervalDays = vocabCols.has("interval_days");
        const hasNextReviewAt = vocabCols.has("next_review_at");
        const hasSentenceId = vocabCols.has("sentence_id");

        await client.execute("DROP TABLE IF EXISTS vocab_entries_new;");
        await client.execute(`CREATE TABLE vocab_entries_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL DEFAULT 'legacy' REFERENCES users(id) ON DELETE CASCADE,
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
        );`);

        await client.execute(`INSERT OR IGNORE INTO vocab_entries_new (
          id, user_id, word, phonetic, meaning, context_sentence, paper_id, unit_id,
          sentence_id, note, mastered, review_count, ease_factor, interval_days,
          next_review_at, created_at, updated_at
        )
        SELECT
          id,
          ${vocabCols.has("user_id") ? "user_id" : "'legacy'"},
          word,
          phonetic,
          meaning,
          context_sentence,
          paper_id,
          unit_id,
          ${hasSentenceId ? "sentence_id" : "NULL"},
          note,
          mastered,
          ${hasReviewCount ? "review_count" : "0"},
          ${hasEaseFactor ? "ease_factor" : "2.5"},
          ${hasIntervalDays ? "interval_days" : "0"},
          ${hasNextReviewAt ? "next_review_at" : "NULL"},
          created_at,
          updated_at
        FROM vocab_entries;`);

        await client.execute("DROP TABLE vocab_entries;");
        await client.execute(
          "ALTER TABLE vocab_entries_new RENAME TO vocab_entries;"
        );
      } else if (!vocabCols.has("sentence_id")) {
        await client.execute(
          "ALTER TABLE vocab_entries ADD COLUMN sentence_id TEXT;"
        );
      }

      await client.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS vocab_user_word_idx ON vocab_entries(user_id, word);"
      );
      await client.execute(
        "CREATE INDEX IF NOT EXISTS vocab_user_due_idx ON vocab_entries(user_id, mastered, next_review_at);"
      );

      // 4) Remove obsolete runtime AI cache table
      await client.execute("DROP TABLE IF EXISTS ai_cache;");
    })().catch((err) => {
      globalForDb.__cet4ReadyPromise = undefined;
      throw err;
    });
  }
  await globalForDb.__cet4ReadyPromise;
  return getDb();
}
