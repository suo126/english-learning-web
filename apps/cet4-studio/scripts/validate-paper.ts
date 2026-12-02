import fs from "node:fs";
import path from "node:path";
import { validatePaperDirectory } from "../src/lib/schema/validate-dir";

const PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");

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

function main() {
  const args = process.argv.slice(2);
  const dirs = collectTargetDirs(args);

  if (dirs.length === 0) {
    console.log("No paper folders found in content/papers/.");
    process.exit(0);
  }

  let hasErrors = false;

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

  if (hasErrors) {
    process.exit(1);
  }
}

main();
