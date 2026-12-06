import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import { PaperSchema } from "../src/lib/schema/paper";
import type { Paper } from "../src/lib/schema/paper";

/**
 * Builds the prompt payload fed to the fixed Gemini web session for one part of a paper.
 * Usage: tsx scripts/extract-review-input.ts <paperId> <listening|reading> [outDir]
 */

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");

/** Today's date where the content is reviewed (Asia/Singapore), YYYY-MM-DD. */
const REVIEW_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore" }).format(new Date());

function loadPaper(paperId: string): Paper {
  const raw = JSON.parse(fs.readFileSync(path.join(PAPERS_ROOT, paperId, "paper.json"), "utf8"));
  const parsed = PaperSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`invalid paper ${paperId}`);
  return parsed.data;
}

function listeningBlock(paper: Paper): string {
  const part = paper.parts.listening!;
  const out: string[] = [];
  out.push(`# LISTENING PART — paper ${paper.id} (${paper.title})`);
  out.push(`part title: ${part.title}`);
  for (const unit of part.units) {
    out.push("");
    out.push(`## UNIT ${unit.id} · ${unit.sectionLabel} · ${unit.title}`);
    if (unit.directions) out.push(`Directions: ${unit.directions}`);
    out.push("TRANSCRIPT:");
    for (const para of unit.transcript) {
      for (const s of para.sentences) {
        out.push(`[${s.id}] ${s.en}`);
      }
    }
    out.push("QUESTIONS:");
    for (const q of unit.questions) {
      out.push(`- qid=${q.id} (No.${q.number}) prompt: ${q.prompt ?? ""}`);
      for (const o of q.options ?? []) out.push(`    ${o.key}. ${o.text}`);
      out.push(`    correctAnswer: ${q.answer}`);
      out.push(`    evidenceSentenceIds: ${(q.evidenceSentenceIds ?? []).join(", ")}`);
    }
  }
  return out.join("\n");
}

function readingBlock(paper: Paper): string {
  const part = paper.parts.reading!;
  const out: string[] = [];
  out.push(`# READING PART — paper ${paper.id} (${paper.title})`);
  for (const unit of part.units) {
    out.push("");
    out.push(`## UNIT ${unit.id} · ${unit.sectionLabel} · ${unit.title} · type=${unit.type}`);
    if (unit.directions) out.push(`Directions: ${unit.directions}`);
    if (unit.type === "banked_cloze") {
      out.push("WORD BANK:");
      out.push(unit.wordBank.map((w) => `${w.key}. ${w.text}`).join("  |  "));
      out.push("TEXT ({{n}} marks each blank):");
    } else {
      out.push("TEXT:");
    }
    for (const para of unit.paragraphs) {
      const label = para.label ? `[${para.label}] ` : "";
      out.push(`${para.id} ${label}`);
      for (const s of para.sentences) out.push(`[${s.id}] ${s.en}`);
    }
    out.push("QUESTIONS:");
    for (const q of unit.questions) {
      out.push(`- qid=${q.id} (No.${q.number}) prompt: ${q.prompt ?? "(blank fill / matching statement)"}`);
      for (const o of q.options ?? []) out.push(`    ${o.key}. ${o.text}`);
      out.push(`    correctAnswer: ${q.answer}`);
      out.push(`    evidenceSentenceIds: ${(q.evidenceSentenceIds ?? []).join(", ")}`);
    }
  }
  return out.join("\n");
}

function instruction(paper: Paper, partName: "listening" | "reading"): string {
  const ids: string[] = [];
  const part = partName === "listening" ? paper.parts.listening : paper.parts.reading;
  for (const unit of part?.units ?? []) for (const q of unit.questions) ids.push(q.id);
  return [
    "你是资深大学英语四级（CET-4）教研老师。请为我给出下面这段真题的逐题精析（静态解析），只输出 JSON，不要任何解释文字、不要 markdown 代码块围栏。",
    "",
    "输出 JSON 结构（只输出 questions 字段，不要输出 paperId / contentHash / updatedAt）：",
    `{ "questions": { "<qid>": { "summary": "…", "steps": ["…","…","…"], "optionNotes": { "A": "…", "B": "…", "C": "…", "D": "…" }, "source": "upstream", "reviewedAt": "${REVIEW_DATE}" } } }`,
    "",
    "硬性要求：",
    `1. questions 必须且只能包含这些 qid，一个不漏、一个不多：${ids.join(", ")}。`,
    '2. summary：一句话点明正确答案与依据（中文，40–90 字），写成「…，对应选项 X」这样的结论句。',
    '3. steps：2–4 条中文解题步骤，写清「审题关键词 → 原文定位句 → 同义替换/排除依据」；引用原文时保留英文原句片段（≤25 词）。',
    '4. optionNotes：仅对有 A/B/C/D 四个选项的题目给出，四个键必须齐全；每句点明该选项为什么对或错（如「偷换概念」「与原文相反」「无中生有」「正确：…」），中文，15–45 字。选词填空（无选项）和段落匹配（答案为段落字母）的题目不要输出 optionNotes 字段。',
    '5. 每题都标注了 correctAnswer（官方标答，不可更改）。无论你的判断是否一致，必须以标注的 correctAnswer 为准：summary 末尾的「对应选项 X」必须是该题 correctAnswer 的字母，optionNotes 中该字母对应的选项写「正确：…」，其余选项写为错误原因。',
    '6. 只依据下文给出的原文与题干，不得虚构原文没有的事实；听力题必须引用 transcript 里的原句。',
    `7. source 固定填 "upstream"，reviewedAt 固定填 "${REVIEW_DATE}"。`,
    '8. JSON 字符串内不要出现未转义的双引号或换行；不要输出注释。',
    "",
  ].join("\n");
}

function main() {
  const [paperId, partArg, outDirArg] = process.argv.slice(2);
  if (!paperId || (partArg !== "listening" && partArg !== "reading")) {
    console.error("usage: tsx scripts/extract-review-input.ts <paperId> <listening|reading> [outDir]");
    process.exit(2);
  }
  const paper = loadPaper(paperId);
  const hash = computePaperContentHash(paper);
  const body = partArg === "listening" ? listeningBlock(paper) : readingBlock(paper);
  const text = `${instruction(paper, partArg)}${body}\n`;
  const outDir = path.resolve(outDirArg ?? path.join("work", "review-input"));
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${paperId}.${partArg}.txt`);
  fs.writeFileSync(file, text, "utf8");
  const qCount = ((partArg === "listening" ? paper.parts.listening : paper.parts.reading)?.units ?? []).reduce(
    (a, u) => a + u.questions.length,
    0
  );
  console.log(JSON.stringify({ paperId, part: partArg, hash, qCount, chars: text.length, file }));
}

main();
