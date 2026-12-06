import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import {
  PaperReviewFileSchema,
  QuestionReviewSchema,
} from "../src/lib/papers/reviews";
import type { Paper } from "../src/lib/schema/paper";
import { validatePaperDirectory } from "../src/lib/schema/validate-dir";

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");
const REVIEWS_ROOT = path.resolve(process.cwd(), "content", "reviews");

function collectTargetDirs(args: string[]): string[] {
  if (!fs.existsSync(PAPERS_ROOT)) {
    throw new Error(`Papers directory not found: ${PAPERS_ROOT}`);
  }

  if (args.length > 0) {
    return args.map((id) =>
      path.isAbsolute(id) ? id : path.join(PAPERS_ROOT, id)
    );
  }

  return fs
    .readdirSync(PAPERS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(PAPERS_ROOT, entry.name));
}

function buildQuestionOptionKeys(paper: Paper): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();

  for (const unit of paper.parts.listening?.units ?? []) {
    for (const q of unit.questions) {
      map.set(
        q.id,
        new Set((q.options ?? []).map((o) => o.key.trim().toUpperCase()))
      );
    }
  }

  for (const unit of paper.parts.reading?.units ?? []) {
    const fallbackKeys =
      unit.type === "banked_cloze"
        ? unit.wordBank.map((w) => w.key.trim().toUpperCase())
        : unit.type === "long_reading"
          ? unit.paragraphs
              .map((p) => p.label?.trim().toUpperCase())
              .filter((l): l is string => Boolean(l))
          : [];

    for (const q of unit.questions) {
      const keys =
        q.options && q.options.length > 0
          ? q.options.map((o) => o.key.trim().toUpperCase())
          : fallbackKeys;
      map.set(q.id, new Set(keys));
    }
  }

  return map;
}

function validateReviews(
  validatedPapers: Map<string, Paper>,
  filterPaperIds: Set<string> | null
): boolean {
  if (!fs.existsSync(REVIEWS_ROOT)) {
    return true;
  }

  const files = fs
    .readdirSync(REVIEWS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();

  const targetFiles = filterPaperIds
    ? files.filter((f) => filterPaperIds.has(f.replace(/\.json$/, "")))
    : files;

  let allOk = true;

  for (const fileName of targetFiles) {
    const relFile = path.posix.join("content", "reviews", fileName);
    const fullPath = path.join(REVIEWS_ROOT, fileName);
    const expectedPaperId = fileName.replace(/\.json$/, "");

    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(fullPath, "utf8").replace(/^\uFEFF/, ""));
    } catch (err) {
      console.error(
        `[FAIL] ${relFile}: invalid JSON (${err instanceof Error ? err.message : String(err)})`
      );
      allOk = false;
      continue;
    }

    const fileIssues: string[] = [];

    // Validate top-level & per-question fields with explicit qid reporting
    const parsedFile = PaperReviewFileSchema.safeParse(raw);
    if (!parsedFile.success) {
      for (const issue of parsedFile.error.issues) {
        const qidPart =
          issue.path[0] === "questions" && typeof issue.path[1] === "string"
            ? ` [qid=${issue.path[1]}]`
            : "";
        fileIssues.push(
          `${issue.path.join(".") || "(root)"}${qidPart}: ${issue.message}`
        );
      }
    }

    const rawObj =
      raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    const rawQuestions =
      rawObj &&
      rawObj.questions &&
      typeof rawObj.questions === "object" &&
      !Array.isArray(rawObj.questions)
        ? (rawObj.questions as Record<string, unknown>)
        : null;

    const paperId =
      typeof rawObj?.paperId === "string" ? rawObj.paperId : expectedPaperId;
    if (paperId !== expectedPaperId) {
      fileIssues.push(
        `paperId ("${paperId}") does not match filename "${fileName}"`
      );
    }

    // Load corresponding paper if not already validated
    let paper = validatedPapers.get(expectedPaperId);
    if (!paper) {
      const paperDir = path.join(PAPERS_ROOT, expectedPaperId);
      if (fs.existsSync(path.join(paperDir, "paper.json"))) {
        const paperRes = validatePaperDirectory(paperDir);
        if (paperRes.ok && paperRes.paper) {
          paper = paperRes.paper;
          validatedPapers.set(expectedPaperId, paper);
        }
      }
    }

    if (!paper) {
      fileIssues.push(
        `corresponding paper "${expectedPaperId}" not found or invalid under content/papers/`
      );
    } else {
      const expectedHash = computePaperContentHash(paper);
      if (
        typeof rawObj?.contentHash === "string" &&
        rawObj.contentHash !== expectedHash
      ) {
        console.warn(
          `[WARN] ${relFile}: contentHash mismatch (review=${rawObj.contentHash}, paper=${expectedHash})`
        );
      }

      const optionKeysByQid = buildQuestionOptionKeys(paper);

      if (rawQuestions) {
        for (const [qid, rawQ] of Object.entries(rawQuestions)) {
          const validOptionKeys = optionKeysByQid.get(qid);
          if (!validOptionKeys) {
            fileIssues.push(
              `qid="${qid}" does not exist in paper "${paper.id}"`
            );
            continue;
          }

          const qParsed = QuestionReviewSchema.safeParse(rawQ);
          if (!qParsed.success) {
            // Already captured by PaperReviewFileSchema if it ran, avoid duplicate noise
            continue;
          }

          const { optionNotes } = qParsed.data;
          if (optionNotes) {
            for (const optKey of Object.keys(optionNotes)) {
              const normalizedKey = optKey.trim().toUpperCase();
              if (!validOptionKeys.has(normalizedKey)) {
                fileIssues.push(
                  `qid="${qid}" optionNotes key "${optKey}" is not a valid option (allowed: ${Array.from(validOptionKeys).join(", ") || "none"})`
                );
              }
            }
          }
        }
      }
    }

    if (fileIssues.length > 0) {
      console.error(`[FAIL] ${relFile}:`);
      for (const msg of fileIssues) {
        console.error(`  - ${msg}`);
      }
      allOk = false;
    } else {
      const qCount = rawQuestions ? Object.keys(rawQuestions).length : 0;
      console.log(`[PASS] ${relFile} (${qCount} reviewed questions)`);
    }
  }

  return allOk;
}

function main() {
  const args = process.argv.slice(2);
  const dirs = collectTargetDirs(args);

  if (dirs.length === 0) {
    console.log("No paper folders found in content/papers/.");
    process.exit(0);
  }

  let hasErrors = false;
  const validatedPapers = new Map<string, Paper>();

  for (const dir of dirs) {
    const result = validatePaperDirectory(dir);
    if (!result.ok) {
      console.error(`[FAIL] ${result.folderId}:`);
      for (const issue of result.issues) {
        console.error(`  - ${issue.path}: ${issue.message}`);
      }
      hasErrors = true;
      continue;
    }

    if (result.paper) {
      validatedPapers.set(result.folderId, result.paper);
    }

    const s = result.stats!;
    const audioBadge =
      s.audioStatus === "complete"
        ? "完整"
        : s.audioStatus === "partial"
          ? `部分缺音频(${s.missingAudioUnits}/${s.listeningUnits})`
          : "缺音频";
    const audioDetail =
      s.listeningUnits > 0
        ? ` [${audioBadge}, standalone: ${s.standaloneAudioUnits}, timestamped: ${s.timestampedListeningUnits}/${s.listeningUnits}]`
        : "";
    console.log(
      `[PASS] ${result.folderId} ("${result.paper!.title}") — ${s.totalObjectiveQuestions} Qs (listening ${s.listeningQuestions}, reading ${s.readingQuestions}), ${s.listeningUnits} listening units${audioDetail}, ${s.readingUnits} reading units`
    );
  }

  const filterIds =
    args.length > 0
      ? new Set(dirs.map((d) => path.basename(d)))
      : null;
  const reviewsOk = validateReviews(validatedPapers, filterIds);
  if (!reviewsOk) {
    hasErrors = true;
  }

  if (hasErrors) {
    process.exit(1);
  }
}

main();
