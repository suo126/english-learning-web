#!/usr/bin/env tsx
/**
 * Resumable batch pre-warmer for CET-4 Studio Listening Unit Deep Analysis.
 *
 * Calls the running local Next.js API (`GET/POST /api/ai/listening-unit-analysis`)
 * so every cached entry passes the exact same Zod schema validation & sentence-ID
 * sanitization as live user requests.
 *
 * Usage:
 *   pnpm --filter @vibe/cet4-studio prewarm:listening -- --year-min 2023 --year-max 2025 --concurrency 3
 *   pnpm --filter @vibe/cet4-studio prewarm:listening -- --paper cet4-2025-12-1
 */

import fs from "node:fs";
import path from "node:path";

const PAPERS_DIR = path.resolve(process.cwd(), "content/papers");

interface CliArgs {
  baseUrl: string;
  paper?: string;
  yearMin: number;
  yearMax: number;
  concurrency: number;
  maxRetries: number;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    baseUrl: "http://localhost:3000",
    yearMin: 2023,
    yearMax: 2025,
    concurrency: 3,
    maxRetries: 3,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === "--base-url" && next) {
      args.baseUrl = next.replace(/\/+$/, "");
      i++;
    } else if (a === "--paper" && next) {
      args.paper = next;
      i++;
    } else if (a === "--year-min" && next) {
      args.yearMin = Number.parseInt(next, 10);
      i++;
    } else if (a === "--year-max" && next) {
      args.yearMax = Number.parseInt(next, 10);
      i++;
    } else if (a === "--concurrency" && next) {
      args.concurrency = Math.max(1, Math.min(8, Number.parseInt(next, 10) || 3));
      i++;
    } else if (a === "--retries" && next) {
      args.maxRetries = Math.max(1, Number.parseInt(next, 10) || 3);
      i++;
    }
  }
  return args;
}

interface UnitJob {
  paperId: string;
  unitId: string;
  sectionLabel: string;
}

function collectJobs(args: CliArgs): UnitJob[] {
  const jobs: UnitJob[] = [];
  const dirs = fs
    .readdirSync(PAPERS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "sample-cet4")
    .map((d) => d.name)
    .sort()
    .reverse(); // newest first (2025 -> 2023)

  for (const dirName of dirs) {
    if (args.paper && dirName !== args.paper) continue;
    const pJsonPath = path.join(PAPERS_DIR, dirName, "paper.json");
    if (!fs.existsSync(pJsonPath)) continue;

    const paper = JSON.parse(
      fs.readFileSync(pJsonPath, "utf8").replace(/^\uFEFF/, "")
    ) as {
      id: string;
      year: number;
      parts?: {
        listening?: {
          units?: Array<{ id: string; sectionLabel: string }>;
        };
      };
    };

    if (!args.paper && (paper.year < args.yearMin || paper.year > args.yearMax)) {
      continue;
    }

    const units = paper.parts?.listening?.units ?? [];
    for (const u of units) {
      jobs.push({
        paperId: paper.id,
        unitId: u.id,
        sectionLabel: u.sectionLabel,
      });
    }
  }
  return jobs;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForServer(baseUrl: string): Promise<void> {
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch(`${baseUrl}/api/papers`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await sleep(500);
  }
  throw new Error(`Server at ${baseUrl} is not reachable`);
}

async function processJob(
  job: UnitJob,
  args: CliArgs
): Promise<"skipped" | "generated" | "failed"> {
  const getUrl = `${args.baseUrl}/api/ai/listening-unit-analysis?paperId=${encodeURIComponent(job.paperId)}&unitId=${encodeURIComponent(job.unitId)}`;
  try {
    const check = await fetch(getUrl);
    if (check.ok) {
      const data = (await check.json()) as { cached?: boolean; configured?: boolean };
      if (data.configured === false) {
        throw new Error("LLM_API_KEY is not configured on the running server");
      }
      if (data.cached) {
        return "skipped";
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("LLM_API_KEY")) {
      throw err;
    }
  }

  for (let attempt = 1; attempt <= args.maxRetries; attempt++) {
    const t0 = Date.now();
    try {
      const res = await fetch(`${args.baseUrl}/api/ai/listening-unit-analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: job.paperId,
          unitId: job.unitId,
          forceRefresh: attempt > 1,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        analysis?: { questions?: unknown[]; sentenceTranslations?: Record<string, string> } | null;
        error?: string;
      };

      if (data.configured === false) {
        throw new Error("LLM_API_KEY is not configured on the running server");
      }

      if (res.ok && data.analysis) {
        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        const qCount = data.analysis.questions?.length ?? 0;
        const zhCount = Object.keys(data.analysis.sentenceTranslations ?? {}).length;
        console.log(
          `[OK]   ${job.paperId} / ${job.unitId} (${qCount}Q, ${zhCount} zh, ${sec}s)`
        );
        return "generated";
      }

      const backoffMs = attempt * 4000;
      console.warn(
        `[RETRY ${attempt}/${args.maxRetries}] ${job.paperId} / ${job.unitId} -> HTTP ${res.status}: ${data.error ?? "unknown"} (wait ${backoffMs}ms)`
      );
      await sleep(backoffMs);
    } catch (err) {
      if (err instanceof Error && err.message.includes("LLM_API_KEY")) {
        throw err;
      }
      const backoffMs = attempt * 4000;
      console.warn(
        `[RETRY ${attempt}/${args.maxRetries}] ${job.paperId} / ${job.unitId} -> ${String(err)} (wait ${backoffMs}ms)`
      );
      await sleep(backoffMs);
    }
  }

  console.error(`[FAIL] ${job.paperId} / ${job.unitId}`);
  return "failed";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await waitForServer(args.baseUrl);
  const jobs = collectJobs(args);
  console.log(
    `Prewarming ${jobs.length} listening units (${args.paper ? args.paper : `${args.yearMin}-${args.yearMax}`}, concurrency=${args.concurrency})...`
  );

  let cursor = 0;
  let skipped = 0;
  let generated = 0;
  let failed = 0;
  const failedList: string[] = [];
  const tStart = Date.now();

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= jobs.length) break;
      const job = jobs[idx];
      const outcome = await processJob(job, args);
      if (outcome === "skipped") {
        skipped++;
        console.log(`[SKIP] ${job.paperId} / ${job.unitId} (already cached)`);
      } else if (outcome === "generated") {
        generated++;
      } else {
        failed++;
        failedList.push(`${job.paperId}/${job.unitId}`);
      }
      const done = skipped + generated + failed;
      if (done % 8 === 0 || done === jobs.length) {
        const elapsedSec = Math.round((Date.now() - tStart) / 1000);
        console.log(
          `--- Progress: ${done}/${jobs.length} (generated=${generated}, skipped=${skipped}, failed=${failed}, elapsed=${elapsedSec}s) ---`
        );
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(args.concurrency, jobs.length) }, () => worker())
  );

  const totalSec = Math.round((Date.now() - tStart) / 1000);
  console.log(
    JSON.stringify(
      {
        total: jobs.length,
        generated,
        skipped,
        failed,
        failedList,
        elapsedSec: totalSec,
      },
      null,
      2
    )
  );
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
