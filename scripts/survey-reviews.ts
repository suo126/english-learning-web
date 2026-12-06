import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import { PaperSchema } from "../src/lib/schema/paper";
import type { Paper } from "../src/lib/schema/paper";

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");
const REVIEWS_ROOT = path.resolve(process.cwd(), "content", "reviews");

interface Row {
  paperId: string;
  title: string;
  hash: string;
  listeningQs: number;
  readingQs: number;
  total: number;
  review: string;
  reviewQs: number;
}

const rows: Row[] = [];

for (const entry of fs.readdirSync(PAPERS_ROOT, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = path.join(PAPERS_ROOT, entry.name);
  // Schema only: audio assets are gitignored, so validatePaperDirectory would flag most
  // listening papers as invalid and hide their real review status.
  const raw = JSON.parse(fs.readFileSync(path.join(dir, "paper.json"), "utf8"));
  const parsed = PaperSchema.safeParse(raw);
  if (!parsed.success) {
    rows.push({
      paperId: entry.name,
      title: "(INVALID PAPER)",
      hash: "",
      listeningQs: 0,
      readingQs: 0,
      total: 0,
      review: "paper-invalid",
      reviewQs: 0,
    });
    continue;
  }
  const paper: Paper = parsed.data;
  const lq = (paper.parts.listening?.units ?? []).reduce((a, u) => a + u.questions.length, 0);
  const rq = (paper.parts.reading?.units ?? []).reduce((a, u) => a + u.questions.length, 0);
  const hash = computePaperContentHash(paper);
  const file = path.join(REVIEWS_ROOT, `${paper.id}.json`);
  let review = "missing";
  let reviewQs = 0;
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      reviewQs = parsed.questions ? Object.keys(parsed.questions).length : 0;
      review = parsed.contentHash === hash ? "ok" : `stale(${parsed.contentHash})`;
    } catch {
      review = "bad-json";
    }
  }
  rows.push({ paperId: paper.id, title: paper.title, hash, listeningQs: lq, readingQs: rq, total: lq + rq, review, reviewQs });
}

rows.sort((a, b) => a.paperId.localeCompare(b.paperId));
console.log("paperId\tLQ\tRQ\ttotal\treview\treviewQs\thash\ttitle");
for (const r of rows) {
  console.log(`${r.paperId}\t${r.listeningQs}\t${r.readingQs}\t${r.total}\t${r.review}\t${r.reviewQs}\t${r.hash}\t${r.title}`);
}
const need = rows.filter((r) => r.review !== "ok");
console.log(`\nTOTAL papers=${rows.length} need-review=${need.length} total-objective-Qs=${rows.reduce((a, r) => a + r.total, 0)} need-Qs=${need.reduce((a, r) => a + r.total, 0)}`);
