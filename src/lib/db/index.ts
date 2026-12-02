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

function getClient(): Client {
  if (!globalForDb.__cet4Client) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const fileUrl = pathToFileURL(DB_PATH).href;
    globalForDb.__cet4Client = createClient({ url: fileUrl });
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
  `CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY,
    paper_id TEXT NOT NULL,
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
    status TEXT NOT NULL DEFAULT 'unresolved',
    note TEXT NOT NULL DEFAULT '',
    error_tags TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS wrong_paper_question_idx
    ON wrong_questions(paper_id, question_id);`,
  `CREATE TABLE IF NOT EXISTS vocab_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word TEXT NOT NULL UNIQUE,
    phonetic TEXT NOT NULL DEFAULT '',
    meaning TEXT NOT NULL,
    context_sentence TEXT NOT NULL DEFAULT '',
    paper_id TEXT,
    unit_id TEXT,
    note TEXT NOT NULL DEFAULT '',
    mastered INTEGER NOT NULL DEFAULT 0,
    review_count INTEGER NOT NULL DEFAULT 0,
    ease_factor REAL NOT NULL DEFAULT 2.5,
    interval_days INTEGER NOT NULL DEFAULT 0,
    next_review_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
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
  `CREATE TABLE IF NOT EXISTS ai_cache (
    cache_key TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    model TEXT NOT NULL,
    content_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`,
];

const VOCAB_SM2_MIGRATIONS: Array<{ col: string; sql: string }> = [
  {
    col: "review_count",
    sql: "ALTER TABLE vocab_entries ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0;",
  },
  {
    col: "ease_factor",
    sql: "ALTER TABLE vocab_entries ADD COLUMN ease_factor REAL NOT NULL DEFAULT 2.5;",
  },
  {
    col: "interval_days",
    sql: "ALTER TABLE vocab_entries ADD COLUMN interval_days INTEGER NOT NULL DEFAULT 0;",
  },
  {
    col: "next_review_at",
    sql: "ALTER TABLE vocab_entries ADD COLUMN next_review_at TEXT;",
  },
];

const WRONG_ERROR_TAGS_MIGRATIONS: Array<{ col: string; sql: string }> = [
  {
    col: "error_tags",
    sql: "ALTER TABLE wrong_questions ADD COLUMN error_tags TEXT NOT NULL DEFAULT '[]';",
  },
];

export async function ensureDbReady(): Promise<LibSQLDatabase<typeof schema>> {
  const client = getClient();
  if (!globalForDb.__cet4ReadyPromise) {
    globalForDb.__cet4ReadyPromise = (async () => {
      for (const sql of INIT_STATEMENTS) {
        await client.execute(sql);
      }
      // Idempotent column migration for existing studio.db files
      const info = await client.execute("PRAGMA table_info(vocab_entries);");
      const existingCols = new Set(
        info.rows.map((r) => String(r.name ?? r[1] ?? ""))
      );
      for (const mig of VOCAB_SM2_MIGRATIONS) {
        if (!existingCols.has(mig.col)) {
          await client.execute(mig.sql);
        }
      }

      // Idempotent migration for error tags on existing wrong_questions tables
      const wrongInfo = await client.execute(
        "PRAGMA table_info(wrong_questions);"
      );
      const existingWrongCols = new Set(
        wrongInfo.rows.map((r) => String(r.name ?? r[1] ?? ""))
      );
      for (const mig of WRONG_ERROR_TAGS_MIGRATIONS) {
        if (!existingWrongCols.has(mig.col)) {
          await client.execute(mig.sql);
        }
      }
    })().catch((err) => {
      globalForDb.__cet4ReadyPromise = undefined;
      throw err;
    });
  }
  await globalForDb.__cet4ReadyPromise;
  return getDb();
}
