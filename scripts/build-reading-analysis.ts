import fs from "node:fs";
import path from "node:path";
import {
  ReadingUnitAnalysisSchema,
  type ReadingUnitAnalysis,
} from "../src/lib/ai/reading-analysis-schema";
import {
  PaperSchema,
  type Paper,
  type ReadingUnit,
} from "../src/lib/schema/paper";

/**
 * Batch generator & strict substring QC validator for Reading v2 Coach Analysis.
 *
 * Output format (uploaded to R2 `CONTENT` bucket via `pnpm upload:content`):
 *   content/reading-analysis/<paperId>.json
 *
 * Usage:
 *   pnpm build:reading-analysis --paper cet4-2025-12-1
 *   pnpm build:reading-analysis --all
 *   pnpm build:reading-analysis --qc-only
 */

const ROOT = process.cwd();
const PAPERS_DIR = path.join(ROOT, "content", "papers");
const OUT_DIR = path.join(ROOT, "content", "reading-analysis");

function loadEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

/**
 * Ensures every highlighted span (`subject`, `predicate`, `object`, `modifiers`,
 * `turnWords`, `referents.pronoun`) is an exact contiguous substring of the
 * corresponding sentence in the passage so client token highlighting never misaligns.
 */
export function sanitizeAndQcUnitAnalysis(
  unit: ReadingUnit,
  analysis: ReadingUnitAnalysis
): { cleaned: ReadingUnitAnalysis; warnings: string[] } {
  const warnings: string[] = [];
  const sentenceMap = new Map<string, string>();
  for (const p of unit.paragraphs) {
    for (const s of p.sentences) {
      sentenceMap.set(s.id, s.en);
    }
  }

  const checkSub = (sentenceText: string, sub: string, field: string, sId: string): string => {
    const trimmed = sub.trim();
    if (!trimmed) return "";
    if (sentenceText.includes(trimmed)) return trimmed;
    warnings.push(`[${unit.id}/${sId}] Dropped non-matching ${field}: "${trimmed.slice(0, 40)}"`);
    return "";
  };

  const cleanedAnatomy = analysis.sentenceAnatomy
    .filter((item) => sentenceMap.has(item.sentenceId))
    .map((item) => {
      const en = sentenceMap.get(item.sentenceId) ?? "";
      return {
        ...item,
        subject: checkSub(en, item.subject, "subject", item.sentenceId),
        predicate: checkSub(en, item.predicate, "predicate", item.sentenceId),
        object: checkSub(en, item.object, "object", item.sentenceId),
        modifiers: item.modifiers
          .map((m) => checkSub(en, m, "modifier", item.sentenceId))
          .filter(Boolean),
        turnWords: item.turnWords
          .map((t) => checkSub(en, t, "turnWord", item.sentenceId))
          .filter(Boolean),
        referents: item.referents.filter((ref) => {
          const ok = en.includes(ref.pronoun.trim());
          if (!ok) {
            warnings.push(
              `[${unit.id}/${item.sentenceId}] Dropped non-matching referent pronoun: "${ref.pronoun}"`
            );
          }
          return ok;
        }),
      };
    });

  return {
    cleaned: {
      ...analysis,
      sentenceAnatomy: cleanedAnatomy,
    },
    warnings,
  };
}

async function generateUnitAnalysisViaLlm(
  paper: Paper,
  unit: ReadingUnit
): Promise<ReadingUnitAnalysis> {
  const baseUrl = (process.env.LLM_BASE_URL ?? "").replace(/\/+$/, "");
  const apiKey = (process.env.LLM_API_KEY ?? "").trim();
  const model = (process.env.LLM_MODEL ?? "gpt-4o-mini").trim();

  if (!baseUrl || !apiKey) {
    throw new Error(
      "Missing LLM_BASE_URL or LLM_API_KEY in environment / .env.local"
    );
  }

  const unitPayload = {
    paperId: paper.id,
    unitId: unit.id,
    unitType: unit.type,
    sectionLabel: unit.sectionLabel,
    title: unit.title,
    paragraphs: unit.paragraphs.map((p) => ({
      id: p.id,
      label: p.label,
      sentences: p.sentences.map((s) => ({ id: s.id, en: s.en })),
    })),
    questions: unit.questions.map((q) => ({
      id: q.id,
      number: q.number,
      prompt: q.prompt,
      options: q.options,
      answer: q.answer,
      evidenceSentenceIds: q.evidenceSentenceIds,
    })),
  };

  const systemPrompt = [
    "You are an expert CET-4 reading coach generating structured Reading v2 JSON analysis.",
    "Return ONLY valid JSON matching ReadingUnitAnalysisSchema with keys:",
    "paperId, unitId, unitType, passageMap, questionZones, corePitfalls, sentenceTranslations, sentenceAnatomy, questions.",
    "CRITICAL RULE: Every subject, predicate, object, modifier, turnWord, and referent.pronoun inside sentenceAnatomy MUST be an EXACT, case-matching contiguous substring copied verbatim from the corresponding sentence.en.",
    "Write all explanations, mainIdea, corePitfalls, backboneZh, locateMethod, whyPickedPsych, and oneLineKill in concise, practical Chinese tailored for CET-4 students.",
  ].join("\n");

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `Generate ReadingUnitAnalysis JSON for this CET-4 reading unit:\n${JSON.stringify(unitPayload)}`,
        },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("Empty LLM response content");
  }

  const rawParsed = JSON.parse(content) as Record<string, unknown>;
  const validated = ReadingUnitAnalysisSchema.parse({
    ...rawParsed,
    paperId: paper.id,
    unitId: unit.id,
    unitType: unit.type,
  });

  return validated;
}

function runQcOnly(): void {
  if (!fs.existsSync(OUT_DIR)) {
    console.log("[build-reading-analysis] No content/reading-analysis directory yet (0 files).");
    return;
  }
  const files = fs
    .readdirSync(OUT_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();
  let totalUnits = 0;
  let totalWarnings = 0;

  for (const file of files) {
    const paperId = file.replace(/\.json$/, "");
    const paperPath = path.join(PAPERS_DIR, paperId, "paper.json");
    if (!fs.existsSync(paperPath)) continue;

    const paper = PaperSchema.parse(
      JSON.parse(fs.readFileSync(paperPath, "utf8").replace(/^\uFEFF/, ""))
    );
    const data = JSON.parse(
      fs.readFileSync(path.join(OUT_DIR, file), "utf8").replace(/^\uFEFF/, "")
    ) as { units?: Record<string, unknown> };

    for (const unit of paper.parts.reading?.units ?? []) {
      const rawUnit = data.units?.[unit.id];
      if (!rawUnit) continue;
      const parsed = ReadingUnitAnalysisSchema.parse(rawUnit);
      const { warnings } = sanitizeAndQcUnitAnalysis(unit, parsed);
      totalUnits += 1;
      totalWarnings += warnings.length;
      for (const w of warnings) console.warn(`  WARN ${paperId}: ${w}`);
    }
  }

  console.log(
    `[build-reading-analysis] QC finished: ${files.length} files, ${totalUnits} units checked, ${totalWarnings} warnings.`
  );
}

async function main() {
  loadEnvFile(path.join(ROOT, ".env.local"));
  loadEnvFile(path.join(ROOT, ".env"));

  const args = process.argv.slice(2);
  if (args.includes("--qc-only")) {
    runQcOnly();
    return;
  }

  const paperFlagIdx = args.indexOf("--paper");
  const targetPaperId =
    paperFlagIdx >= 0 ? args[paperFlagIdx + 1]?.trim() : undefined;
  const runAll = args.includes("--all");
  const force = args.includes("--force");

  if (!targetPaperId && !runAll) {
    console.log(
      "Usage:\n  pnpm build:reading-analysis --paper <paperId> [--force]\n  pnpm build:reading-analysis --all [--force]\n  pnpm build:reading-analysis --qc-only"
    );
    process.exit(0);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const paperIds = targetPaperId
    ? [targetPaperId]
    : fs
        .readdirSync(PAPERS_DIR, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== "sample-cet4")
        .map((e) => e.name)
        .sort();

  for (const paperId of paperIds) {
    const paperPath = path.join(PAPERS_DIR, paperId, "paper.json");
    if (!fs.existsSync(paperPath)) {
      console.warn(`[build-reading-analysis] Skipping missing paper: ${paperId}`);
      continue;
    }

    const outPath = path.join(OUT_DIR, `${paperId}.json`);
    if (fs.existsSync(outPath) && !force) {
      console.log(`[build-reading-analysis] Already exists, skipping: ${paperId} (use --force to regenerate)`);
      continue;
    }

    const paper = PaperSchema.parse(
      JSON.parse(fs.readFileSync(paperPath, "utf8").replace(/^\uFEFF/, ""))
    );
    const readingUnits = paper.parts.reading?.units ?? [];
    if (readingUnits.length === 0) continue;

    console.log(
      `[build-reading-analysis] Generating ${readingUnits.length} reading units for ${paperId}...`
    );
    const unitsOut: Record<string, ReadingUnitAnalysis> = {};
    for (const unit of readingUnits) {
      const generated = await generateUnitAnalysisViaLlm(paper, unit);
      const { cleaned, warnings } = sanitizeAndQcUnitAnalysis(unit, generated);
      if (warnings.length > 0) {
        console.warn(
          `  [${paperId}/${unit.id}] Sanitized ${warnings.length} non-matching highlight spans`
        );
      }
      unitsOut[unit.id] = cleaned;
    }

    const payload = {
      paperId,
      schemaVersion: 1,
      updatedAt: new Date().toISOString().slice(0, 10),
      units: unitsOut,
    };
    fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    console.log(`[build-reading-analysis] Wrote ${outPath}`);
  }
}

main().catch((err) => {
  console.error("[build-reading-analysis] Fatal:", err);
  process.exit(1);
});
