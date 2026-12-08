import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computePaperContentHash } from "../src/lib/papers/hash";
import {
  PaperTranslationFileSchema,
  type PaperTranslationFile,
  type TranslationQuestion,
} from "../src/lib/papers/translations";
import { PaperSchema, type Paper } from "../src/lib/schema/paper";

/**
 * Assembles content/translations/<paperId>.json from raw unit JSON outputs
 * (work/translation-raw/<paperId>.*.json) and enforces 6 quality gates.
 *
 * Usage:
 *   tsx scripts/build-translation.ts <paperId> [--write] [--allow-warnings]
 */

const DEFAULT_PAPERS_ROOT = path.resolve(process.cwd(), "content", "papers");
const DEFAULT_RAW_ROOT = path.resolve(process.cwd(), "work", "translation-raw");
const DEFAULT_OUT_ROOT = path.resolve(process.cwd(), "content", "translations");

const CJK_RE = /[\u4e00-\u9fff]/;
const CJK_GLOBAL_RE = /[\u4e00-\u9fff]/g;
const LEAKAGE_RE = /```|"sentences"|以下是翻译|Here is|Sure,/i;

export interface QualityIssue {
  severity: "ERROR" | "WARN";
  gate: string;
  unitId?: string;
  targetId?: string;
  message: string;
  en?: string;
  zh?: string;
}

export interface UnitSummary {
  unitId: string;
  unitType: string;
  sentences: number;
  questions: number;
  wordBank: number;
  errors: number;
  warns: number;
}

export interface BuildTranslationOptions {
  papersRoot?: string;
  rawRoot?: string;
  outRoot?: string;
  write?: boolean;
  allowWarnings?: boolean;
  updatedAt?: string;
}

export interface BuildTranslationResult {
  paperId: string;
  contentHash: string;
  translation: PaperTranslationFile | null;
  issues: QualityIssue[];
  unitSummaries: UnitSummary[];
  errors: number;
  warns: number;
  writtenPath: string | null;
  exitCode: number;
}

function todayDateString(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore" }).format(
    new Date()
  );
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function countCjkChars(text: string): number {
  return (text.match(CJK_GLOBAL_RE) ?? []).length;
}

const DIGITS_ZH = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

function intToChinese(n: number): string[] {
  if (!Number.isInteger(n) || n < 0 || n > 99999) return [];
  if (n === 0) return ["零"];

  const build = (num: number, useLiangForTwo: boolean): string => {
    if (num === 0) return "";
    const units = ["", "十", "百", "千", "万"];
    const digits = String(num).split("").map(Number);
    const len = digits.length;
    let out = "";
    let zeroPending = false;

    for (let i = 0; i < len; i += 1) {
      const d = digits[i];
      const pos = len - 1 - i;
      if (d === 0) {
        zeroPending = true;
      } else {
        if (zeroPending && out.length > 0) out += "零";
        zeroPending = false;
        const unit = units[pos];
        if (pos === 1 && d === 1 && out.length === 0) {
          out += "十";
        } else if (d === 2 && useLiangForTwo && pos >= 2) {
          out += `两${unit}`;
        } else {
          out += `${DIGITS_ZH[d]}${unit}`;
        }
      }
    }
    return out;
  };

  const forms = new Set<string>([build(n, false), build(n, true)]);
  return Array.from(forms).filter(Boolean);
}

function numberToChineseVariants(rawDigits: string, isYear: boolean): string[] {
  const clean = rawDigits.replace(/,/g, "");
  const variants = new Set<string>();

  if (isYear && /^\d{4}$/.test(clean)) {
    const digitByDigit = clean
      .split("")
      .map((ch) => DIGITS_ZH[Number(ch)] ?? ch)
      .join("");
    variants.add(digitByDigit);
    variants.add(digitByDigit.replace(/零/g, "〇"));
    variants.add(digitByDigit.replace(/零/g, "○"));
    for (const v of intToChinese(Number(clean))) variants.add(v);
    return Array.from(variants);
  }

  if (clean.includes(".")) {
    const [intPart, decPart] = clean.split(".");
    const intNum = Number(intPart);
    const decZh = decPart
      .split("")
      .map((ch) => DIGITS_ZH[Number(ch)] ?? ch)
      .join("");
    for (const prefix of intToChinese(intNum)) {
      variants.add(`${prefix}点${decZh}`);
    }
    return Array.from(variants);
  }

  const num = Number(clean);
  if (Number.isInteger(num)) {
    for (const v of intToChinese(num)) variants.add(v);
  }
  return Array.from(variants);
}

interface KeyNumberToken {
  label: string;
  digits: string;
  isYear: boolean;
}

function extractKeyNumbers(en: string): KeyNumberToken[] {
  const tokens: KeyNumberToken[] = [];
  const seen = new Set<string>();

  const push = (label: string, digits: string, isYear: boolean) => {
    const key = `${digits}:${isYear ? "y" : "n"}`;
    if (seen.has(key)) return;
    seen.add(key);
    tokens.push({ label, digits, isYear });
  };

  for (const m of en.matchAll(/\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*%/g)) {
    push(m[0], m[1].replace(/,/g, ""), false);
  }
  for (const m of en.matchAll(/[$£€¥]\s*(\d+(?:,\d{3})*(?:\.\d+)?)/g)) {
    push(m[0], m[1].replace(/,/g, ""), false);
  }
  for (const m of en.matchAll(/\b(1\d{3}|20\d{2})s?\b/g)) {
    push(m[0], m[1], true);
  }

  return tokens;
}

function hasNumberInZh(zh: string, token: KeyNumberToken): boolean {
  const normalizedZh = zh.replace(/,/g, "");
  if (normalizedZh.includes(token.digits)) return true;
  const variants = numberToChineseVariants(token.digits, token.isYear);
  return variants.some((v) => normalizedZh.includes(v));
}

function extractPlaceholders(text: string, regex: RegExp): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(regex)) {
    found.push(m[1]);
  }
  return found.sort();
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function loadPaper(paperId: string, papersRoot: string): Paper {
  const filePath = path.join(papersRoot, paperId, "paper.json");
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

function inferUnitIdFromFilename(fileName: string, paperId: string): string | null {
  const prefix = `${paperId}.`;
  if (!fileName.startsWith(prefix) || !fileName.endsWith(".json")) return null;
  const middle = fileName.slice(prefix.length, -".json".length);
  return middle || null;
}

/**
 * Validates raw translation records against paper.json using all 6 quality gates.
 */
export function validateReadingTranslation(
  paper: Paper,
  rawData: {
    sentences: Record<string, unknown>;
    questions: Record<string, unknown>;
    wordBank: Record<string, Record<string, unknown>>;
    preErrors?: QualityIssue[];
  },
  updatedAt = todayDateString()
): {
  translation: PaperTranslationFile | null;
  issues: QualityIssue[];
  unitSummaries: UnitSummary[];
} {
  const issues: QualityIssue[] = [...(rawData.preErrors ?? [])];
  const reading = paper.parts.reading;
  const contentHash = computePaperContentHash(paper);

  if (!reading) {
    issues.push({
      severity: "ERROR",
      gate: "keyset",
      message: `Paper "${paper.id}" has no reading part`,
    });
    return { translation: null, issues, unitSummaries: [] };
  }

  const expectedSentenceIds = new Set<string>();
  const expectedQuestionMap = new Map<
    string,
    { unitId: string; hasPrompt: boolean; optionKeys: Set<string> }
  >();
  const expectedWordBankMap = new Map<string, Set<string>>();

  for (const unit of reading.units) {
    for (const para of unit.paragraphs) {
      for (const s of para.sentences) {
        expectedSentenceIds.add(s.id);
      }
    }
    for (const q of unit.questions) {
      const hasPrompt = Boolean(q.prompt?.trim());
      const optionKeys = new Set(
        (q.options ?? []).map((o) => o.key.trim().toUpperCase())
      );
      if (hasPrompt || optionKeys.size > 0) {
        expectedQuestionMap.set(q.id, {
          unitId: unit.id,
          hasPrompt,
          optionKeys,
        });
      }
    }
    if (unit.type === "banked_cloze") {
      expectedWordBankMap.set(
        unit.id,
        new Set(unit.wordBank.map((w) => w.key.trim().toUpperCase()))
      );
    }
  }

  // Gate 1: extra keys
  for (const sid of Object.keys(rawData.sentences)) {
    if (!expectedSentenceIds.has(sid)) {
      issues.push({
        severity: "ERROR",
        gate: "keyset",
        targetId: sid,
        message: `Unexpected sentence id "${sid}" not in paper reading units`,
      });
    }
  }
  for (const qid of Object.keys(rawData.questions)) {
    if (!expectedQuestionMap.has(qid)) {
      issues.push({
        severity: "ERROR",
        gate: "keyset",
        targetId: qid,
        message: `Unexpected question id "${qid}" in reading.questions`,
      });
    }
  }
  for (const unitId of Object.keys(rawData.wordBank)) {
    if (!expectedWordBankMap.has(unitId)) {
      issues.push({
        severity: "ERROR",
        gate: "keyset",
        unitId,
        message: `Unexpected wordBank unitId "${unitId}"`,
      });
    }
  }

  const checkZhContent = (
    zhVal: unknown,
    enVal: string | undefined,
    unitId: string,
    targetId: string,
    label: string
  ): string | null => {
    if (typeof zhVal !== "string" || !zhVal.trim()) {
      issues.push({
        severity: "ERROR",
        gate: "non_empty_no_leak",
        unitId,
        targetId,
        message: `${label} is empty or not a string`,
      });
      return null;
    }
    const zh = zhVal.trim();
    if (!CJK_RE.test(zh)) {
      issues.push({
        severity: "ERROR",
        gate: "non_empty_no_leak",
        unitId,
        targetId,
        message: `${label} contains no Chinese characters`,
        en: enVal,
        zh,
      });
    }
    if (enVal !== undefined && zh === enVal.trim()) {
      issues.push({
        severity: "ERROR",
        gate: "non_empty_no_leak",
        unitId,
        targetId,
        message: `${label} is identical to English original`,
        en: enVal,
        zh,
      });
    }
    if (LEAKAGE_RE.test(zh)) {
      issues.push({
        severity: "ERROR",
        gate: "non_empty_no_leak",
        unitId,
        targetId,
        message: `${label} contains prompt/format leakage`,
        en: enVal,
        zh,
      });
    }
    return zh;
  };

  const cleanSentences: Record<string, string> = {};
  const cleanQuestions: Record<string, TranslationQuestion> = {};
  const cleanWordBank: Record<string, Record<string, string>> = {};
  const unitSummaries: UnitSummary[] = [];

  for (const unit of reading.units) {
    const startIssueIdx = issues.length;
    let unitSentenceCount = 0;
    let unitQuestionCount = 0;
    let unitWordBankCount = 0;

    // Gate 4 state: duplicate Chinese translations within the same unit
    const seenZhInUnit = new Map<string, { id: string; en: string }>();

    for (const para of unit.paragraphs) {
      for (const s of para.sentences) {
        unitSentenceCount += 1;
        if (!(s.id in rawData.sentences)) {
          issues.push({
            severity: "ERROR",
            gate: "keyset",
            unitId: unit.id,
            targetId: s.id,
            message: `Missing sentence translation for "${s.id}"`,
          });
          continue;
        }

        const zh = checkZhContent(
          rawData.sentences[s.id],
          s.en,
          unit.id,
          s.id,
          `Sentence "${s.id}"`
        );
        if (!zh) continue;
        cleanSentences[s.id] = zh;

        // Gate 3: banked_cloze placeholder guard
        const expectedPlaceholders = extractPlaceholders(s.en, /\{\{(\d+)\}\}/g);
        const actualPlaceholders = extractPlaceholders(zh, /【(\d+)】/g);
        const rawLeftover = extractPlaceholders(zh, /\{\{(\d+)\}\}/g);
        if (
          rawLeftover.length > 0 ||
          !arraysEqual(expectedPlaceholders, actualPlaceholders)
        ) {
          issues.push({
            severity: "ERROR",
            gate: "placeholder_guard",
            unitId: unit.id,
            targetId: s.id,
            message: `Placeholder mismatch in "${s.id}": expected 【${expectedPlaceholders.join(",")}】, got 【${actualPlaceholders.join(",")}】${rawLeftover.length ? ` (raw {{${rawLeftover.join(",")}}} leaked)` : ""}`,
            en: s.en,
            zh,
          });
        }

        // Gate 4: intra-unit duplicate sentence translation
        const normEn = s.en.trim();
        const prev = seenZhInUnit.get(zh);
        if (prev && prev.en !== normEn) {
          issues.push({
            severity: "ERROR",
            gate: "duplicate_translation",
            unitId: unit.id,
            targetId: s.id,
            message: `Duplicate Chinese translation in unit "${unit.id}" between "${prev.id}" and "${s.id}"`,
            en: s.en,
            zh,
          });
        } else if (!prev) {
          seenZhInUnit.set(zh, { id: s.id, en: normEn });
        }

        // Gate 5: EN/ZH length ratio warning (sentences > 6 English words)
        const enWords = countWords(s.en);
        const zhChars = countCjkChars(zh);
        if (enWords > 6) {
          const ratio = zhChars / enWords;
          if (ratio < 0.7 || ratio > 4.5) {
            issues.push({
              severity: "WARN",
              gate: "length_ratio",
              unitId: unit.id,
              targetId: s.id,
              message: `Length ratio out of range for "${s.id}" (zhChars=${zhChars}, enWords=${enWords}, ratio=${ratio.toFixed(2)})`,
              en: s.en,
              zh,
            });
          }
        }

        // Gate 6: critical numbers / years / percentages / currency warning
        const keyNumbers = extractKeyNumbers(s.en);
        const missingNums = keyNumbers.filter((tok) => !hasNumberInZh(zh, tok));
        if (missingNums.length > 0) {
          issues.push({
            severity: "WARN",
            gate: "numeric_loss",
            unitId: unit.id,
            targetId: s.id,
            message: `Missing key number(s) [${missingNums.map((m) => m.label).join(", ")}] in "${s.id}"`,
            en: s.en,
            zh,
          });
        }
      }
    }

    // Questions in this unit
    for (const q of unit.questions) {
      const expectedMeta = expectedQuestionMap.get(q.id);
      if (!expectedMeta) continue;
      unitQuestionCount += 1;

      const rawQ = rawData.questions[q.id];
      if (!isPlainObject(rawQ)) {
        issues.push({
          severity: "ERROR",
          gate: "keyset",
          unitId: unit.id,
          targetId: q.id,
          message: `Missing question translation object for "${q.id}"`,
        });
        continue;
      }

      const outQ: TranslationQuestion = {};

      if (expectedMeta.hasPrompt) {
        if (!("promptZh" in rawQ)) {
          issues.push({
            severity: "ERROR",
            gate: "keyset",
            unitId: unit.id,
            targetId: q.id,
            message: `Question "${q.id}" missing promptZh`,
          });
        } else {
          const pZh = checkZhContent(
            rawQ.promptZh,
            q.prompt,
            unit.id,
            q.id,
            `Question "${q.id}".promptZh`
          );
          if (pZh) outQ.promptZh = pZh;
        }
      } else if (rawQ.promptZh !== undefined) {
        issues.push({
          severity: "ERROR",
          gate: "keyset",
          unitId: unit.id,
          targetId: q.id,
          message: `Question "${q.id}" has unexpected promptZh`,
        });
      }

      if (expectedMeta.optionKeys.size > 0) {
        if (!isPlainObject(rawQ.options)) {
          issues.push({
            severity: "ERROR",
            gate: "keyset",
            unitId: unit.id,
            targetId: q.id,
            message: `Question "${q.id}" missing options translations`,
          });
        } else {
          const rawOptsUpper = new Map<string, unknown>();
          for (const [k, v] of Object.entries(rawQ.options)) {
            rawOptsUpper.set(k.trim().toUpperCase(), v);
          }

          for (const optKey of rawOptsUpper.keys()) {
            if (!expectedMeta.optionKeys.has(optKey)) {
              issues.push({
                severity: "ERROR",
                gate: "keyset",
                unitId: unit.id,
                targetId: q.id,
                message: `Question "${q.id}" has unexpected option key "${optKey}"`,
              });
            }
          }

          const cleanOpts: Record<string, string> = {};
          for (const opt of q.options ?? []) {
            const key = opt.key.trim().toUpperCase();
            if (!rawOptsUpper.has(key)) {
              issues.push({
                severity: "ERROR",
                gate: "keyset",
                unitId: unit.id,
                targetId: q.id,
                message: `Question "${q.id}" missing option "${key}"`,
              });
              continue;
            }
            const optZh = checkZhContent(
              rawOptsUpper.get(key),
              opt.text,
              unit.id,
              `${q.id}.${key}`,
              `Question "${q.id}".options.${key}`
            );
            if (optZh) cleanOpts[key] = optZh;
          }
          if (Object.keys(cleanOpts).length > 0) {
            outQ.options = cleanOpts;
          }
        }
      } else if (rawQ.options !== undefined) {
        issues.push({
          severity: "ERROR",
          gate: "keyset",
          unitId: unit.id,
          targetId: q.id,
          message: `Question "${q.id}" has unexpected options`,
        });
      }

      cleanQuestions[q.id] = outQ;
    }

    // WordBank for banked_cloze
    if (unit.type === "banked_cloze") {
      unitWordBankCount = unit.wordBank.length;
      const rawBank = rawData.wordBank[unit.id];
      if (!rawBank) {
        issues.push({
          severity: "ERROR",
          gate: "keyset",
          unitId: unit.id,
          message: `Missing reading.wordBank["${unit.id}"]`,
        });
      } else {
        const expectedKeys = expectedWordBankMap.get(unit.id)!;
        const rawBankUpper = new Map<string, unknown>();
        for (const [k, v] of Object.entries(rawBank)) {
          rawBankUpper.set(k.trim().toUpperCase(), v);
        }

        for (const k of rawBankUpper.keys()) {
          if (!expectedKeys.has(k)) {
            issues.push({
              severity: "ERROR",
              gate: "keyset",
              unitId: unit.id,
              message: `wordBank["${unit.id}"] has unexpected key "${k}"`,
            });
          }
        }

        const cleanBank: Record<string, string> = {};
        for (const w of unit.wordBank) {
          const key = w.key.trim().toUpperCase();
          if (!rawBankUpper.has(key)) {
            issues.push({
              severity: "ERROR",
              gate: "keyset",
              unitId: unit.id,
              targetId: key,
              message: `wordBank["${unit.id}"] missing key "${key}"`,
            });
            continue;
          }
          const wZh = checkZhContent(
            rawBankUpper.get(key),
            w.text,
            unit.id,
            `wordBank.${key}`,
            `wordBank["${unit.id}"].${key}`
          );
          if (wZh) cleanBank[key] = wZh;
        }
        cleanWordBank[unit.id] = cleanBank;
      }
    }

    const unitIssues = issues.slice(startIssueIdx);
    unitSummaries.push({
      unitId: unit.id,
      unitType: unit.type,
      sentences: unitSentenceCount,
      questions: unitQuestionCount,
      wordBank: unitWordBankCount,
      errors: unitIssues.filter((i) => i.severity === "ERROR").length,
      warns: unitIssues.filter((i) => i.severity === "WARN").length,
    });
  }

  const candidate: PaperTranslationFile = {
    schemaVersion: 1,
    paperId: paper.id,
    contentHash,
    updatedAt,
    reading: {
      sentences: cleanSentences,
      questions: cleanQuestions,
      ...(Object.keys(cleanWordBank).length > 0 ? { wordBank: cleanWordBank } : {}),
    },
  };

  const schemaRes = PaperTranslationFileSchema.safeParse(candidate);
  if (!schemaRes.success) {
    for (const issue of schemaRes.error.issues) {
      issues.push({
        severity: "ERROR",
        gate: "schema",
        message: `Schema ${issue.path.join(".") || "(root)"}: ${issue.message}`,
      });
    }
    return { translation: null, issues, unitSummaries };
  }

  return { translation: schemaRes.data, issues, unitSummaries };
}

export function buildTranslationForPaper(
  paperId: string,
  options: BuildTranslationOptions = {}
): BuildTranslationResult {
  const papersRoot = options.papersRoot ?? DEFAULT_PAPERS_ROOT;
  const rawRoot = options.rawRoot ?? DEFAULT_RAW_ROOT;
  const outRoot = options.outRoot ?? DEFAULT_OUT_ROOT;
  const write = Boolean(options.write);
  const allowWarnings = Boolean(options.allowWarnings);
  const updatedAt = options.updatedAt ?? todayDateString();

  const paper = loadPaper(paperId, papersRoot);
  const contentHash = computePaperContentHash(paper);

  const rawFiles = fs.existsSync(rawRoot)
    ? fs
        .readdirSync(rawRoot)
        .filter((f) => f.startsWith(`${paperId}.`) && f.endsWith(".json"))
        .sort()
    : [];

  const preErrors: QualityIssue[] = [];
  const sentences: Record<string, unknown> = {};
  const questions: Record<string, unknown> = {};
  const wordBank: Record<string, Record<string, unknown>> = {};

  if (rawFiles.length === 0) {
    preErrors.push({
      severity: "ERROR",
      gate: "input",
      message: `No raw translation JSON files matching ${paperId}.*.json in ${rawRoot}`,
    });
  }

  for (const fileName of rawFiles) {
    const fullPath = path.join(rawRoot, fileName);
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(fullPath, "utf8").replace(/^\uFEFF/, ""));
    } catch (err) {
      preErrors.push({
        severity: "ERROR",
        gate: "input",
        message: `${fileName}: invalid JSON (${err instanceof Error ? err.message : String(err)})`,
      });
      continue;
    }

    if (!isPlainObject(parsed)) {
      preErrors.push({
        severity: "ERROR",
        gate: "input",
        message: `${fileName}: root value must be a JSON object`,
      });
      continue;
    }

    const declaredUnitId =
      typeof parsed.unitId === "string" && parsed.unitId.trim()
        ? parsed.unitId.trim()
        : inferUnitIdFromFilename(fileName, paperId);

    if (parsed.sentences !== undefined) {
      if (!isPlainObject(parsed.sentences)) {
        preErrors.push({
          severity: "ERROR",
          gate: "input",
          message: `${fileName}: "sentences" must be an object`,
        });
      } else {
        for (const [sid, zh] of Object.entries(parsed.sentences)) {
          if (sid in sentences) {
            preErrors.push({
              severity: "ERROR",
              gate: "keyset",
              targetId: sid,
              message: `${fileName}: duplicate sentence id "${sid}"`,
            });
          } else {
            sentences[sid] = zh;
          }
        }
      }
    }

    if (parsed.questions !== undefined) {
      if (!isPlainObject(parsed.questions)) {
        preErrors.push({
          severity: "ERROR",
          gate: "input",
          message: `${fileName}: "questions" must be an object`,
        });
      } else {
        for (const [qid, qObj] of Object.entries(parsed.questions)) {
          if (qid in questions) {
            preErrors.push({
              severity: "ERROR",
              gate: "keyset",
              targetId: qid,
              message: `${fileName}: duplicate question id "${qid}"`,
            });
          } else {
            questions[qid] = qObj;
          }
        }
      }
    }

    if (parsed.wordBank !== undefined) {
      if (!isPlainObject(parsed.wordBank)) {
        preErrors.push({
          severity: "ERROR",
          gate: "input",
          message: `${fileName}: "wordBank" must be an object`,
        });
      } else {
        const values = Object.values(parsed.wordBank);
        const isNested = values.some((v) => isPlainObject(v));
        if (isNested) {
          for (const [uId, bankObj] of Object.entries(parsed.wordBank)) {
            if (!isPlainObject(bankObj)) {
              preErrors.push({
                severity: "ERROR",
                gate: "input",
                unitId: uId,
                message: `${fileName}: wordBank["${uId}"] must be an object`,
              });
              continue;
            }
            if (uId in wordBank) {
              preErrors.push({
                severity: "ERROR",
                gate: "keyset",
                unitId: uId,
                message: `${fileName}: duplicate wordBank for unit "${uId}"`,
              });
            } else {
              wordBank[uId] = bankObj;
            }
          }
        } else if (declaredUnitId) {
          if (declaredUnitId in wordBank) {
            preErrors.push({
              severity: "ERROR",
              gate: "keyset",
              unitId: declaredUnitId,
              message: `${fileName}: duplicate wordBank for unit "${declaredUnitId}"`,
            });
          } else {
            wordBank[declaredUnitId] = parsed.wordBank;
          }
        } else {
          preErrors.push({
            severity: "ERROR",
            gate: "input",
            message: `${fileName}: cannot determine unitId for flat wordBank`,
          });
        }
      }
    }
  }

  const { translation, issues, unitSummaries } = validateReadingTranslation(
    paper,
    { sentences, questions, wordBank, preErrors },
    updatedAt
  );

  const errorCount = issues.filter((i) => i.severity === "ERROR").length;
  const warnCount = issues.filter((i) => i.severity === "WARN").length;

  let writtenPath: string | null = null;
  if (write && errorCount === 0 && translation) {
    fs.mkdirSync(outRoot, { recursive: true });
    writtenPath = path.join(outRoot, `${paperId}.json`);
    fs.writeFileSync(
      writtenPath,
      `${JSON.stringify(translation, null, 2)}\n`,
      "utf8"
    );
  }

  const exitCode =
    errorCount > 0 ? 1 : warnCount > 0 && !allowWarnings ? 2 : 0;

  return {
    paperId,
    contentHash,
    translation,
    issues,
    unitSummaries,
    errors: errorCount,
    warns: warnCount,
    writtenPath,
    exitCode,
  };
}

function main() {
  const args = process.argv.slice(2);
  const paperId = args.find((a) => !a.startsWith("--"));
  const write = args.includes("--write");
  const allowWarnings = args.includes("--allow-warnings");

  if (!paperId) {
    console.error(
      "usage: tsx scripts/build-translation.ts <paperId> [--write] [--allow-warnings]"
    );
    process.exit(2);
  }

  const res = buildTranslationForPaper(paperId, { write, allowWarnings });

  console.log(
    `[${res.paperId}] hash=${res.contentHash} ERROR=${res.errors} WARN=${res.warns}`
  );
  for (const u of res.unitSummaries) {
    console.log(
      `  unit=${u.unitId} (${u.unitType}) sentences=${u.sentences} questions=${u.questions} wordBank=${u.wordBank} ERROR=${u.errors} WARN=${u.warns}`
    );
  }

  const errorIssues = res.issues.filter((i) => i.severity === "ERROR");
  const warnIssues = res.issues.filter((i) => i.severity === "WARN");

  if (errorIssues.length > 0) {
    console.log(`\nERRORS (${errorIssues.length}):`);
    for (const issue of errorIssues) {
      console.log(`  [ERROR][${issue.gate}] ${issue.message}`);
    }
  }

  if (warnIssues.length > 0) {
    console.log(`\nWARNINGS (${warnIssues.length}):`);
    for (const issue of warnIssues) {
      console.log(`  [WARN][${issue.gate}] ${issue.message}`);
      if (issue.en) console.log(`    EN: ${issue.en}`);
      if (issue.zh) console.log(`    ZH: ${issue.zh}`);
    }
  }

  if (res.writtenPath) {
    console.log(`\nWritten ${path.relative(process.cwd(), res.writtenPath)}`);
  } else if (write) {
    console.log("\nNOT written (blocked by ERRORs above)");
  }

  if (res.errors === 0 && res.warns > 0 && !allowWarnings) {
    console.log(
      "Tip: review WARN items above or pass --allow-warnings to exit 0."
    );
  }

  process.exit(res.exitCode);
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main();
}
