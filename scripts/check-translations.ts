/**
 * Self-test for reading translation sidecar infra, build QA gates, and /api/translations/[paperId].
 *
 * Usage:
 *   pnpm check:translations
 *   (or: tsx scripts/build-content.ts && tsx scripts/check-translations.ts)
 *
 * Uses temporary directories and a mocked R2 CONTENT bucket so content/translations/
 * is never modified or polluted.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import { readTranslationForPaper } from "../src/lib/papers/translations";
import { PaperSchema, type Paper } from "../src/lib/schema/paper";
import { buildTranslationForPaper } from "./build-translation";

function loadSamplePaper(): { paper: Paper; hash: string } {
  const filePath = path.resolve(
    process.cwd(),
    "content",
    "papers",
    "sample-cet4",
    "paper.json"
  );
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  const parsed = PaperSchema.parse(raw);
  return { paper: parsed, hash: computePaperContentHash(parsed) };
}

function buildValidRawUnits(paper: Paper): Record<string, Record<string, unknown>> {
  const units: Record<string, Record<string, unknown>> = {};
  const reading = paper.parts.reading!;

  for (const unit of reading.units) {
    const sentences: Record<string, string> = {};
    for (const para of unit.paragraphs) {
      for (const s of para.sentences) {
        let zh = s.zh ?? `示例译文（${s.id}）`;
        // Replace any {{N}} or keep 【N】 for banked_cloze
        const matches = Array.from(s.en.matchAll(/\{\{(\d+)\}\}/g)).map((m) => m[1]);
        if (matches.length > 0) {
          const existing = Array.from(zh.matchAll(/【(\d+)】/g)).map((m) => m[1]);
          if (existing.length !== matches.length) {
            zh = `${zh} ${matches.map((n) => `【${n}】`).join("")}`;
          }
        }
        sentences[s.id] = zh;
      }
    }

    const payload: Record<string, unknown> = {
      unitId: unit.id,
      sentences,
    };

    if (unit.type === "banked_cloze") {
      const wordBank: Record<string, string> = {};
      for (const w of unit.wordBank) {
        wordBank[w.key.toUpperCase()] = w.zh ?? `v. ${w.text}的释义`;
      }
      payload.wordBank = wordBank;
    } else {
      const questions: Record<string, unknown> = {};
      for (const q of unit.questions) {
        const qObj: Record<string, unknown> = {};
        if (q.prompt) {
          qObj.promptZh = q.promptZh ?? `题干译文（${q.id}）`;
        }
        if (q.options && q.options.length > 0) {
          const opts: Record<string, string> = {};
          for (const opt of q.options) {
            opts[opt.key.toUpperCase()] = opt.zh ?? `选项译文（${q.id}.${opt.key}）`;
          }
          qObj.options = opts;
        }
        questions[q.id] = qObj;
      }
      payload.questions = questions;
    }

    units[unit.id] = payload;
  }

  return units;
}

function writeRawUnits(
  rawDir: string,
  paperId: string,
  units: Record<string, Record<string, unknown>>
): void {
  fs.rmSync(rawDir, { recursive: true, force: true });
  fs.mkdirSync(rawDir, { recursive: true });
  for (const [unitId, payload] of Object.entries(units)) {
    fs.writeFileSync(
      path.join(rawDir, `${paperId}.${unitId}.json`),
      JSON.stringify(payload, null, 2),
      "utf8"
    );
  }
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cet4-trans-check-"));
  const rawDir = path.join(tmpRoot, "raw");
  const outDir = path.join(tmpRoot, "out");
  const { paper, hash } = loadSamplePaper();
  const paperId = paper.id;

  const cfSymbol = Symbol.for("__cloudflare-context__");
  const prevCfContext = (globalThis as Record<symbol, unknown>)[cfSymbol];

  try {
    // 1) Normal assembly & disk read-back
    const validUnits = buildValidRawUnits(paper);
    writeRawUnits(rawDir, paperId, validUnits);

    const okRes = buildTranslationForPaper(paperId, {
      rawRoot: rawDir,
      outRoot: outDir,
      write: true,
      updatedAt: "2026-12-07",
    });
    assert.equal(okRes.errors, 0, "valid units should have 0 ERRORs");
    assert.equal(okRes.warns, 0, "valid units should have 0 WARNs");
    assert.equal(okRes.exitCode, 0);
    assert.ok(okRes.writtenPath && fs.existsSync(okRes.writtenPath));

    const diskOk = readTranslationForPaper(paperId, hash, {
      translationsDir: outDir,
    });
    assert.equal(diskOk.status, "ok");
    if (diskOk.status === "ok") {
      assert.equal(diskOk.translation.schemaVersion, 1);
      assert.equal(diskOk.translation.contentHash, hash);
      assert.equal(Object.keys(diskOk.translation.reading.sentences).length, 37);
      assert.equal(Object.keys(diskOk.translation.reading.questions).length, 15);
      assert.equal(Object.keys(diskOk.translation.reading.wordBank?.["r-sec-a"] ?? {}).length, 15);
    }
    console.log("[PASS] 1. Normal assembly & disk read (status=ok)");

    // 2) Missing key interception (sentence, promptZh, option, wordBank)
    const missingUnits = buildValidRawUnits(paper);
    delete (missingUnits["r-sec-b"].sentences as Record<string, string>)["r-b-pA-s1"];
    delete ((missingUnits["r-sec-c-1"].questions as Record<string, Record<string, unknown>>)["q46"]).promptZh;
    delete (((missingUnits["r-sec-c-1"].questions as Record<string, Record<string, unknown>>)["q47"]).options as Record<string, string>)["D"];
    delete (missingUnits["r-sec-a"].wordBank as Record<string, string>)["O"];
    writeRawUnits(rawDir, paperId, missingUnits);

    const missingOutDir = path.join(tmpRoot, "out-missing");
    const missingRes = buildTranslationForPaper(paperId, {
      rawRoot: rawDir,
      outRoot: missingOutDir,
      write: true,
    });
    assert.ok(missingRes.errors >= 4, `expected >= 4 missing-key ERRORs, got ${missingRes.errors}`);
    assert.equal(missingRes.writtenPath, null, "ERROR must block --write");
    assert.equal(fs.existsSync(missingOutDir), false);
    console.log("[PASS] 2. Missing key interception (sentence / promptZh / option / wordBank)");

    // 3) Banked-cloze placeholder 【26】 missing interception + leakage guard
    const badPlaceholderUnits = buildValidRawUnits(paper);
    (badPlaceholderUnits["r-sec-a"].sentences as Record<string, string>)["r-a-s1"] =
      "许多大学生抱怨自己的注意力被分散了。"; // dropped 【26】
    (badPlaceholderUnits["r-sec-b"].sentences as Record<string, string>)["r-b-pA-s2"] =
      "Here is the translation: 然而机场安检很长。";
    writeRawUnits(rawDir, paperId, badPlaceholderUnits);

    const placeholderRes = buildTranslationForPaper(paperId, {
      rawRoot: rawDir,
      outRoot: missingOutDir,
      write: true,
    });
    assert.ok(
      placeholderRes.issues.some((i) => i.severity === "ERROR" && i.gate === "placeholder_guard"),
      "must detect missing 【26】 placeholder"
    );
    assert.ok(
      placeholderRes.issues.some((i) => i.severity === "ERROR" && i.gate === "non_empty_no_leak"),
      "must detect prompt/format leakage"
    );
    assert.equal(placeholderRes.writtenPath, null);
    console.log("[PASS] 3. Placeholder 【26】 & leakage interception");

    // 4) Intra-unit duplicate sentence translation interception
    const dupUnits = buildValidRawUnits(paper);
    const sentsB = dupUnits["r-sec-b"].sentences as Record<string, string>;
    sentsB["r-b-pA-s2"] = sentsB["r-b-pA-s1"];
    writeRawUnits(rawDir, paperId, dupUnits);

    const dupRes = buildTranslationForPaper(paperId, {
      rawRoot: rawDir,
      outRoot: missingOutDir,
      write: true,
    });
    assert.ok(
      dupRes.issues.some((i) => i.severity === "ERROR" && i.gate === "duplicate_translation"),
      "must detect intra-unit duplicate sentence translation"
    );
    assert.equal(dupRes.writtenPath, null);
    console.log("[PASS] 4. Intra-unit duplicate sentence translation interception");

    // 5) Length ratio & numeric loss WARN behavior + --allow-warnings
    const warnUnits = buildValidRawUnits(paper);
    // r-b-pD-s2 has "500-kilometer" and "eighty percent" - let's test r-b-pA-s1 (long sentence) with tiny zh,
    // and check numeric loss on a sentence with digits (inject a numeric check via r-sec-c-1 or sample)
    (warnUnits["r-sec-b"].sentences as Record<string, string>)["r-b-pA-s1"] = "机票促销。";
    writeRawUnits(rawDir, paperId, warnUnits);

    const warnOutDir = path.join(tmpRoot, "out-warn");
    const warnResStrict = buildTranslationForPaper(paperId, {
      rawRoot: rawDir,
      outRoot: warnOutDir,
      write: true,
      allowWarnings: false,
    });
    assert.equal(warnResStrict.errors, 0);
    assert.ok(warnResStrict.warns >= 1, "must emit WARN for abnormal length ratio");
    assert.ok(warnResStrict.writtenPath && fs.existsSync(warnResStrict.writtenPath), "WARN must not block --write when ERROR===0");
    assert.equal(warnResStrict.exitCode, 2);

    const warnResAllowed = buildTranslationForPaper(paperId, {
      rawRoot: rawDir,
      outRoot: warnOutDir,
      write: true,
      allowWarnings: true,
    });
    assert.equal(warnResAllowed.exitCode, 0);

    // Also test numeric loss gate directly with a synthetic sentence containing 2024, 20%, $4.25
    const { validateReadingTranslation } = await import("./build-translation");
    const syntheticPaper: Paper = structuredClone(paper);
    syntheticPaper.parts.reading!.units[1].paragraphs[0].sentences[0].en =
      "In 2024, prices rose 20% to $4.25 per ride across the network.";
    const syntheticRaw = buildValidRawUnits(syntheticPaper);
    (syntheticRaw["r-sec-b"].sentences as Record<string, string>)["r-b-pA-s1"] =
      "近年来整个网络的单程票价均出现了显著的上涨趋势，出行成本明显提高。";
    const numWarnRes = validateReadingTranslation(syntheticPaper, {
      sentences: Object.assign({}, ...Object.values(syntheticRaw).map((u) => u.sentences as Record<string, unknown>)),
      questions: Object.assign({}, ...Object.values(syntheticRaw).map((u) => (u.questions as Record<string, unknown>) ?? {})),
      wordBank: { "r-sec-a": syntheticRaw["r-sec-a"].wordBank as Record<string, unknown> },
    });
    assert.ok(
      numWarnRes.issues.some((i) => i.severity === "WARN" && i.gate === "numeric_loss"),
      "must emit WARN when 2024 / 20% / $4.25 are dropped"
    );
    console.log("[PASS] 5. WARN gates (length_ratio & numeric_loss) + --allow-warnings");

    // 6) Stale / invalid / missing disk states
    const staleDisk = readTranslationForPaper(paperId, "0000000000000000", {
      translationsDir: outDir,
    });
    assert.deepEqual(staleDisk, {
      status: "stale",
      expectedHash: "0000000000000000",
      actualHash: hash,
    });

    const invalidDir = path.join(tmpRoot, "out-invalid");
    fs.mkdirSync(invalidDir, { recursive: true });
    fs.writeFileSync(path.join(invalidDir, `${paperId}.json`), "{broken json", "utf8");
    const invalidDisk = readTranslationForPaper(paperId, hash, {
      translationsDir: invalidDir,
    });
    assert.equal(invalidDisk.status, "invalid");

    const missingDisk = readTranslationForPaper(paperId, hash, {
      translationsDir: path.join(tmpRoot, "does-not-exist"),
    });
    assert.equal(missingDisk.status, "missing");
    console.log("[PASS] 6. Disk status transitions (stale / invalid / missing)");

    // 7) API /api/translations/[paperId] + readTranslationForPaperFromStore with mocked R2 CONTENT bucket
    const { clearContentCache } = await import("../src/lib/content/store");
    const { GET } = await import("../src/app/api/translations/[paperId]/route");

    const r2Objects = new Map<string, string>();
    (globalThis as Record<symbol, unknown>)[cfSymbol] = {
      env: {
        CONTENT: {
          async get(key: string) {
            const val = r2Objects.get(key);
            if (val === undefined) return null;
            return { async text() { return val; } };
          },
        },
      },
    };

    const callApi = async (id: string, query = "") => {
      clearContentCache();
      const req = new Request(`https://example.test/api/translations/${id}${query}`);
      const res = await GET(req, { params: Promise.resolve({ paperId: id }) });
      const body = await res.json();
      return { status: res.status, headers: res.headers, body };
    };

    // 7a. missing
    const apiMissing = await callApi(paperId);
    assert.equal(apiMissing.status, 200);
    assert.equal(apiMissing.body.status, "missing");
    assert.equal(apiMissing.body.reading, null);
    assert.equal(apiMissing.headers.get("cache-control"), "no-store");

    // 7b. ok (no ?v=)
    const validSidecarText = fs.readFileSync(okRes.writtenPath!, "utf8");
    r2Objects.set(`translations/${paperId}.json`, validSidecarText);
    const apiOkNoVer = await callApi(paperId);
    assert.equal(apiOkNoVer.status, 200);
    assert.equal(apiOkNoVer.body.status, "ok");
    assert.equal(apiOkNoVer.body.contentHash, hash);
    assert.ok(apiOkNoVer.body.reading);
    assert.equal(apiOkNoVer.body.listening, null);
    assert.equal(apiOkNoVer.headers.get("cache-control"), "public, max-age=300");

    // 7c. ok (with matching ?v=<contentHash>)
    const apiOkWithVer = await callApi(paperId, `?v=${hash}`);
    assert.equal(apiOkWithVer.status, 200);
    assert.equal(apiOkWithVer.body.status, "ok");
    assert.equal(
      apiOkWithVer.headers.get("cache-control"),
      "public, max-age=31536000, immutable"
    );

    // 7d. ok (with mismatched ?v= -> short cache)
    const apiOkWrongVer = await callApi(paperId, "?v=deadbeef12345678");
    assert.equal(apiOkWrongVer.headers.get("cache-control"), "public, max-age=300");

    // 7e. stale hash
    const stalePayload = JSON.parse(validSidecarText);
    stalePayload.contentHash = "0000000000000000";
    r2Objects.set(`translations/${paperId}.json`, JSON.stringify(stalePayload));
    const apiStale = await callApi(paperId);
    assert.equal(apiStale.status, 200);
    assert.equal(apiStale.body.status, "stale");
    assert.equal(apiStale.body.reading, null);
    assert.equal(apiStale.headers.get("cache-control"), "no-store");

    // 7f. invalid payload -> surfaces as stale with no-store
    r2Objects.set(`translations/${paperId}.json`, "{not valid json");
    const apiInvalid = await callApi(paperId);
    assert.equal(apiInvalid.status, 200);
    assert.equal(apiInvalid.body.status, "stale");
    assert.equal(apiInvalid.body.reading, null);
    assert.equal(apiInvalid.headers.get("cache-control"), "no-store");

    // 7g. unknown paper -> 404; invalid id -> 400
    const apiNotFound = await callApi("non-existent-paper-9999");
    assert.equal(apiNotFound.status, 404);
    const apiBadId = await callApi("../etc");
    assert.equal(apiBadId.status, 400);

    console.log("[PASS] 7. /api/translations/[paperId] & R2 store logic");
    console.log("[check-translations] ALL CHECKS PASSED.");
  } finally {
    if (prevCfContext === undefined) {
      delete (globalThis as Record<symbol, unknown>)[cfSymbol];
    } else {
      (globalThis as Record<symbol, unknown>)[cfSymbol] = prevCfContext;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
