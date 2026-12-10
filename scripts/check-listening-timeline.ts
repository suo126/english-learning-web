import fs from "node:fs";
import path from "node:path";
import { PaperSchema, type Paper } from "../src/lib/schema/paper";
import { readAudioManifest } from "../src/lib/papers/audio";

/**
 * Structural guard for listening-transcript timestamps.
 *
 * Checks every paper that has a listening part:
 *  - startMs/endMs are both present (or both absent) with startMs < endMs;
 *  - sentence timestamps are monotonically non-decreasing and never overlap;
 *  - each sentence sits inside its unit's [audioStartMs, audioEndMs] window;
 *  - when the paper has a playable audio entry, no timestamp exceeds the
 *    audio duration and every sentence is timestamped.
 *
 * Run with `pnpm validate:timeline`. Exits 1 on any violation.
 */

const PAPERS_DIR = path.resolve(process.cwd(), "content", "papers");
const MAX_OVERLAP_MS = 1;

interface Violation {
  paperId: string;
  path: string;
  message: string;
}

function checkPaper(paper: Paper, durationMs: number | null): Violation[] {
  const out: Violation[] = [];
  const listening = paper.parts.listening;
  if (!listening) return out;

  for (const unit of listening.units) {
    const unitStart = unit.audioStartMs;
    const unitEnd = unit.audioEndMs;
    if (unitStart !== undefined && unitEnd !== undefined && unitEnd <= unitStart) {
      out.push({
        paperId: paper.id,
        path: `listening.units.${unit.id}`,
        message: `unit audio window is empty (${unitStart}–${unitEnd})`,
      });
    }

    let prevEnd = -1;
    let prevStart = -1;
    for (const para of unit.transcript) {
      for (const s of para.sentences) {
        const p = `listening.units.${unit.id}.${s.id}`;
        const hasStart = s.startMs !== undefined;
        const hasEnd = s.endMs !== undefined;
        if (hasStart !== hasEnd) {
          out.push({ paperId: paper.id, path: p, message: "only one of startMs/endMs is set" });
          continue;
        }
        if (!hasStart || !hasEnd) {
          if (durationMs !== null) {
            out.push({ paperId: paper.id, path: p, message: "missing timestamps for an audio paper" });
          }
          continue;
        }
        if (s.startMs! < 0 || s.endMs! <= s.startMs!) {
          out.push({
            paperId: paper.id,
            path: p,
            message: `invalid span ${s.startMs}–${s.endMs}`,
          });
        }
        if (s.startMs! < prevStart) {
          out.push({
            paperId: paper.id,
            path: p,
            message: `startMs ${s.startMs} goes backwards (prev ${prevStart})`,
          });
        }
        if (s.startMs! < prevEnd - MAX_OVERLAP_MS) {
          out.push({
            paperId: paper.id,
            path: p,
            message: `overlaps previous sentence by ${prevEnd - s.startMs!}ms`,
          });
        }
        if (unitStart !== undefined && s.startMs! < unitStart) {
          out.push({
            paperId: paper.id,
            path: p,
            message: `startMs ${s.startMs} is before unit audioStartMs ${unitStart}`,
          });
        }
        if (unitEnd !== undefined && s.endMs! > unitEnd) {
          out.push({
            paperId: paper.id,
            path: p,
            message: `endMs ${s.endMs} is after unit audioEndMs ${unitEnd}`,
          });
        }
        if (durationMs !== null && s.endMs! > durationMs + 50) {
          out.push({
            paperId: paper.id,
            path: p,
            message: `endMs ${s.endMs} exceeds audio duration ${Math.round(durationMs)}`,
          });
        }
        prevStart = s.startMs!;
        prevEnd = s.endMs!;
      }
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(PAPERS_DIR)) {
    console.error(`[timeline] Missing papers directory: ${PAPERS_DIR}`);
    process.exit(1);
  }
  const manifest = readAudioManifest();
  const violations: Violation[] = [];
  let papers = 0;
  let sentences = 0;

  for (const id of fs.readdirSync(PAPERS_DIR).sort()) {
    const jsonPath = path.join(PAPERS_DIR, id, "paper.json");
    if (!fs.existsSync(jsonPath)) continue;
    const raw = JSON.parse(fs.readFileSync(jsonPath, "utf8").replace(/^\uFEFF/, ""));
    const parsed = PaperSchema.safeParse(raw);
    if (!parsed.success) {
      violations.push({ paperId: id, path: "paper.json", message: "schema validation failed" });
      continue;
    }
    const paper = parsed.data;
    if (!paper.parts.listening) continue;
    const entry = manifest.papers[paper.id];
    const durationMs = entry ? entry.durationSec * 1000 : null;
    papers += 1;
    for (const unit of paper.parts.listening.units) {
      for (const para of unit.transcript) sentences += para.sentences.length;
    }
    violations.push(...checkPaper(paper, durationMs));
  }

  if (violations.length > 0) {
    console.error(`[timeline] ${violations.length} violation(s):`);
    for (const v of violations.slice(0, 50)) {
      console.error(`  - ${v.paperId} ${v.path}: ${v.message}`);
    }
    process.exit(1);
  }
  console.log(`[timeline] OK — ${papers} listening papers, ${sentences} sentences, no overlaps or out-of-window timestamps.`);
}

main();
