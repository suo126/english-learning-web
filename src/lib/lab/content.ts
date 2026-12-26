import { findOfflineGloss } from "@/lib/dict/offline-glossary";
import { normalizeWord, wordCandidates } from "@/lib/dict/service";
import { resolveLabDateKey } from "@/lib/lab/date";
import {
  resolvePaperAudio,
  type PaperAudioRuntimeStatus,
} from "@/lib/papers/audio";
import { getCachedPaperContentHash, loadPaperById } from "@/lib/papers/loader";
import {
  getManifestEntryById,
  listVisibleManifestEntries,
} from "@/lib/papers/manifest";
import { mergeTranslationIntoPaper } from "@/lib/papers/translation-merge";
import { readTranslationForPaperFromStore } from "@/lib/papers/translation-store";
import type { PaperManifestEntry } from "@/lib/papers/types";
import type { Paper } from "@/lib/schema/paper";

const SAFE_ID_RE = /^[a-z0-9-]+$/;

const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "against",
  "almost",
  "already",
  "always",
  "another",
  "around",
  "because",
  "before",
  "being",
  "between",
  "could",
  "during",
  "every",
  "first",
  "found",
  "going",
  "great",
  "having",
  "however",
  "might",
  "never",
  "other",
  "people",
  "really",
  "right",
  "should",
  "since",
  "small",
  "something",
  "still",
  "their",
  "there",
  "these",
  "thing",
  "things",
  "think",
  "those",
  "three",
  "through",
  "today",
  "under",
  "until",
  "using",
  "where",
  "which",
  "while",
  "without",
  "woman",
  "women",
  "world",
  "would",
  "years",
  "young",
  "question",
  "questions",
  "report",
  "conversation",
  "passage",
  "news",
  "according",
  "following",
]);

export interface LabWordCandidate {
  word: string;
  meaning: string;
}

export interface LabWarmupItem {
  id: string;
  paperId: string;
  paperTitle: string;
  unitId: string;
  unitTitle: string;
  sectionLabel: string;
  sentenceId: string;
  speaker?: string;
  en: string;
  zh: string;
  startMs: number;
  endMs: number;
  durationSec: number;
  audioStatus: PaperAudioRuntimeStatus;
  audioUrl: string | null;
  targetWord: string;
  targetMeaning: string;
  cloze: {
    before: string;
    answer: string;
    after: string;
    hint: string;
  };
  candidateWords: LabWordCandidate[];
  shadowing: {
    chunkedText: string;
    liaisons: string[];
    paceSec: number;
    tip: string;
  };
}

export interface LabReadingClauseHint {
  marker: string;
  role: string;
}

export interface LabReadingLongSentence {
  id: string;
  paperId: string;
  paperTitle: string;
  unitId: string;
  unitTitle: string;
  sectionLabel: string;
  sentenceId: string;
  en: string;
  zh: string;
  wordCount: number;
  clauseHints: LabReadingClauseHint[];
  keyExpressions: LabWordCandidate[];
}

export interface LabPaperOption {
  id: string;
  title: string;
  year: number;
  month: number;
  hasAudio: boolean;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function lookupOfflineMeaning(rawWord: string): string {
  const norm = normalizeWord(rawWord);
  if (!norm) return "";
  const hit = findOfflineGloss(wordCandidates(norm));
  if (!hit) return "";
  return hit.entry.pos ? `${hit.entry.pos} ${hit.entry.zh}` : hit.entry.zh;
}

function extractKeyWords(sentenceEn: string, maxWords = 5): LabWordCandidate[] {
  const matches = Array.from(
    sentenceEn.matchAll(/\b([A-Za-z][A-Za-z'-]{3,20})\b/g)
  );
  const scored: Array<{
    word: string;
    lower: string;
    meaning: string;
    score: number;
    index: number;
  }> = [];
  const seen = new Set<string>();

  for (const m of matches) {
    const raw = m[1];
    const index = m.index ?? 0;
    if (!/^[A-Za-z]+(?:-[A-Za-z]+)?$/.test(raw)) continue;
    const lower = raw.toLowerCase();
    if (lower.length < 5 || STOP_WORDS.has(lower) || seen.has(lower)) continue;
    // Skip likely mid-sentence proper nouns
    if (index > 0 && /^[A-Z]/.test(raw)) continue;
    seen.add(lower);

    const meaning = lookupOfflineMeaning(raw);
    let score = Math.min(raw.length, 13);
    if (meaning) score += 6; // Prefer high-value CET-4 words with instant offline gloss
    if (raw.includes("-")) score += 2;
    if (/(tion|ment|tive|able|ible|ence|ance|ize|ise|ify|ous|ful|less)$/i.test(raw)) {
      score += 2;
    }

    scored.push({ word: raw, lower, meaning, score, index });
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, maxWords).map(({ word, meaning }) => ({ word, meaning }));
}

function buildCloze(sentenceEn: string, targetWord: string): LabWarmupItem["cloze"] {
  const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\b${escaped}\\b`, "i");
  const match = re.exec(sentenceEn);
  if (!match || match.index === undefined) {
    return {
      before: sentenceEn,
      answer: targetWord,
      after: "",
      hint: `${targetWord.slice(0, 1)}${"_".repeat(Math.max(1, targetWord.length - 1))} (${targetWord.length})`,
    };
  }
  const answer = match[0];
  const before = sentenceEn.slice(0, match.index);
  const after = sentenceEn.slice(match.index + answer.length);
  const hint =
    answer.length <= 3
      ? `${answer[0]}__ (${answer.length})`
      : `${answer[0]}${"_".repeat(Math.max(1, answer.length - 2))}${answer[answer.length - 1]} (${answer.length} 字母)`;

  return { before, answer, after, hint };
}

function buildShadowingMeta(
  sentenceEn: string,
  durationSec: number
): LabWarmupItem["shadowing"] {
  // Insert breath/pause slashes after punctuation and common clause boundaries
  const chunkedText = sentenceEn
    .replace(/([,;:])(\s+)/g, "$1 / ")
    .replace(
      /\s+(when|which|that|because|while|although|though|before|after|where|unless|whereas|but|and yet|so that)\s+/gi,
      " / $1 "
    )
    .replace(/\s+\/\s+\/\s+/g, " / ")
    .trim();

  // Detect natural consonant-to-vowel liaisons within the same breath clause (never across commas/periods)
  const liaisons: string[] = [];
  const liaisonSeen = new Set<string>();
  const clauses = sentenceEn.split(/[,;:.!?—–]+/);
  for (const clause of clauses) {
    const clauseWords = clause.match(/[A-Za-z']+/g) ?? [];
    for (let i = 0; i < clauseWords.length - 1; i += 1) {
      const w1 = clauseWords[i];
      const w2 = clauseWords[i + 1];
      if (
        /[bcdfghjklmnpqrstvwxyz]$/i.test(w1) &&
        /^[aeiou]/i.test(w2) &&
        w1.length >= 2 &&
        w2.length >= 2
      ) {
        const pair = `${w1} ‿ ${w2}`;
        const key = `${w1}_${w2}`.toLowerCase();
        if (!liaisonSeen.has(key)) {
          liaisonSeen.add(key);
          liaisons.push(pair);
        }
      }
      if (liaisons.length >= 4) break;
    }
    if (liaisons.length >= 4) break;
  }

  const words = sentenceEn.match(/[A-Za-z']+/g) ?? [];

  const paceSec = Math.max(1.5, Math.round(durationSec * 10) / 10);
  const wordCount = words.length;
  const wpm = durationSec > 0 ? Math.round((wordCount / durationSec) * 60) : 140;
  const tip =
    wpm >= 165
      ? `语速偏快（约 ${wpm} WPM）：先用 0.75× 踩准 “/” 意群停顿，再拉回 1.0× 贴着原声同步开口。`
      : `标准真题语速（约 ${wpm} WPM）：盯着 “/” 切意群换气，功能词弱读，重读实词。`;

  return { chunkedText, liaisons, paceSec, tip };
}

/**
 * Resolves playable audio for a paper in /lab, respecting the AUDIO_ENABLED kill-switch
 * and falling back to the build-time manifest's CDN audio URL when local dev omits AUDIO_BASE_URL.
 */
export function resolveLabPaperAudio(paperId: string): {
  status: PaperAudioRuntimeStatus;
  audioUrl: string | null;
} {
  const runtime = resolvePaperAudio(paperId);
  if (runtime.status === "disabled") {
    return { status: "disabled", audioUrl: null };
  }
  if (runtime.status === "ok" && runtime.audioUrl) {
    return { status: "ok", audioUrl: runtime.audioUrl };
  }
  const entry = getManifestEntryById(paperId);
  if (entry?.audio?.status === "ok" && entry.audio.url) {
    return { status: "ok", audioUrl: entry.audio.url };
  }
  return { status: "missing", audioUrl: null };
}

function listAudioManifestPapers(): PaperManifestEntry[] {
  const all = listVisibleManifestEntries();
  const realAudio = all.filter(
    (p) =>
      p.id !== "sample-cet4" &&
      p.counts.listeningUnits > 0 &&
      resolveLabPaperAudio(p.id).status === "ok"
  );
  if (realAudio.length > 0) return realAudio;
  return all.filter(
    (p) =>
      p.counts.listeningUnits > 0 &&
      resolveLabPaperAudio(p.id).status === "ok"
  );
}

export function listLabPaperOptions(): {
  audioPapers: LabPaperOption[];
  readingPapers: LabPaperOption[];
} {
  const all = listVisibleManifestEntries();
  const audioPapers = listAudioManifestPapers().map((p) => ({
    id: p.id,
    title: p.title,
    year: p.year,
    month: p.month,
    hasAudio: true,
  }));
  const readingPapers = all
    .filter((p) => p.counts.readingUnits > 0)
    .map((p) => ({
      id: p.id,
      title: p.title,
      year: p.year,
      month: p.month,
      hasAudio: p.hasAudio,
    }));
  return { audioPapers, readingPapers };
}

async function loadPaperWithTranslations(paperId: string): Promise<Paper | null> {
  const paper = await loadPaperById(paperId);
  if (!paper) return null;
  try {
    const hash = getCachedPaperContentHash(paperId, paper);
    const tr = await readTranslationForPaperFromStore(paperId, hash);
    if (tr.status === "ok") {
      return mergeTranslationIntoPaper(paper, tr.translation);
    }
  } catch {
    // Non-fatal: continue with paper inline text
  }
  return paper;
}

/**
 * Curates 3 authentic timed listening sentences for the "Atomic Habits 2-Minute Warm-Up".
 * Loads only 1-2 papers per request via R2/local store to remain fast on Cloudflare Workers.
 */
export async function getLabWarmupSession(options: {
  dateKey?: string;
  seed?: number;
  paperId?: string | null;
  count?: number;
}): Promise<{
  dateKey: string;
  seed: number;
  selectedPaperId: string | null;
  items: LabWarmupItem[];
  audioPapers: LabPaperOption[];
}> {
  const dateKey = resolveLabDateKey(options.dateKey);
  const seed = Number.isFinite(options.seed) ? Math.max(0, Math.floor(options.seed!)) : 0;
  const targetCount = Math.min(5, Math.max(1, options.count ?? 3));

  const audioEntries = listAudioManifestPapers();
  const audioPapers: LabPaperOption[] = audioEntries.map((p) => ({
    id: p.id,
    title: p.title,
    year: p.year,
    month: p.month,
    hasAudio: true,
  }));

  if (audioEntries.length === 0) {
    return {
      dateKey,
      seed,
      selectedPaperId: null,
      items: [],
      audioPapers: [],
    };
  }

  let requestedPaperId: string | null = null;
  if (options.paperId && SAFE_ID_RE.test(options.paperId)) {
    if (audioEntries.some((p) => p.id === options.paperId)) {
      requestedPaperId = options.paperId;
    }
  }

  const baseHash = hashString(`${dateKey}:warmup:${seed}`);
  const paperIdsToLoad: string[] = [];
  if (requestedPaperId) {
    paperIdsToLoad.push(requestedPaperId);
  } else {
    const firstIdx = baseHash % audioEntries.length;
    paperIdsToLoad.push(audioEntries[firstIdx].id);
    if (audioEntries.length > 1) {
      const secondIdx = (firstIdx + 1 + ((baseHash >>> 5) % (audioEntries.length - 1))) % audioEntries.length;
      paperIdsToLoad.push(audioEntries[secondIdx].id);
    }
  }

  const candidates: Array<{ item: LabWarmupItem; unitKey: string; rank: number }> = [];

  for (const pid of paperIdsToLoad) {
    const paper = await loadPaperWithTranslations(pid);
    if (!paper?.parts.listening) continue;
    const resolvedAudio = resolveLabPaperAudio(pid);

    for (const unit of paper.parts.listening.units) {
      for (const para of unit.transcript) {
        for (const s of para.sentences) {
          if (
            typeof s.startMs !== "number" ||
            typeof s.endMs !== "number" ||
            s.endMs <= s.startMs
          ) {
            continue;
          }
          const durationMs = s.endMs - s.startMs;
          if (durationMs < 2400 || durationMs > 15000) continue;

          const wordCount = (s.en.match(/[A-Za-z]+/g) ?? []).length;
          if (wordCount < 9 || wordCount > 34) continue;

          // Avoid meta-prompts like "Question 1:"
          if (/^Question\s+\d+/i.test(s.en.trim())) continue;

          const candidateWords = extractKeyWords(s.en, 5);
          if (candidateWords.length === 0) continue;

          const primary = candidateWords[0];
          const durationSec = Math.round((durationMs / 1000) * 10) / 10;
          const rank =
            (hashString(`${dateKey}:${seed}:${pid}:${s.id}`) % 1000) +
            (primary.meaning ? 300 : 0) +
            (wordCount >= 12 && wordCount <= 24 ? 150 : 0);

          candidates.push({
            unitKey: `${pid}:${unit.id}`,
            rank,
            item: {
              id: `${pid}:${s.id}`,
              paperId: pid,
              paperTitle: paper.title,
              unitId: unit.id,
              unitTitle: unit.title,
              sectionLabel: unit.sectionLabel,
              sentenceId: s.id,
              speaker: s.speaker,
              en: s.en,
              zh: s.zh ?? "",
              startMs: s.startMs,
              endMs: s.endMs,
              durationSec,
              audioStatus: resolvedAudio.status,
              audioUrl: resolvedAudio.audioUrl,
              targetWord: primary.word,
              targetMeaning: primary.meaning,
              cloze: buildCloze(s.en, primary.word),
              candidateWords,
              shadowing: buildShadowingMeta(s.en, durationSec),
            },
          });
        }
      }
    }
  }

  candidates.sort((a, b) => b.rank - a.rank);

  // Pick diverse units first so the 3 warm-up clips cover different listening scenes
  const chosen: LabWarmupItem[] = [];
  const usedUnits = new Set<string>();
  const usedWords = new Set<string>();

  for (const cand of candidates) {
    if (chosen.length >= targetCount) break;
    const wordKey = cand.item.targetWord.toLowerCase();
    if (usedUnits.has(cand.unitKey) || usedWords.has(wordKey)) continue;
    usedUnits.add(cand.unitKey);
    usedWords.add(wordKey);
    chosen.push(cand.item);
  }

  // Fallback fill if fewer than targetCount distinct units
  if (chosen.length < targetCount) {
    const usedIds = new Set(chosen.map((c) => c.id));
    for (const cand of candidates) {
      if (chosen.length >= targetCount) break;
      if (usedIds.has(cand.item.id)) continue;
      usedIds.add(cand.item.id);
      chosen.push(cand.item);
    }
  }

  return {
    dateKey,
    seed,
    selectedPaperId: requestedPaperId,
    items: chosen,
    audioPapers,
  };
}

// ---------------------------------------------------------------------------
// Experimental Reading Long & Complex Sentence Deconstructor
// ---------------------------------------------------------------------------

const CLAUSE_PATTERNS: Array<{ pattern: RegExp; marker: string; role: string }> = [
  { pattern: /\b(which|who|whom|whose)\b/i, marker: "which / who", role: "定语从句（修饰先行词）" },
  { pattern: /\bthat\s+[a-z]+\s+[a-z]+/i, marker: "that ...", role: "宾语/定语/同位语从句" },
  { pattern: /\b(although|though|even though|whereas|while)\b/i, marker: "although / while", role: "让步或对比从句" },
  { pattern: /\b(because|since|as long as|given that)\b/i, marker: "because / since", role: "原因或前提条件" },
  { pattern: /\b(when|whenever|before|after|until|once)\b/i, marker: "when / after / once", role: "时间状语从句" },
  { pattern: /\b(if|unless|whether)\b/i, marker: "if / unless / whether", role: "条件或选择从句" },
  { pattern: /—|–|\s--\s|:/, marker: "— / :", role: "破折号或冒号（补充解释核心观点）" },
  { pattern: /,\s*[a-z]+ing\b/i, marker: ", V-ing", role: "现在分词伴随/结果状语" },
  { pattern: /;\s*/, marker: ";", role: "分号并列两个完整分句" },
];

function detectClauseHints(sentenceEn: string): LabReadingClauseHint[] {
  const hints: LabReadingClauseHint[] = [];
  for (const rule of CLAUSE_PATTERNS) {
    if (rule.pattern.test(sentenceEn)) {
      hints.push({ marker: rule.marker, role: rule.role });
    }
    if (hints.length >= 4) break;
  }
  if (hints.length === 0) {
    hints.push({ marker: "SVO 主干", role: "先锁定主语与谓语核心动词，再剥离修饰语" });
  }
  return hints;
}

/**
 * Picks 5 rich long & complex sentences from real CET-4 reading passages, paired
 * with verified sentence-level Chinese translations from content/translations/<id>.json.
 */
export async function getLabReadingLongSentences(options: {
  paperId?: string | null;
  dateKey?: string | null;
  seed?: number;
  count?: number;
}): Promise<{
  dateKey: string;
  seed: number;
  selectedPaperId: string;
  selectedPaperTitle: string;
  items: LabReadingLongSentence[];
  readingPapers: LabPaperOption[];
}> {
  const dateKey = resolveLabDateKey(options.dateKey);
  const seed = Number.isFinite(options.seed) ? Math.max(0, Math.floor(options.seed!)) : 0;
  const targetCount = Math.min(8, Math.max(1, options.count ?? 5));
  const { readingPapers } = listLabPaperOptions();

  if (readingPapers.length === 0) {
    return {
      dateKey,
      seed,
      selectedPaperId: "",
      selectedPaperTitle: "",
      items: [],
      readingPapers: [],
    };
  }

  let selectedPaper = readingPapers[0];
  if (options.paperId && SAFE_ID_RE.test(options.paperId)) {
    const found = readingPapers.find((p) => p.id === options.paperId);
    if (found) selectedPaper = found;
  } else {
    const nonSample = readingPapers.filter((p) => p.id !== "sample-cet4");
    const pool = nonSample.length > 0 ? nonSample : readingPapers;
    const idx = hashString(`reading:${seed}:${dateKey}`) % pool.length;
    selectedPaper = pool[idx];
  }

  const paper = await loadPaperWithTranslations(selectedPaper.id);
  if (!paper?.parts.reading) {
    return {
      dateKey,
      seed,
      selectedPaperId: selectedPaper.id,
      selectedPaperTitle: selectedPaper.title,
      items: [],
      readingPapers,
    };
  }

  const pool: Array<{ item: LabReadingLongSentence; score: number }> = [];

  for (const unit of paper.parts.reading.units) {
    // Skip banked cloze passages because they contain numbered blank placeholders
    if (unit.type === "banked_cloze") continue;
    for (const para of unit.paragraphs) {
      for (const s of para.sentences) {
        if (/_{2,}|【\d+】|\[\d+\]/.test(s.en)) continue;
        const wordCount = (s.en.match(/[A-Za-z]+/g) ?? []).length;
        if (wordCount < 20 || wordCount > 60) continue;

        const clauseHints = detectClauseHints(s.en);
        const keyExpressions = extractKeyWords(s.en, 5);
        if (keyExpressions.length === 0) continue;

        const complexityScore =
          clauseHints.length * 120 +
          (s.zh ? 350 : 0) +
          (wordCount >= 24 && wordCount <= 44 ? 200 : 80) +
          (hashString(`long:${seed}:${paper.id}:${s.id}`) % 250);

        pool.push({
          score: complexityScore,
          item: {
            id: `${paper.id}:${s.id}`,
            paperId: paper.id,
            paperTitle: paper.title,
            unitId: unit.id,
            unitTitle: unit.title,
            sectionLabel: unit.sectionLabel,
            sentenceId: s.id,
            en: s.en,
            zh: s.zh ?? "",
            wordCount,
            clauseHints,
            keyExpressions,
          },
        });
      }
    }
  }

  pool.sort((a, b) => b.score - a.score);
  const items = pool.slice(0, targetCount).map((entry) => entry.item);

  return {
    dateKey,
    seed,
    selectedPaperId: paper.id,
    selectedPaperTitle: paper.title,
    items,
    readingPapers,
  };
}
