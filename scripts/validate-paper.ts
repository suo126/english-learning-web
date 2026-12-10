import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import {
  PaperReviewFileSchema,
  QuestionReviewSchema,
} from "../src/lib/papers/reviews";
import { PaperTranslationFileSchema } from "../src/lib/papers/translations";
import type { Paper } from "../src/lib/schema/paper";
import { validatePaperDirectory } from "../src/lib/schema/validate-dir";

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");
const REVIEWS_ROOT = path.resolve(process.cwd(), "content", "reviews");
const TRANSLATIONS_ROOT = path.resolve(process.cwd(), "content", "translations");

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
        const paperRes = validatePaperDirectory(paperDir, { allowRemoteAudio: true });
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

function validateTranslations(
  validatedPapers: Map<string, Paper>,
  filterPaperIds: Set<string> | null
): boolean {
  if (!fs.existsSync(TRANSLATIONS_ROOT)) {
    return true;
  }

  const files = fs
    .readdirSync(TRANSLATIONS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();

  const targetFiles = filterPaperIds
    ? files.filter((f) => filterPaperIds.has(f.replace(/\.json$/, "")))
    : files;

  let allOk = true;

  for (const fileName of targetFiles) {
    const relFile = path.posix.join("content", "translations", fileName);
    const fullPath = path.join(TRANSLATIONS_ROOT, fileName);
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
    const parsedFile = PaperTranslationFileSchema.safeParse(raw);
    if (!parsedFile.success) {
      for (const issue of parsedFile.error.issues) {
        fileIssues.push(
          `${issue.path.join(".") || "(root)"}: ${issue.message}`
        );
      }
    }

    const rawObj =
      raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    const paperId =
      typeof rawObj?.paperId === "string" ? rawObj.paperId : expectedPaperId;
    if (paperId !== expectedPaperId) {
      fileIssues.push(
        `paperId ("${paperId}") does not match filename "${fileName}"`
      );
    }

    let paper = validatedPapers.get(expectedPaperId);
    if (!paper) {
      const paperDir = path.join(PAPERS_ROOT, expectedPaperId);
      if (fs.existsSync(path.join(paperDir, "paper.json"))) {
        const paperRes = validatePaperDirectory(paperDir, { allowRemoteAudio: true });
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
          `[WARN] ${relFile}: contentHash mismatch (translation=${rawObj.contentHash}, paper=${expectedHash})`
        );
      }

      if (parsedFile.success) {
        const reading = paper.parts.reading;
        if (!reading) {
          fileIssues.push(`paper "${paper.id}" has no reading section`);
        } else {
          const trans = parsedFile.data.reading;
          const expectedSentences = new Set<string>();
          const expectedQuestions = new Map<
            string,
            { hasPrompt: boolean; optionKeys: Set<string> }
          >();
          const expectedWordBanks = new Map<string, Set<string>>();

          for (const unit of reading.units) {
            for (const para of unit.paragraphs) {
              for (const s of para.sentences) expectedSentences.add(s.id);
            }
            for (const q of unit.questions) {
              const hasPrompt = Boolean(q.prompt?.trim());
              const optionKeys = new Set(
                (q.options ?? []).map((o) => o.key.trim().toUpperCase())
              );
              if (hasPrompt || optionKeys.size > 0) {
                expectedQuestions.set(q.id, { hasPrompt, optionKeys });
              }
            }
            if (unit.type === "banked_cloze") {
              expectedWordBanks.set(
                unit.id,
                new Set(unit.wordBank.map((w) => w.key.trim().toUpperCase()))
              );
            }
          }

          for (const sid of expectedSentences) {
            if (!(sid in trans.sentences)) {
              fileIssues.push(`missing sentence translation "${sid}"`);
            }
          }
          for (const sid of Object.keys(trans.sentences)) {
            if (!expectedSentences.has(sid)) {
              fileIssues.push(`unknown sentence id "${sid}"`);
            }
          }

          for (const [qid, meta] of expectedQuestions.entries()) {
            const qTrans = trans.questions[qid];
            if (!qTrans) {
              fileIssues.push(`missing question translation "${qid}"`);
              continue;
            }
            if (meta.hasPrompt && !qTrans.promptZh) {
              fileIssues.push(`question "${qid}" missing promptZh`);
            }
            if (!meta.hasPrompt && qTrans.promptZh !== undefined) {
              fileIssues.push(`question "${qid}" has unexpected promptZh`);
            }
            if (meta.optionKeys.size > 0) {
              if (!qTrans.options) {
                fileIssues.push(`question "${qid}" missing options`);
              } else {
                for (const key of meta.optionKeys) {
                  if (!(key in qTrans.options)) {
                    fileIssues.push(`question "${qid}" missing option "${key}"`);
                  }
                }
                for (const key of Object.keys(qTrans.options)) {
                  if (!meta.optionKeys.has(key)) {
                    fileIssues.push(`question "${qid}" has unknown option "${key}"`);
                  }
                }
              }
            } else if (qTrans.options !== undefined) {
              fileIssues.push(`question "${qid}" has unexpected options`);
            }
          }
          for (const qid of Object.keys(trans.questions)) {
            if (!expectedQuestions.has(qid)) {
              fileIssues.push(`unknown question id "${qid}"`);
            }
          }

          const actualWordBanks = trans.wordBank ?? {};
          for (const [unitId, keys] of expectedWordBanks.entries()) {
            const bank = actualWordBanks[unitId];
            if (!bank) {
              fileIssues.push(`missing wordBank["${unitId}"]`);
              continue;
            }
            for (const key of keys) {
              if (!(key in bank)) {
                fileIssues.push(`wordBank["${unitId}"] missing key "${key}"`);
              }
            }
            for (const key of Object.keys(bank)) {
              if (!keys.has(key)) {
                fileIssues.push(`wordBank["${unitId}"] has unknown key "${key}"`);
              }
            }
          }
          for (const unitId of Object.keys(actualWordBanks)) {
            if (!expectedWordBanks.has(unitId)) {
              fileIssues.push(`unknown wordBank unitId "${unitId}"`);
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
    } else if (parsedFile.success) {
      const sCount = Object.keys(parsedFile.data.reading.sentences).length;
      const qCount = Object.keys(parsedFile.data.reading.questions).length;
      console.log(
        `[PASS] ${relFile} (${sCount} sentences, ${qCount} questions)`
      );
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
    const result = validatePaperDirectory(dir, { allowRemoteAudio: true });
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

  const translationsOk = validateTranslations(validatedPapers, filterIds);
  if (!translationsOk) {
    hasErrors = true;
  }

  if (hasErrors) {
    process.exit(1);
  }
}

main();
