import type { InStatement } from "@libsql/client";
import { eq } from "drizzle-orm";
import { ensureDbReady, getClient } from "@/lib/db";
import { users } from "@/lib/db/schema";

/**
 * Atomically merges all practice data (wrong_questions, vocab_entries, attempts)
 * from a guest user into an email account inside a single write transaction.
 *
 * Safe to invoke repeatedly: if `guestId === accountId`, the guest is already an
 * account, or `users.merged_into` is already set, the merge performs no changes.
 */
export async function mergeGuestIntoAccount(
  guestId: string,
  accountId: string
): Promise<void> {
  if (!guestId || !accountId || guestId === accountId) {
    return;
  }

  const db = await ensureDbReady();
  const [guestRows, accountRows] = await Promise.all([
    db
      .select({ id: users.id, kind: users.kind, mergedInto: users.mergedInto })
      .from(users)
      .where(eq(users.id, guestId))
      .limit(1),
    db
      .select({ id: users.id, kind: users.kind })
      .from(users)
      .where(eq(users.id, accountId))
      .limit(1),
  ]);

  const guest = guestRows[0];
  const account = accountRows[0];
  if (!guest || guest.kind === "account" || !account || account.kind !== "account") {
    return;
  }

  const now = new Date().toISOString();
  const tomorrowIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  // Note: `UPDATE users SET merged_into ...` must execute AFTER the guarded
  // SELECT/DELETE/UPDATE statements in the batch; otherwise SQLite sees the
  // uncommitted `merged_into` within the same transaction and skips copying rows.
  const stmts: InStatement[] = [
    {
      sql: `INSERT INTO wrong_questions (
        user_id, paper_id, paper_title, unit_id, unit_title, part_type,
        question_id, question_number, prompt_snapshot, user_answer, correct_answer,
        wrong_count, correct_streak, status, next_review_at, last_answered_at,
        note, error_tags, updated_at
      )
      SELECT
        ?, paper_id, paper_title, unit_id, unit_title, part_type,
        question_id, question_number, prompt_snapshot, user_answer, correct_answer,
        wrong_count, correct_streak, status, next_review_at, last_answered_at,
        note, error_tags, ?
      FROM wrong_questions
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL
        AND true
      ON CONFLICT(user_id, paper_id, question_id) DO UPDATE SET
        wrong_count = wrong_questions.wrong_count + excluded.wrong_count,
        status = CASE
          WHEN wrong_questions.status = 'unresolved' OR excluded.status = 'unresolved'
            THEN 'unresolved'
          ELSE 'resolved'
        END,
        correct_streak = CASE
          WHEN wrong_questions.status = 'unresolved' OR excluded.status = 'unresolved'
            THEN 0
          ELSE MIN(wrong_questions.correct_streak, excluded.correct_streak)
        END,
        next_review_at = CASE
          WHEN wrong_questions.status = 'unresolved' OR excluded.status = 'unresolved'
            THEN CASE
              WHEN wrong_questions.next_review_at IS NULL THEN excluded.next_review_at
              WHEN excluded.next_review_at IS NULL THEN wrong_questions.next_review_at
              WHEN wrong_questions.next_review_at <= excluded.next_review_at
                THEN wrong_questions.next_review_at
              ELSE excluded.next_review_at
            END
          ELSE NULL
        END,
        last_answered_at = CASE
          WHEN wrong_questions.last_answered_at IS NULL THEN excluded.last_answered_at
          WHEN excluded.last_answered_at IS NULL THEN wrong_questions.last_answered_at
          WHEN wrong_questions.last_answered_at >= excluded.last_answered_at
            THEN wrong_questions.last_answered_at
          ELSE excluded.last_answered_at
        END,
        user_answer = CASE
          WHEN excluded.last_answered_at IS NOT NULL
            AND (
              wrong_questions.last_answered_at IS NULL
              OR excluded.last_answered_at >= wrong_questions.last_answered_at
            )
            THEN excluded.user_answer
          ELSE wrong_questions.user_answer
        END,
        note = CASE
          WHEN TRIM(wrong_questions.note) = '' THEN excluded.note
          WHEN TRIM(excluded.note) = '' THEN wrong_questions.note
          WHEN wrong_questions.note = excluded.note THEN wrong_questions.note
          ELSE wrong_questions.note || char(10) || excluded.note
        END,
        error_tags = CASE
          WHEN wrong_questions.error_tags = '[]' OR TRIM(wrong_questions.error_tags) = ''
            THEN excluded.error_tags
          ELSE wrong_questions.error_tags
        END,
        updated_at = excluded.updated_at`,
      args: [accountId, now, guestId, guestId],
    },
    {
      sql: `DELETE FROM wrong_questions
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL`,
      args: [guestId, guestId],
    },
    {
      sql: `INSERT INTO vocab_entries (
        user_id, word, phonetic, meaning, context_sentence,
        paper_id, unit_id, sentence_id, note, mastered,
        review_count, ease_factor, interval_days, next_review_at,
        created_at, updated_at
      )
      SELECT
        ?, word, phonetic, meaning, context_sentence,
        paper_id, unit_id, sentence_id, note, mastered,
        review_count, ease_factor, interval_days, next_review_at,
        created_at, ?
      FROM vocab_entries
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL
        AND true
      ON CONFLICT(user_id, word) DO UPDATE SET
        review_count = vocab_entries.review_count + excluded.review_count,
        ease_factor = MAX(vocab_entries.ease_factor, excluded.ease_factor),
        note = CASE
          WHEN TRIM(vocab_entries.note) = '' THEN excluded.note
          WHEN TRIM(excluded.note) = '' THEN vocab_entries.note
          WHEN vocab_entries.note = excluded.note THEN vocab_entries.note
          ELSE vocab_entries.note || char(10) || excluded.note
        END,
        mastered = CASE
          WHEN vocab_entries.mastered = 0 OR excluded.mastered = 0 THEN 0
          ELSE 1
        END,
        interval_days = CASE
          WHEN vocab_entries.mastered = 0 OR excluded.mastered = 0 THEN 1
          ELSE MAX(vocab_entries.interval_days, excluded.interval_days)
        END,
        next_review_at = CASE
          WHEN vocab_entries.mastered = 0 OR excluded.mastered = 0 THEN ?
          ELSE NULL
        END,
        phonetic = CASE
          WHEN TRIM(vocab_entries.phonetic) != '' THEN vocab_entries.phonetic
          ELSE excluded.phonetic
        END,
        meaning = CASE
          WHEN TRIM(vocab_entries.meaning) != '' THEN vocab_entries.meaning
          ELSE excluded.meaning
        END,
        context_sentence = CASE
          WHEN TRIM(vocab_entries.context_sentence) != '' THEN vocab_entries.context_sentence
          ELSE excluded.context_sentence
        END,
        paper_id = COALESCE(NULLIF(TRIM(vocab_entries.paper_id), ''), excluded.paper_id),
        unit_id = COALESCE(NULLIF(TRIM(vocab_entries.unit_id), ''), excluded.unit_id),
        sentence_id = COALESCE(NULLIF(TRIM(vocab_entries.sentence_id), ''), excluded.sentence_id),
        created_at = CASE
          WHEN vocab_entries.created_at <= excluded.created_at THEN vocab_entries.created_at
          ELSE excluded.created_at
        END,
        updated_at = excluded.updated_at`,
      args: [accountId, now, guestId, guestId, tomorrowIso],
    },
    {
      sql: `DELETE FROM vocab_entries
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL`,
      args: [guestId, guestId],
    },
    {
      sql: `UPDATE attempts
      SET user_id = ?
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL`,
      args: [accountId, guestId, guestId],
    },
    {
      sql: `INSERT INTO subjective_grades (
        user_id, paper_id, kind, text_hash, source, model,
        score15, score106, report_json, created_at, updated_at
      )
      SELECT
        ?, paper_id, kind, text_hash, source, model,
        score15, score106, report_json, created_at, ?
      FROM subjective_grades
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL
        AND true
      ON CONFLICT(user_id, paper_id, kind, text_hash) DO UPDATE SET
        source = CASE
          WHEN subjective_grades.source = 'ai' THEN subjective_grades.source
          ELSE excluded.source
        END,
        model = CASE
          WHEN subjective_grades.source = 'ai' THEN subjective_grades.model
          ELSE excluded.model
        END,
        score15 = CASE
          WHEN subjective_grades.source = 'ai' THEN subjective_grades.score15
          ELSE excluded.score15
        END,
        score106 = CASE
          WHEN subjective_grades.source = 'ai' THEN subjective_grades.score106
          ELSE excluded.score106
        END,
        report_json = CASE
          WHEN subjective_grades.source = 'ai' THEN subjective_grades.report_json
          ELSE excluded.report_json
        END,
        updated_at = excluded.updated_at`,
      args: [accountId, now, guestId, guestId],
    },
    {
      sql: `DELETE FROM subjective_grades
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL`,
      args: [guestId, guestId],
    },
    {
      sql: `INSERT INTO user_paper_state (
        user_id, paper_id, highlights_json, notes_json, updated_at
      )
      SELECT
        ?, paper_id, highlights_json, notes_json, ?
      FROM user_paper_state
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL
        AND true
      ON CONFLICT(user_id, paper_id) DO UPDATE SET
        highlights_json = CASE
          WHEN user_paper_state.highlights_json = '{}' OR TRIM(user_paper_state.highlights_json) = ''
            THEN excluded.highlights_json
          ELSE user_paper_state.highlights_json
        END,
        notes_json = CASE
          WHEN user_paper_state.notes_json = '{}' OR TRIM(user_paper_state.notes_json) = ''
            THEN excluded.notes_json
          ELSE user_paper_state.notes_json
        END,
        updated_at = excluded.updated_at`,
      args: [accountId, now, guestId, guestId],
    },
    {
      sql: `DELETE FROM user_paper_state
      WHERE user_id = ?
        AND (SELECT merged_into FROM users WHERE id = ?) IS NULL`,
      args: [guestId, guestId],
    },
    {
      sql: `UPDATE users
      SET target_exam_date = COALESCE(
        target_exam_date,
        (SELECT target_exam_date FROM users WHERE id = ? AND merged_into IS NULL)
      ),
      updated_at = ?
      WHERE id = ?`,
      args: [guestId, now, accountId],
    },
    {
      sql: `UPDATE users
      SET merged_into = ?, updated_at = ?
      WHERE id = ? AND merged_into IS NULL`,
      args: [accountId, now, guestId],
    },
  ];

  await getClient().batch(stmts, "write");
}
