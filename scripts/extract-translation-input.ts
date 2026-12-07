import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import { PaperSchema, type Paper, type ReadingUnit } from "../src/lib/schema/paper";

/**
 * Extracts per-unit reading translation prompts for offline T3 Agent / LLM production.
 *
 * Usage:
 *   tsx scripts/extract-translation-input.ts <paperId> [outDir]
 *
 * Outputs one file per reading unit:
 *   <outDir>/<paperId>.<unitId>.txt   (default outDir: work/translation-input)
 */

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");

function loadPaper(paperId: string): Paper {
  const filePath = path.join(PAPERS_ROOT, paperId, "paper.json");
  if (!fs.existsSync(filePath)) {
    throw new Error(`Paper not found: ${filePath}`);
  }
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  const parsed = PaperSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid paper ${paperId}: ${parsed.error.message}`);
  }
  return parsed.data;
}

function buildUnitPrompt(paper: Paper, unit: ReadingUnit): string {
  const sentenceIds: string[] = [];
  for (const para of unit.paragraphs) {
    for (const s of para.sentences) {
      sentenceIds.push(s.id);
    }
  }
  const questionIds = unit.questions
    .filter((q) => Boolean(q.prompt) || Boolean(q.options && q.options.length > 0))
    .map((q) => q.id);

  const lines: string[] = [];
  lines.push(
    "你是资深大学英语四级（CET-4）翻译与教研专家。请为下面这一个阅读单元产出忠实、自然、准确的中文译文。"
  );
  lines.push(
    "【输出格式硬性要求】只输出纯 JSON，不要任何解释文字、不要 markdown 代码块围栏（不要 ```json 或 ```）、不要多余注释。"
  );
  lines.push("");
  lines.push(`paperId: ${paper.id}`);
  lines.push(`unitId: ${unit.id}`);
  lines.push(`unitType: ${unit.type}`);
  lines.push(`sectionLabel: ${unit.sectionLabel}`);
  lines.push(`title: ${unit.title}`);
  lines.push("");

  if (unit.type === "banked_cloze") {
    const wordKeys = unit.wordBank.map((w) => w.key.toUpperCase());
    lines.push("输出 JSON 结构：");
    lines.push(
      JSON.stringify(
        {
          unitId: unit.id,
          sentences: { "<sentence.id>": "中文译文（空位保留【26】占位符）" },
          wordBank: { A: "词性. 中文释义" },
        },
        null,
        2
      )
    );
    lines.push("");
    lines.push("硬性要求：");
    lines.push(
      `1. sentences 必须且只能包含以下 ${sentenceIds.length} 个 sentence.id，一个不漏、一个不多：${sentenceIds.join(", ")}。`
    );
    lines.push(
      "2. 选词填空占位符守卫（极其重要）：原文中的 {{N}} 占位符在中文译文中必须且只能保留为对应的中文方括号题号【N】（例如原句有 {{26}}，译文对应空位必须写【26】）。"
    );
    lines.push(
      "3. 严禁在译文中泄露答案词本身！下方给出的参考答案映射仅用于帮助你准确理解语境与句子语义，译文中空位处只写【N】，绝不能把答案词的中文或英文填进去。"
    );
    lines.push(
      `4. wordBank 必须且只能包含以下 ${wordKeys.length} 个字母键：${wordKeys.join(", ")}；每个词给出简洁的「词性. 中文释义」（例如 "v. 影响；打动" 或 "adj. 复杂的"）。`
    );
    lines.push("5. 不要输出 questions 字段（选词填空无题干与四选项）。");
    lines.push("6. 保留原句全部数字、年份、百分比与货币数值，不要遗漏或随意改写。");
    lines.push("7. 逐句独立翻译，严禁把相邻两句的译文复制粘贴成同一句话。");
    lines.push("");
    lines.push("## WORD BANK:");
    for (const w of unit.wordBank) {
      lines.push(`${w.key}. ${w.text}`);
    }
    lines.push("");
    lines.push("## REFERENCE ANSWER MAPPING (仅供理解语境，切勿泄露到【N】空位译文中):");
    const bankByKey = new Map(unit.wordBank.map((w) => [w.key.toUpperCase(), w.text]));
    for (const q of unit.questions) {
      const ansKey = q.answer.toUpperCase();
      lines.push(`- {{${q.number}}} -> ${ansKey} (${bankByKey.get(ansKey) ?? "?"})`);
    }
  } else if (unit.type === "long_reading") {
    lines.push("输出 JSON 结构：");
    lines.push(
      JSON.stringify(
        {
          unitId: unit.id,
          sentences: { "<sentence.id>": "中文译文" },
          questions: { "<qid>": { promptZh: "题干中文译文" } },
        },
        null,
        2
      )
    );
    lines.push("");
    lines.push("硬性要求：");
    lines.push(
      `1. sentences 必须且只能包含以下 ${sentenceIds.length} 个 sentence.id，一个不漏、一个不多：${sentenceIds.join(", ")}。`
    );
    lines.push(
      `2. questions 必须且只能包含以下 ${questionIds.length} 个 qid，一个不漏、一个不多：${questionIds.join(", ")}；每题只输出 promptZh，不要输出 options。`
    );
    lines.push("3. 保留原句全部数字、年份、百分比与货币数值，不要遗漏或随意改写。");
    lines.push("4. 逐句独立翻译，严禁把不同句子的译文写成完全相同的内容。");
  } else {
    lines.push("输出 JSON 结构：");
    lines.push(
      JSON.stringify(
        {
          unitId: unit.id,
          sentences: { "<sentence.id>": "中文译文" },
          questions: {
            "<qid>": {
              promptZh: "题干中文译文",
              options: { A: "选项A中文", B: "选项B中文", C: "选项C中文", D: "选项D中文" },
            },
          },
        },
        null,
        2
      )
    );
    lines.push("");
    lines.push("硬性要求：");
    lines.push(
      `1. sentences 必须且只能包含以下 ${sentenceIds.length} 个 sentence.id，一个不漏、一个不多：${sentenceIds.join(", ")}。`
    );
    lines.push(
      `2. questions 必须且只能包含以下 ${questionIds.length} 个 qid，一个不漏、一个不多：${questionIds.join(", ")}；每题必须同时包含 promptZh 和齐全的 A/B/C/D 四个 options 译文。`
    );
    lines.push("3. 保留原句全部数字、年份、百分比与货币数值，不要遗漏或随意改写。");
    lines.push("4. 逐句独立翻译，严禁把不同句子的译文写成完全相同的内容。");
  }

  lines.push("");
  lines.push("## SENTENCES:");
  for (const para of unit.paragraphs) {
    const label = para.label ? `[${para.label}] ` : "";
    lines.push(`${para.id} ${label}`.trimEnd());
    for (const s of para.sentences) {
      lines.push(`[${s.id}] ${s.en}`);
    }
  }

  if (questionIds.length > 0) {
    lines.push("");
    lines.push("## QUESTIONS:");
    for (const q of unit.questions) {
      if (!q.prompt && (!q.options || q.options.length === 0)) continue;
      lines.push(`- qid=${q.id} (No.${q.number}) prompt: ${q.prompt ?? ""}`);
      for (const opt of q.options ?? []) {
        lines.push(`    ${opt.key}. ${opt.text}`);
      }
    }
  }

  return `${lines.join("\n")}\n`;
}

function main() {
  const [paperId, outDirArg] = process.argv.slice(2);
  if (!paperId) {
    console.error("usage: tsx scripts/extract-translation-input.ts <paperId> [outDir]");
    process.exit(2);
  }

  const paper = loadPaper(paperId);
  const hash = computePaperContentHash(paper);
  const reading = paper.parts.reading;
  if (!reading || reading.units.length === 0) {
    throw new Error(`Paper ${paperId} has no reading units`);
  }

  const outDir = path.resolve(outDirArg ?? path.join("work", "translation-input"));
  fs.mkdirSync(outDir, { recursive: true });

  const outputs: Array<{ unitId: string; unitType: string; sentences: number; questions: number; file: string }> = [];
  for (const unit of reading.units) {
    const text = buildUnitPrompt(paper, unit);
    const file = path.join(outDir, `${paperId}.${unit.id}.txt`);
    fs.writeFileSync(file, text, "utf8");
    const sentences = unit.paragraphs.reduce((sum, p) => sum + p.sentences.length, 0);
    const questions = unit.questions.filter(
      (q) => Boolean(q.prompt) || Boolean(q.options && q.options.length > 0)
    ).length;
    outputs.push({ unitId: unit.id, unitType: unit.type, sentences, questions, file });
  }

  console.log(JSON.stringify({ paperId, hash, units: outputs.length, outputs }, null, 2));
}

main();
