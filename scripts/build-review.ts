import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import { PaperSchema } from "../src/lib/schema/paper";
import type { Paper } from "../src/lib/schema/paper";
import { PaperReviewFileSchema } from "../src/lib/papers/reviews";

/**
 * Assembles content/reviews/<paperId>.json from raw Gemini output files
 * (work/review-raw/<paperId>.<part>.json) and runs QA checks.
 *
 * Usage: tsx scripts/build-review.ts <paperId> [--write]
 */

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");
const RAW_ROOT = path.resolve(process.cwd(), "work", "review-raw");
const OUT_ROOT = path.resolve(process.cwd(), "content", "reviews");
const PARTS = ["listening", "reading"] as const;

/** Today's date where the content is reviewed (Asia/Singapore), YYYY-MM-DD. */
const REVIEW_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore" }).format(new Date());

function loadPaper(paperId: string): Paper {
  const raw = JSON.parse(fs.readFileSync(path.join(PAPERS_ROOT, paperId, "paper.json"), "utf8"));
  const parsed = PaperSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`invalid paper ${paperId}`);
  return parsed.data;
}

function validOptionKeys(paper: Paper, qid: string): Set<string> | null {
  for (const unit of paper.parts.listening?.units ?? []) {
    const q = unit.questions.find((x) => x.id === qid);
    if (q) return new Set((q.options ?? []).map((o) => o.key.toUpperCase()));
  }
  for (const unit of paper.parts.reading?.units ?? []) {
    const q = unit.questions.find((x) => x.id === qid);
    if (!q) continue;
    if (q.options && q.options.length > 0) {
      return new Set(q.options.map((o) => o.key.toUpperCase()));
    }
    const fallback =
      unit.type === "banked_cloze"
        ? unit.wordBank.map((w) => w.key.toUpperCase())
        : unit.type === "long_reading"
          ? unit.paragraphs.map((p) => (p.label ?? "").toUpperCase()).filter(Boolean)
          : [];
    return new Set(fallback);
  }
  return null;
}

function answerOf(paper: Paper, qid: string): string | null {
  for (const unit of paper.parts.listening?.units ?? []) {
    const q = unit.questions.find((x) => x.id === qid);
    if (q) return q.answer.toUpperCase();
  }
  for (const unit of paper.parts.reading?.units ?? []) {
    const q = unit.questions.find((x) => x.id === qid);
    if (q) return q.answer.toUpperCase();
  }
  return null;
}

function main() {
  const paperId = process.argv[2];
  const write = process.argv.includes("--write");
  if (!paperId) {
    console.error("usage: tsx scripts/build-review.ts <paperId> [--write]");
    process.exit(2);
  }
  const paper = loadPaper(paperId);
  const hash = computePaperContentHash(paper);

  const questions: Record<string, unknown> = {};
  const problems: string[] = [];
  const stats: string[] = [];

  for (const part of PARTS) {
    const files = fs
      .readdirSync(RAW_ROOT)
      .filter((f) => f.startsWith(`${paperId}.${part}`) && f.endsWith(".json"))
      .sort();
    if (files.length === 0) {
      stats.push(`${part}: (no file)`);
      continue;
    }
    let count = 0;
    for (const name of files) {
      let parsed: { questions?: Record<string, unknown> };
      try {
        parsed = JSON.parse(fs.readFileSync(path.join(RAW_ROOT, name), "utf8").replace(/^\uFEFF/, ""));
      } catch (err) {
        problems.push(`${name}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
        continue;
      }
      const qs = parsed.questions;
      if (!qs || typeof qs !== "object") {
        problems.push(`${name}: no questions object`);
        continue;
      }
      for (const [qid, val] of Object.entries(qs)) {
        if (questions[qid]) problems.push(`${name}: duplicate qid ${qid}`);
        questions[qid] = val;
        count += 1;
      }
    }
    stats.push(`${part}: ${count} questions from ${files.length} file(s)`);
  }

  // Expected qids from the paper
  const expected: string[] = [];
  for (const unit of paper.parts.listening?.units ?? []) for (const q of unit.questions) expected.push(q.id);
  for (const unit of paper.parts.reading?.units ?? []) for (const q of unit.questions) expected.push(q.id);

  const missing = expected.filter((q) => !questions[q]);
  const extra = Object.keys(questions).filter((q) => !expected.includes(q));
  if (missing.length) problems.push(`missing qids: ${missing.join(", ")}`);
  if (extra.length) problems.push(`unknown qids: ${extra.join(", ")}`);

  for (const [qid, val] of Object.entries(questions)) {
    const q = val as Record<string, unknown>;
    const ans = answerOf(paper, qid);
    const keys = validOptionKeys(paper, qid);
    if (typeof q.summary !== "string" || !q.summary.trim()) problems.push(`${qid}: empty summary`);
    if (!Array.isArray(q.steps) || q.steps.length < 2) problems.push(`${qid}: steps < 2`);
    if (q.source !== "upstream") problems.push(`${qid}: source != upstream`);
    if (q.reviewedAt !== REVIEW_DATE) problems.push(`${qid}: bad reviewedAt ${String(q.reviewedAt)} (expected ${REVIEW_DATE})`);

    const notes = q.optionNotes as Record<string, string> | undefined;
    if (notes) {
      for (const k of Object.keys(notes)) {
        if (keys && !keys.has(k.trim().toUpperCase())) problems.push(`${qid}: invalid optionNote key ${k}`);
      }
      // four-option questions must cover all four
      if (keys && keys.size === 4) {
        const have = new Set(Object.keys(notes).map((k) => k.toUpperCase()));
        for (const k of keys) if (!have.has(k)) problems.push(`${qid}: optionNotes missing ${k}`);
        if (have.size > 4) problems.push(`${qid}: too many optionNotes keys`);
      }
    } else if (keys && keys.size === 4) {
      problems.push(`${qid}: missing optionNotes (A-D expected)`);
    }

    // summary answer-letter consistency
    if (ans) {
      const m = q.summary && typeof q.summary === "string" ? q.summary.match(/选项\s*([A-P])/g) : null;
      if (m) {
        const letters = m.map((s) => s.replace(/选项\s*/, ""));
        if (!letters.includes(ans)) problems.push(`${qid}: summary says ${letters.join("/")} but answer is ${ans}`);
      } else {
        problems.push(`${qid}: summary has no 选项 X reference (answer ${ans})`);
      }
    }
  }

  const reviewFile = {
    paperId,
    contentHash: hash,
    updatedAt: REVIEW_DATE,
    questions,
  };
  const parsedReview = PaperReviewFileSchema.safeParse(reviewFile);
  if (!parsedReview.success) {
    for (const i of parsedReview.error.issues) problems.push(`schema ${i.path.join(".")}: ${i.message}`);
  }

  console.log(`[${paperId}] hash=${hash} qids=${Object.keys(questions).length}/${expected.length}`);
  for (const s of stats) console.log(`  ${s}`);
  if (problems.length) {
    console.log(`  PROBLEMS (${problems.length}):`);
    for (const p of problems) console.log(`   - ${p}`);
  } else {
    console.log("  OK: schema, qids, option keys, answers all consistent");
  }

  if (write && problems.length === 0) {
    fs.mkdirSync(OUT_ROOT, { recursive: true });
    fs.writeFileSync(path.join(OUT_ROOT, `${paperId}.json`), JSON.stringify(reviewFile, null, 2) + "\n", "utf8");
    console.log(`  written content/reviews/${paperId}.json`);
  } else if (write) {
    console.log("  NOT written (problems above)");
  }
  process.exit(problems.length ? 1 : 0);
}

main();
