import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const APP_ROOT = process.cwd();
const RAW_ROOT = path.resolve(APP_ROOT, "raw");

interface Chunk1 {
  schemaVersion?: "1.0";
  id?: string;
  examType?: "cet4" | "cet6";
  title?: string;
  year?: number;
  month?: number;
  setNumber?: number;
  difficulty?: "easy" | "medium" | "hard";
  tags?: string[];
  description?: string;
  writing?: unknown;
  listening?: unknown;
  parts?: {
    writing?: unknown;
    listening?: unknown;
  };
}

interface Chunk2 {
  readingUnits?: unknown[];
  units?: unknown[];
  reading?: { units?: unknown[] };
  parts?: { reading?: { units?: unknown[] } };
}

interface Chunk3 {
  readingUnits?: unknown[];
  units?: unknown[];
  reading?: { units?: unknown[] };
  translation?: unknown;
  parts?: {
    reading?: { units?: unknown[] };
    translation?: unknown;
  };
}

function readJsonClean<T>(filePath: string): T {
  const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  return JSON.parse(fenced ? fenced[1] : text) as T;
}

function extractUnits(obj: Chunk2 | Chunk3): unknown[] {
  if (Array.isArray(obj.readingUnits)) return obj.readingUnits;
  if (Array.isArray(obj.units)) return obj.units;
  if (Array.isArray(obj.reading?.units)) return obj.reading!.units!;
  if (Array.isArray(obj.parts?.reading?.units)) return obj.parts!.reading!.units!;
  return [];
}

function mergePaperChunks(paperId: string, runConvert: boolean) {
  const rawDir = path.join(RAW_ROOT, paperId);
  const chunksDir = path.join(rawDir, "chunks");

  const c1Path = path.join(chunksDir, "chunk1-writing-listening.json");
  const c2Path = path.join(chunksDir, "chunk2-reading-ab.json");
  const c3Path = path.join(chunksDir, "chunk3-reading-c-translation.json");

  for (const [label, p] of [
    ["chunk1", c1Path],
    ["chunk2", c2Path],
    ["chunk3", c3Path],
  ] as const) {
    if (!fs.existsSync(p)) {
      throw new Error(`Missing ${label} file: ${p}`);
    }
  }

  const c1 = readJsonClean<Chunk1>(c1Path);
  const c2 = readJsonClean<Chunk2>(c2Path);
  const c3 = readJsonClean<Chunk3>(c3Path);

  const writing = c1.parts?.writing ?? c1.writing;
  const listening = c1.parts?.listening ?? c1.listening;
  const readingUnits = [...extractUnits(c2), ...extractUnits(c3)];
  const translation = c3.parts?.translation ?? c3.translation;

  const merged = {
    schemaVersion: "1.0" as const,
    id: c1.id || paperId,
    examType: c1.examType ?? "cet4",
    title: c1.title || paperId,
    year: c1.year,
    month: c1.month,
    setNumber: c1.setNumber ?? 1,
    difficulty: c1.difficulty ?? "medium",
    tags: c1.tags ?? [],
    ...(c1.description ? { description: c1.description } : {}),
    parts: {
      ...(writing ? { writing } : {}),
      ...(listening ? { listening } : {}),
      ...(readingUnits.length > 0
        ? {
            reading: {
              title: "Part III Reading Comprehension",
              timeLimitMinutes: 40,
              units: readingUnits,
            },
          }
        : {}),
      ...(translation ? { translation } : {}),
    },
  };

  const draftPath = path.join(rawDir, "paper.draft.json");
  fs.writeFileSync(draftPath, JSON.stringify(merged, null, 2) + "\n", "utf8");
  console.log(
    `[MERGED] ${paperId} -> raw/${paperId}/paper.draft.json (readingUnits=${readingUnits.length})`
  );

  if (runConvert) {
    const isWin = process.platform === "win32";
    const tsxBin = path.resolve(
      APP_ROOT,
      "node_modules",
      ".bin",
      isWin ? "tsx.cmd" : "tsx"
    );
    const scriptPath = path.resolve(APP_ROOT, "scripts", "batch-convert.ts");
    const res = spawnSync(
      tsxBin,
      [scriptPath, "--from-draft", "--force", paperId],
      {
        cwd: APP_ROOT,
        stdio: "inherit",
        shell: isWin,
      }
    );
    if (res.status !== 0) {
      process.exit(res.status ?? 1);
    }
  }
}

function main() {
  const args = process.argv.slice(2);
  const runConvert = args.includes("--convert");
  const paperIds = args.filter((a) => !a.startsWith("--"));

  if (paperIds.length === 0) {
    console.error(
      "Usage: tsx scripts/merge-draft.ts [--convert] <paperId> [paperId2 ...]"
    );
    process.exit(1);
  }

  for (const id of paperIds) {
    mergePaperChunks(id, runConvert);
  }
}

main();
