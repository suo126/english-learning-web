import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { validatePaperObjectWithAssets } from "../src/lib/schema/validate-dir";
import type { PaperValidationIssue } from "../src/lib/schema/paper";

const APP_ROOT = process.cwd();
const RAW_ROOT = path.resolve(APP_ROOT, "raw");
const CONTENT_ROOT = path.resolve(APP_ROOT, "content", "papers");
const AUDIO_EXTS = new Set([".mp3", ".wav", ".ogg", ".m4a"]);
const SAFE_ID_RE = /^[a-z0-9-]+$/;

interface CliOptions {
  targets: string[];
  force: boolean;
  dryRun: boolean;
  fromDraft: boolean;
  moveAudio: boolean;
  retries: number;
  modelOverride?: string;
}

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    targets: [],
    force: false,
    dryRun: false,
    fromDraft: false,
    moveAudio: false,
    retries: 2,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--from-draft") {
      opts.fromDraft = true;
    } else if (arg === "--move") {
      opts.moveAudio = true;
    } else if (arg === "--retries" && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isInteger(n) && n >= 0) opts.retries = n;
    } else if (arg === "--model" && argv[i + 1]) {
      opts.modelOverride = argv[++i];
    } else if (!arg.startsWith("--")) {
      opts.targets.push(arg);
    }
  }
  return opts;
}

function discoverAudioFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        AUDIO_EXTS.has(path.extname(entry.name).toLowerCase())
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function listCandidateRawDirs(opts: CliOptions): string[] {
  if (!fs.existsSync(RAW_ROOT)) {
    throw new Error(`raw/ directory not found at ${RAW_ROOT}`);
  }

  const allDirs =
    opts.targets.length > 0
      ? opts.targets.map((id) => path.join(RAW_ROOT, id))
      : fs
          .readdirSync(RAW_ROOT, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !e.name.startsWith("."))
          .map((e) => path.join(RAW_ROOT, e.name))
          .sort();

  const pending: string[] = [];
  for (const dir of allDirs) {
    const folderId = path.basename(dir);
    if (!fs.existsSync(dir)) {
      console.error(`[SKIP] ${folderId}: directory not found in raw/`);
      continue;
    }
    if (!SAFE_ID_RE.test(folderId)) {
      console.error(
        `[SKIP] ${folderId}: folder name must be kebab-case (a-z, 0-9, -)`
      );
      continue;
    }

    const archivedJson = path.join(CONTENT_ROOT, folderId, "paper.json");
    if (!opts.force && fs.existsSync(archivedJson)) {
      console.log(
        `[SKIP] ${folderId}: already archived in content/papers/${folderId}/ (pass --force to re-convert)`
      );
      continue;
    }

    const rawMdPath = path.join(dir, "raw.md");
    const draftPath = path.join(dir, "paper.draft.json");
    if (!opts.fromDraft && !fs.existsSync(rawMdPath)) {
      console.warn(`[SKIP] ${folderId}: missing raw.md`);
      continue;
    }
    if (opts.fromDraft && !fs.existsSync(draftPath)) {
      console.warn(
        `[SKIP] ${folderId}: --from-draft requires raw/${folderId}/paper.draft.json`
      );
      continue;
    }

    pending.push(dir);
  }

  return pending;
}

function buildSystemPrompt(): string {
  return `You are a strict CET-4/CET-6 exam data normalizer.
Convert the raw exam markdown into a single valid JSON object conforming strictly to the CORE layer of CET-4 Studio PaperSchema (schemaVersion: "1.0").

CRITICAL RULES:
1. Output ONLY a valid JSON object (no markdown fences, no commentary).
2. Satisfy ONLY the CORE layer — DO NOT invent or generate enriched fields:
   - OMIT "zh", "promptZh", "evidenceSentenceIds", "explanation", "outlinePoints", "modelEssay", "referenceEn", "sentenceBreakdown", "startMs", "endMs" unless explicitly needed/present.
3. Preserve all English passages, listening transcripts, questions, options, and correct answers faithfully from raw.md.
4. ID conventions (must be globally unique across the entire paper):
   - Unit IDs: e.g. "l-sec-a-1", "l-sec-b-1", "r-sec-a", "r-sec-b", "r-sec-c-1", "r-sec-c-2"
   - Sentence IDs: e.g. "l-a1-s1", "r-a-s1", "r-b-pA-s1", "r-c1-p1-s1"
   - Question IDs: e.g. "q1", "q2", ..., "q55"
5. Listening audio mounting:
   - ONLY reference filenames from the provided AUDIO FILES list.
   - If multiple audio files exist, set unit-level "audioFile" on each listening unit matching its clip (plays from 0ms to end; omit audioStartMs/audioEndMs).
   - If only one audio file exists, set "parts.listening.audioFile" to that filename.
6. Reading unit types (discriminated by "type"):
   - "banked_cloze": must include "wordBank" (at least 10 items, keys "A".."O"), inline blanks written as "{{26}}", "{{27}}" inside sentence.en, and questions whose "answer" matches a wordBank key.
   - "long_reading": each paragraph MUST have uppercase "label" ("A", "B", ...), and each question's "answer" MUST match one of those paragraph labels.
   - "careful_reading": each question MUST have "options" (A-D) and "answer" matching one of the option keys.
7. Include only the parts actually present in raw.md ("writing", "listening", "reading", "translation").

MINIMAL CORE JSON SHAPE:
{
  "schemaVersion": "1.0",
  "id": "<exact folderId>",
  "examType": "cet4",
  "title": "...",
  "year": 2024,
  "month": 6,
  "setNumber": 1,
  "difficulty": "medium",
  "tags": [],
  "parts": {
    "writing": { "id": "part1-writing", "title": "Part I Writing", "directions": "...", "minWords": 120, "maxWords": 180 },
    "listening": {
      "title": "Part II Listening Comprehension",
      "audioFile": "<optional shared mp3>",
      "units": [{
        "id": "l-sec-a-1",
        "section": "section_a",
        "sectionLabel": "Section A · 短篇新闻 1",
        "title": "...",
        "audioFile": "<exact filename from AUDIO FILES>",
        "transcript": [{ "id": "l-a1-p1", "sentences": [{ "id": "l-a1-s1", "en": "..." }] }],
        "questions": [{ "id": "q1", "number": 1, "prompt": "...", "options": [{ "key": "A", "text": "..." }], "answer": "B" }]
      }]
    },
    "reading": {
      "title": "Part III Reading Comprehension",
      "units": [ ... ]
    },
    "translation": { "id": "part4-translation", "title": "Part IV Translation", "directions": "...", "sourceZh": "..." }
  }
}`;
}

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("Response did not contain a valid JSON object");
  }
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

async function callLlmJson(
  messages: ChatMessage[],
  modelOverride?: string
): Promise<{ content: string; model: string }> {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "Missing LLM_API_KEY in apps/cet4-studio/.env.local (or set env var, or use --from-draft)"
    );
  }
  const baseUrl = (
    process.env.LLM_BASE_URL?.trim() || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model =
    modelOverride ||
    process.env.BATCH_LLM_MODEL?.trim() ||
    process.env.LLM_MODEL?.trim() ||
    "gpt-4o-mini";

  const sendRequest = async (useJsonMode: boolean) =>
    fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        ...(useJsonMode ? { response_format: { type: "json_object" } } : {}),
        messages,
      }),
    });

  let res = await sendRequest(true);
  if (res.status === 400) {
    const errText = await res.text().catch(() => "");
    if (/response_format/i.test(errText)) {
      console.warn(
        `  [WARN] Provider rejected response_format=json_object, retrying without it...`
      );
      res = await sendRequest(false);
    } else {
      throw new Error(`LLM HTTP 400: ${errText.slice(0, 300)}`);
    }
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("LLM returned empty content");
  }
  return { content, model };
}

function runExternalValidator(folderId: string): { ok: boolean; output: string } {
  const scriptPath = path.resolve(APP_ROOT, "scripts", "validate-paper.ts");
  const isWin = process.platform === "win32";
  const tsxBin = path.resolve(
    APP_ROOT,
    "node_modules",
    ".bin",
    isWin ? "tsx.cmd" : "tsx"
  );

  const res = spawnSync(tsxBin, [scriptPath, folderId], {
    cwd: APP_ROOT,
    encoding: "utf8",
    shell: isWin,
  });

  const combined = `${res.stdout ?? ""}${res.stderr ?? ""}`.trim();
  return { ok: res.status === 0, output: combined };
}

function archiveToContentPapers(
  rawDir: string,
  folderId: string,
  validatedPaper: unknown,
  audioFiles: string[],
  moveAudio: boolean
): { ok: boolean; output: string } {
  const destDir = path.join(CONTENT_ROOT, folderId);
  fs.mkdirSync(destDir, { recursive: true });

  const destJson = path.join(destDir, "paper.json");
  fs.writeFileSync(
    destJson,
    JSON.stringify(validatedPaper, null, 2) + "\n",
    "utf8"
  );

  for (const audio of audioFiles) {
    const src = path.join(rawDir, audio);
    const dst = path.join(destDir, audio);
    if (fs.existsSync(src)) {
      if (moveAudio) {
        fs.renameSync(src, dst);
      } else {
        fs.copyFileSync(src, dst);
      }
    }
  }

  // Final gate via scripts/validate-paper.ts
  const check = runExternalValidator(folderId);
  if (!check.ok) {
    // Roll back destination so content/papers never stays broken
    if (moveAudio) {
      for (const audio of audioFiles) {
        const dst = path.join(destDir, audio);
        const src = path.join(rawDir, audio);
        if (fs.existsSync(dst) && !fs.existsSync(src)) {
          fs.renameSync(dst, src);
        }
      }
    }
    fs.rmSync(destDir, { recursive: true, force: true });
    return check;
  }

  // Clean up previous error log on success
  const errFile = path.join(rawDir, ".last-error.json");
  if (fs.existsSync(errFile)) fs.rmSync(errFile, { force: true });

  return check;
}

function formatIssues(issues: PaperValidationIssue[]): string {
  return issues.map((i) => `  - ${i.path}: ${i.message}`).join("\n");
}

async function processFolder(
  rawDir: string,
  opts: CliOptions
): Promise<boolean> {
  const folderId = path.basename(rawDir);
  const audioFiles = discoverAudioFiles(rawDir);
  const draftPath = path.join(rawDir, "paper.draft.json");
  const errPath = path.join(rawDir, ".last-error.json");

  if (opts.dryRun) {
    const mdPath = path.join(rawDir, "raw.md");
    const size = fs.existsSync(mdPath) ? fs.statSync(mdPath).size : 0;
    console.log(
      `[DRY-RUN] ${folderId}: raw.md=${size}B, audio=[${audioFiles.join(", ") || "none"}]`
    );
    return true;
  }

  // Mode 1: Validate & archive an existing paper.draft.json directly (multi-Agent handoff)
  if (opts.fromDraft) {
    let rawObj: unknown;
    try {
      rawObj = JSON.parse(
        fs.readFileSync(draftPath, "utf8").replace(/^\uFEFF/, "")
      );
    } catch (err) {
      const msg = `Invalid JSON in paper.draft.json: ${(err as Error).message}`;
      console.error(`[FAIL] ${folderId}: ${msg}`);
      fs.writeFileSync(
        errPath,
        JSON.stringify({ folderId, issues: [{ path: "paper.draft.json", message: msg }] }, null, 2),
        "utf8"
      );
      return false;
    }

    const result = validatePaperObjectWithAssets(rawObj, rawDir, folderId);
    if (!result.ok) {
      console.error(`[FAIL] ${folderId}: validation failed:\n${formatIssues(result.issues)}`);
      fs.writeFileSync(
        errPath,
        JSON.stringify({ folderId, issues: result.issues }, null, 2),
        "utf8"
      );
      return false;
    }

    const archived = archiveToContentPapers(
      rawDir,
      folderId,
      result.paper,
      audioFiles,
      opts.moveAudio
    );
    if (!archived.ok) {
      console.error(`[FAIL] ${folderId}: validate-paper.ts failed:\n${archived.output}`);
      return false;
    }
    console.log(`[ARCHIVED] ${folderId} -> content/papers/${folderId}/`);
    console.log(`  ${archived.output}`);
    return true;
  }

  // Mode 2: Call lightweight LLM API (JSON Mode) with automatic Zod-error repair loop
  const rawMd = fs
    .readFileSync(path.join(rawDir, "raw.md"), "utf8")
    .replace(/^\uFEFF/, "");
  const messages: ChatMessage[] = [
    { role: "system", content: buildSystemPrompt() },
    {
      role: "user",
      content: [
        `TARGET paper.id (must match exactly): ${folderId}`,
        `AUDIO FILES IN DIRECTORY: ${audioFiles.length > 0 ? JSON.stringify(audioFiles) : "[] (no listening audio files)"}`,
        `--- BEGIN raw.md ---`,
        rawMd,
        `--- END raw.md ---`,
      ].join("\n\n"),
    },
  ];

  const maxAttempts = opts.retries + 1;
  let lastIssues: PaperValidationIssue[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    console.log(
      `[CONVERT] ${folderId} (attempt ${attempt}/${maxAttempts}, audio: ${audioFiles.length})...`
    );

    let llmText: string;
    let usedModel: string;
    try {
      const resp = await callLlmJson(messages, opts.modelOverride);
      llmText = resp.content;
      usedModel = resp.model;
    } catch (err) {
      const msg = (err as Error).message;
      console.error(`[FAIL] ${folderId}: ${msg}`);
      fs.writeFileSync(
        errPath,
        JSON.stringify({ folderId, attempt, issues: [{ path: "llm", message: msg }] }, null, 2),
        "utf8"
      );
      return false;
    }

    let candidate: unknown;
    try {
      candidate = extractJsonObject(llmText);
    } catch (err) {
      lastIssues = [
        {
          path: "<json>",
          message: `Failed to parse LLM output as JSON: ${(err as Error).message}`,
        },
      ];
      fs.writeFileSync(draftPath, llmText, "utf8");
      messages.push({ role: "assistant", content: llmText });
      messages.push({
        role: "user",
        content: `Your response was not valid JSON (${lastIssues[0].message}). Return ONLY a valid JSON object matching the Core schema.`,
      });
      continue;
    }

    // Save draft for debugging/manual retry
    fs.writeFileSync(draftPath, JSON.stringify(candidate, null, 2) + "\n", "utf8");

    const validation = validatePaperObjectWithAssets(candidate, rawDir, folderId);
    if (validation.ok) {
      const archived = archiveToContentPapers(
        rawDir,
        folderId,
        validation.paper,
        audioFiles,
        opts.moveAudio
      );
      if (!archived.ok) {
        console.error(
          `[FAIL] ${folderId}: post-archive validate-paper.ts failed:\n${archived.output}`
        );
        return false;
      }
      console.log(
        `[ARCHIVED] ${folderId} (model: ${usedModel}) -> content/papers/${folderId}/`
      );
      console.log(`  ${archived.output}`);
      return true;
    }

    lastIssues = validation.issues;
    console.warn(
      `  [RETRY] ${folderId} attempt ${attempt} had ${lastIssues.length} validation error(s):\n${formatIssues(lastIssues)}`
    );

    if (attempt < maxAttempts) {
      messages.push({ role: "assistant", content: JSON.stringify(candidate) });
      messages.push({
        role: "user",
        content: [
          "The JSON failed Zod / integrity validation with these exact errors:",
          formatIssues(lastIssues),
          "Fix ALL listed issues and return the complete corrected JSON object only.",
        ].join("\n"),
      });
    }
  }

  console.error(
    `[FAIL] ${folderId}: exhausted ${maxAttempts} attempt(s). Saved draft to raw/${folderId}/paper.draft.json and errors to .last-error.json.`
  );
  fs.writeFileSync(
    errPath,
    JSON.stringify({ folderId, issues: lastIssues }, null, 2),
    "utf8"
  );
  return false;
}

async function main() {
  loadEnvFile(path.join(APP_ROOT, ".env.local"));
  loadEnvFile(path.join(APP_ROOT, ".env"));

  const opts = parseCliArgs(process.argv.slice(2));
  const pendingDirs = listCandidateRawDirs(opts);

  if (pendingDirs.length === 0) {
    console.log("No pending folders to convert in raw/.");
    process.exit(0);
  }

  let failed = 0;
  let passed = 0;

  for (const dir of pendingDirs) {
    const ok = await processFolder(dir, opts);
    if (ok) passed++;
    else failed++;
  }

  console.log(`\nBatch summary: ${passed} succeeded, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
