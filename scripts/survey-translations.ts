import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import { parseTranslationFile } from "../src/lib/papers/translations";
import { PaperSchema, type Paper } from "../src/lib/schema/paper";

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");
const TRANSLATIONS_ROOT = path.resolve(process.cwd(), "content", "translations");
const LONG_SENTENCE_WORD_LIMIT = 80;

interface AnomalousSentence {
  paperId: string;
  unitId: string;
  sentenceId: string;
  wordCount: number;
  hasNewline: boolean;
  preview: string;
}

interface Row {
  paperId: string;
  hash: string;
  readingUnits: number;
  sentences: number;
  sentencesWithZh: number;
  prompts: number;
  promptsWithZh: number;
  options: number;
  optionsWithZh: number;
  wordBank: number;
  wordBankWithZh: number;
  anomalies: AnomalousSentence[];
  sidecarStatus: string;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function surveyPaper(paper: Paper): Row {
  const hash = computePaperContentHash(paper);
  const readingUnits = paper.parts.reading?.units ?? [];

  let sentences = 0;
  let sentencesWithZh = 0;
  let prompts = 0;
  let promptsWithZh = 0;
  let options = 0;
  let optionsWithZh = 0;
  let wordBank = 0;
  let wordBankWithZh = 0;
  const anomalies: AnomalousSentence[] = [];

  for (const unit of readingUnits) {
    if (unit.type === "banked_cloze") {
      wordBank += unit.wordBank.length;
      for (const w of unit.wordBank) {
        if (w.zh?.trim()) wordBankWithZh += 1;
      }
    }

    for (const para of unit.paragraphs) {
      for (const s of para.sentences) {
        sentences += 1;
        if (s.zh?.trim()) sentencesWithZh += 1;

        const wordCount = countWords(s.en);
        const hasNewline = /[\r\n]/.test(s.en);
        if (wordCount > LONG_SENTENCE_WORD_LIMIT || hasNewline) {
          const singleLine = s.en.replace(/\s+/g, " ").trim();
          anomalies.push({
            paperId: paper.id,
            unitId: unit.id,
            sentenceId: s.id,
            wordCount,
            hasNewline,
            preview:
              singleLine.length > 100
                ? `${singleLine.slice(0, 100)}...`
                : singleLine,
          });
        }
      }
    }

    for (const q of unit.questions) {
      if (q.prompt?.trim()) {
        prompts += 1;
        if (q.promptZh?.trim()) promptsWithZh += 1;
      }
      for (const opt of q.options ?? []) {
        options += 1;
        if (opt.zh?.trim()) optionsWithZh += 1;
      }
    }
  }

  const sidecarPath = path.join(TRANSLATIONS_ROOT, `${paper.id}.json`);
  const parsedSidecar = parseTranslationFile(sidecarPath);
  let sidecarStatus = "missing";
  if (parsedSidecar.ok) {
    if (parsedSidecar.translation.paperId !== paper.id) {
      sidecarStatus = "invalid";
    } else if (parsedSidecar.translation.contentHash !== hash) {
      sidecarStatus = `stale(${parsedSidecar.translation.contentHash})`;
    } else {
      sidecarStatus = "ok";
    }
  } else if (parsedSidecar.reason !== "missing") {
    sidecarStatus = "invalid";
  }

  return {
    paperId: paper.id,
    hash,
    readingUnits: readingUnits.length,
    sentences,
    sentencesWithZh,
    prompts,
    promptsWithZh,
    options,
    optionsWithZh,
    wordBank,
    wordBankWithZh,
    anomalies,
    sidecarStatus,
  };
}

function main() {
  const entries = fs
    .readdirSync(PAPERS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  const rows: Row[] = [];
  const allAnomalies: AnomalousSentence[] = [];

  for (const entry of entries) {
    const file = path.join(PAPERS_ROOT, entry.name, "paper.json");
    if (!fs.existsSync(file)) continue;
    const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const parsed = PaperSchema.safeParse(raw);
    if (!parsed.success) {
      console.error(`[INVALID PAPER] ${entry.name}`);
      continue;
    }
    const row = surveyPaper(parsed.data);
    rows.push(row);
    allAnomalies.push(...row.anomalies);
  }

  console.log(
    "paperId\thash\tunits\tsents(zh)\tprompts(zh)\topts(zh)\tbank(zh)\tanomalies\tsidecar"
  );
  for (const r of rows) {
    console.log(
      [
        r.paperId,
        r.hash,
        r.readingUnits,
        `${r.sentences}(${r.sentencesWithZh})`,
        `${r.prompts}(${r.promptsWithZh})`,
        `${r.options}(${r.optionsWithZh})`,
        `${r.wordBank}(${r.wordBankWithZh})`,
        r.anomalies.length,
        r.sidecarStatus,
      ].join("\t")
    );
  }

  const totals = rows.reduce(
    (acc, r) => ({
      units: acc.units + r.readingUnits,
      sentences: acc.sentences + r.sentences,
      sentencesWithZh: acc.sentencesWithZh + r.sentencesWithZh,
      prompts: acc.prompts + r.prompts,
      promptsWithZh: acc.promptsWithZh + r.promptsWithZh,
      options: acc.options + r.options,
      optionsWithZh: acc.optionsWithZh + r.optionsWithZh,
      wordBank: acc.wordBank + r.wordBank,
      wordBankWithZh: acc.wordBankWithZh + r.wordBankWithZh,
    }),
    {
      units: 0,
      sentences: 0,
      sentencesWithZh: 0,
      prompts: 0,
      promptsWithZh: 0,
      options: 0,
      optionsWithZh: 0,
      wordBank: 0,
      wordBankWithZh: 0,
    }
  );

  const statusCounts = rows.reduce<Record<string, number>>((acc, r) => {
    const key = r.sidecarStatus.startsWith("stale(") ? "stale" : r.sidecarStatus;
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

  console.log(
    `\nTOTAL papers=${rows.length} units=${totals.units} sentences=${totals.sentences}(zh:${totals.sentencesWithZh}) prompts=${totals.prompts}(zh:${totals.promptsWithZh}) options=${totals.options}(zh:${totals.optionsWithZh}) wordBank=${totals.wordBank}(zh:${totals.wordBankWithZh}) anomalies=${allAnomalies.length}`
  );
  console.log(`SIDECAR_STATUS ${JSON.stringify(statusCounts)}`);

  if (allAnomalies.length > 0) {
    console.log(`\nANOMALOUS SENTENCES (> ${LONG_SENTENCE_WORD_LIMIT} words or contains newline):`);
    for (const a of allAnomalies) {
      const reasons = [
        a.wordCount > LONG_SENTENCE_WORD_LIMIT ? `words=${a.wordCount}` : null,
        a.hasNewline ? "newline" : null,
      ]
        .filter(Boolean)
        .join(",");
      console.log(
        `  ${a.paperId}\t${a.unitId}\t${a.sentenceId}\t[${reasons}]\t${a.preview}`
      );
    }
  } else {
    console.log(`\nANOMALOUS SENTENCES: none`);
  }
}

main();
