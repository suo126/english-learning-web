import { inArray } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { dictCache } from "@/lib/db/schema";
import { findOfflineGloss } from "./offline-glossary";

export interface DictDefinition {
  en: string;
  example?: string;
}

export interface DictMeaningGroup {
  partOfSpeech: string;
  definitions: DictDefinition[];
}

export type DictLookupStatus = "ok" | "not-found" | "upstream-error";

export interface DictLookupResult {
  word: string;
  /** The clicked token with its original capitalization/punctuation preserved. */
  originalWord?: string;
  /** Heuristic flag: the token looks like a proper noun or acronym. */
  properNoun?: boolean;
  phonetic: string;
  audioUrl: string;
  zhSummary: string;
  meanings: DictMeaningGroup[];
  source: string;
  fromCache: boolean;
  status: DictLookupStatus;
  /** Base form that actually produced the entry, when the clicked word was inflected. */
  matchedWord?: string;
  /** True when the Chinese gloss came from the bundled offline glossary. */
  offlineFallback?: boolean;
}

const HAS_CJK = /[㐀-鿿]/;
const MAX_CANDIDATES = 5;
const MAX_GLOSS_TARGETS = 3;

/**
 * Capitalized words that are overwhelmingly sentence-initial function words or
 * common nouns. A single leading capital is ambiguous without sentence
 * position, so these are not treated as proper nouns.
 */
const COMMON_CAPITALIZED_WORDS = new Set([
  "a",
  "an",
  "the",
  "this",
  "that",
  "these",
  "those",
  "it",
  "he",
  "she",
  "they",
  "we",
  "you",
  "i",
  "his",
  "her",
  "its",
  "their",
  "our",
  "my",
  "your",
  "in",
  "on",
  "at",
  "for",
  "with",
  "by",
  "from",
  "as",
  "to",
  "of",
  "about",
  "after",
  "before",
  "during",
  "however",
  "although",
  "though",
  "when",
  "while",
  "if",
  "because",
  "since",
  "so",
  "but",
  "and",
  "or",
  "there",
  "here",
  "many",
  "most",
  "some",
  "all",
  "both",
  "each",
  "every",
  "such",
  "what",
  "which",
  "who",
  "whom",
  "whose",
  "why",
  "how",
  "where",
  "first",
  "second",
  "third",
  "finally",
  "moreover",
  "therefore",
  "thus",
  "also",
  "then",
  "now",
  "today",
  "recently",
  "according",
  "research",
  "studies",
  "students",
  "people",
  "experts",
  "scientists",
  "parents",
  "teachers",
  "children",
  "young",
  "old",
  "more",
  "less",
  "fewer",
  "better",
  "worse",
  "new",
  "one",
  "two",
  "three",
  "four",
  "five",
  "not",
  "no",
  "yes",
  "do",
  "does",
  "did",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "can",
  "could",
  "may",
  "might",
  "must",
  "should",
  "would",
  "will",
  "shall",
]);

/**
 * Normalizes a clicked token: typographic apostrophes/dashes are folded to
 * ASCII, surrounding quotes/punctuation are stripped. Keeping the internal
 * apostrophe matters: `student’s` and `student's` must normalize to the same
 * key, otherwise the dictionary lookup misses every possessive in the papers.
 */
const VALID_NORMALIZED_WORD_RE = /^[a-z](?:[a-z' -]{0,46}[a-z])?$/;

export function normalizeWord(raw: string): string {
  const cleaned = raw
    .slice(0, 128)
    .replace(/[’‘`´]/g, "'")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/^[^a-z]+/, "")
    .replace(/[^a-z]+$/, "");
  if (!cleaned || cleaned.length > 48 || !VALID_NORMALIZED_WORD_RE.test(cleaned)) {
    return "";
  }
  return cleaned;
}

const PHRASE_RE = /^[a-z][a-z'-]*(?: [a-z][a-z'-]*){1,3}$/;

export function isLookupPhrase(normalized: string): boolean {
  return (
    normalized.includes(" ") &&
    normalized.length >= 4 &&
    normalized.length <= 48 &&
    PHRASE_RE.test(normalized)
  );
}

/**
 * Best-effort proper-noun detection used only to decide whether a machine
 * translation is trustworthy. It deliberately errs toward treating ambiguous
 * sentence-initial capitals as ordinary words (see the suffix/common-word
 * exclusions); acronyms, internal capitals, and Title Case phrases are clear.
 */
export function isLikelyProperNoun(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const words = trimmed.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? [];
  if (words.length === 0) return false;

  if (words.length > 1) {
    // New York / Lao Zi / Central Park: every word is capitalized.
    return words.every((part) => /^[A-Z]/.test(part));
  }

  const letters = words[0];
  if (!letters) return false;
  // ChatGPT / iPhone / McDonald's
  if (/[a-z][A-Z]/.test(letters)) return true;
  // CET / AI / NASA
  if (letters.length >= 2 && letters === letters.toUpperCase()) return true;

  if (/^[A-Z]/.test(trimmed)) {
    const lower = letters.toLowerCase();
    if (COMMON_CAPITALIZED_WORDS.has(lower)) return false;
    // Inflected/common forms are far more likely to be sentence-initial
    // ordinary words than proper nouns.
    if (/(?:s|ed|ing|ly)$/.test(lower)) return false;
    return true;
  }

  return false;
}

function isDoubledConsonant(stem: string): boolean {
  if (stem.length < 3) return false;
  const last = stem[stem.length - 1];
  const prev = stem[stem.length - 2];
  return last === prev && /[b-df-hj-np-tv-z]/.test(last);
}

/**
 * Produces lookup candidates for an inflected token, most specific first:
 * `student's` → `student`, `studies` → `study`, `stopped` → `stop`.
 * This keeps the popover working for the possessive/plural forms that appear
 * everywhere in the reading passages.
 */
export function wordCandidates(word: string): string[] {
  const candidates: string[] = [];
  const add = (candidate: string) => {
    if (
      candidate.length < 2 ||
      candidate.length > 64 ||
      !/^[a-z][a-z'-]*$/.test(candidate) ||
      candidates.includes(candidate) ||
      candidates.length >= MAX_CANDIDATES
    ) {
      return;
    }
    candidates.push(candidate);
  };

  add(word);

  let base = word;
  // Possessive / trailing apostrophe: student's, students', teachers'
  if (base.endsWith("'s")) {
    base = base.slice(0, -2);
    add(base);
  } else if (base.endsWith("s'")) {
    base = base.slice(0, -1);
    add(base);
  } else if (base.endsWith("'")) {
    base = base.slice(0, -1);
    add(base);
  }

  // Plural / third-person singular
  if (base.endsWith("ies") && base.length > 4) add(`${base.slice(0, -3)}y`);
  if (base.endsWith("ves")) {
    add(`${base.slice(0, -3)}f`);
    add(`${base.slice(0, -3)}fe`);
  }
  if (base.endsWith("es")) add(base.slice(0, -2));
  if (base.endsWith("s") && !base.endsWith("ss")) add(base.slice(0, -1));

  // Past tense
  if (base.endsWith("ied") && base.length > 4) add(`${base.slice(0, -3)}y`);
  if (base.endsWith("ed")) {
    const stem = base.slice(0, -2);
    add(`${stem}e`);
    add(stem);
    if (isDoubledConsonant(stem)) add(stem.slice(0, -1));
  }

  // Gerund / present participle
  if (base.endsWith("ing")) {
    const stem = base.slice(0, -3);
    add(`${stem}e`);
    add(stem);
    if (isDoubledConsonant(stem)) add(stem.slice(0, -1));
  }

  // Comparative / superlative
  if (base.endsWith("ier")) add(`${base.slice(0, -3)}y`);
  if (base.endsWith("iest")) add(`${base.slice(0, -4)}y`);
  if (base.endsWith("er")) {
    add(base.slice(0, -2));
    add(base.slice(0, -1));
  }
  if (base.endsWith("est")) {
    add(base.slice(0, -3));
    add(base.slice(0, -2));
  }

  // Adverb
  if (base.endsWith("ly")) add(base.slice(0, -2));

  return candidates;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
  } finally {
    clearTimeout(timer);
  }
}

function cleanGloss(text: string | undefined): string {
  if (!text) return "";
  const cleaned = text
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .replace(/[；;]\s*$/, "")
    .trim();
  // Only accept a Chinese gloss that actually contains Chinese characters.
  if (!cleaned || !HAS_CJK.test(cleaned)) return "";
  return cleaned.slice(0, 120);
}

interface GlossOutcome {
  text: string;
  unavailable: boolean;
}

/**
 * Youdao's dictionary suggestion API is reachable from the Workers runtime and
 * returns a quality Chinese explanation (e.g. "n. 学生；学者"); only an exact
 * headword match is accepted so fuzzy suggestions never leak into the popover.
 */
async function fetchYoudaoGloss(word: string): Promise<GlossOutcome> {
  try {
    const res = await fetchWithTimeout(
      `https://dict.youdao.com/suggest?num=5&ver=3.0&doctype=json&cache=false&le=en&q=${encodeURIComponent(word)}`,
      3000
    );
    if (!res.ok) return { text: "", unavailable: true };
    const json = (await res.json()) as {
      data?: { entries?: Array<{ entry?: string; explain?: string }> };
    };
    const entries = json.data?.entries ?? [];
    const exact = entries.find(
      (entry) =>
        typeof entry.entry === "string" &&
        entry.entry.trim().toLowerCase() === word
    );
    return { text: cleanGloss(exact?.explain), unavailable: false };
  } catch {
    return { text: "", unavailable: true };
  }
}

function isAcceptableMyMemoryGloss(word: string, text: string): boolean {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return false;
  const zhChars = cleaned.match(/[㐀-鿿]/g) ?? [];
  if (zhChars.length === 0) return false;
  // Sentence-length output and sentence punctuation are translation noise, not
  // a dictionary gloss.
  if (cleaned.length > 24) return false;
  if (/[。！？!?]/.test(cleaned)) return false;
  const lettersOnly = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  // An echo of the English headword is not a translation.
  if (lettersOnly(cleaned) === lettersOnly(word)) return false;
  // A one-character gloss for a long English word is usually a fragment.
  if (zhChars.length === 1 && word.replace(/[^A-Za-z]/g, "").length > 3) {
    return false;
  }
  return true;
}

async function fetchMyMemoryGloss(word: string): Promise<GlossOutcome> {
  try {
    const res = await fetchWithTimeout(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|zh-CN`,
      3000
    );
    if (!res.ok) return { text: "", unavailable: true };
    const json = (await res.json()) as {
      responseStatus?: number | string;
      quotaFinished?: boolean;
      responseData?: { translatedText?: string };
    };
    const text = json.responseData?.translatedText?.trim() ?? "";
    if (
      json.quotaFinished === true ||
      (json.responseStatus !== undefined && Number(json.responseStatus) !== 200) ||
      /MYMEMORY WARNING/i.test(text)
    ) {
      return { text: "", unavailable: true };
    }
    if (!isAcceptableMyMemoryGloss(word, text)) {
      // A definitive "no usable gloss" rather than a service failure: the
      // popover should honestly say the word is not covered, not that the
      // dictionary is offline.
      return { text: "", unavailable: false };
    }
    return { text: cleanGloss(text), unavailable: false };
  } catch {
    return { text: "", unavailable: true };
  }
}

interface FreeDictEntry {
  word?: string;
  phonetic?: string;
  phonetics?: Array<{ text?: string; audio?: string }>;
  meanings?: Array<{
    partOfSpeech?: string;
    definitions?: Array<{ definition?: string; example?: string }>;
  }>;
}

interface ExternalDictOutcome {
  data: {
    phonetic: string;
    audioUrl: string;
    meanings: DictMeaningGroup[];
  } | null;
  unavailable: boolean;
}

async function fetchExternalDict(word: string): Promise<ExternalDictOutcome> {
  try {
    const res = await fetchWithTimeout(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      3500
    );
    // 404 is a definitive "no entry"; everything else means the service failed.
    if (res.status === 404) return { data: null, unavailable: false };
    if (!res.ok) return { data: null, unavailable: true };
    const entries = (await res.json()) as FreeDictEntry[];
    if (!Array.isArray(entries) || entries.length === 0) {
      return { data: null, unavailable: false };
    }

    const first = entries[0];
    const phonetic =
      first.phonetic || first.phonetics?.find((p) => p.text)?.text || "";
    const audioUrl =
      first.phonetics?.find((p) => p.audio && p.audio.startsWith("http"))
        ?.audio || "";

    const meanings: DictMeaningGroup[] = [];
    for (const m of first.meanings ?? []) {
      if (!m.partOfSpeech || !m.definitions?.length) continue;
      meanings.push({
        partOfSpeech: m.partOfSpeech,
        definitions: m.definitions.slice(0, 3).map((d) => ({
          en: d.definition ?? "",
          example: d.example,
        })),
      });
    }

    if (meanings.length === 0) return { data: null, unavailable: false };
    return { data: { phonetic, audioUrl, meanings }, unavailable: false };
  } catch {
    return { data: null, unavailable: true };
  }
}

interface CachedRowLike {
  word: string;
  phonetic: string;
  audioUrl: string;
  zhSummary: string;
  meaningsJson: string;
  source: string;
}

function resultFromCache(
  row: CachedRowLike,
  word: string,
  originalWord: string,
  properNoun: boolean
): DictLookupResult {
  let meanings: DictMeaningGroup[] = [];
  try {
    meanings = JSON.parse(row.meaningsJson) as DictMeaningGroup[];
  } catch {
    meanings = [];
  }
  return {
    word,
    originalWord,
    ...(properNoun ? { properNoun: true } : {}),
    phonetic: row.phonetic,
    audioUrl: row.audioUrl,
    zhSummary: row.zhSummary,
    meanings,
    source: row.source,
    fromCache: true,
    status: "ok",
    ...(row.word !== word ? { matchedWord: row.word } : {}),
  };
}

function isUsableCacheRow(row: CachedRowLike): boolean {
  if (!HAS_CJK.test(row.zhSummary)) return false;
  const sources = row.source.split("+");
  if (sources.includes("mymemory") || sources.includes("mymemory-v2")) {
    // Legacy machine-translation-only rows (including the earlier `mymemory`
    // and `mymemory-v2` formats) are not trusted. A row is only usable when a
    // dictionary entry, Youdao gloss, or the bundled glossary anchors it.
    return (
      sources.includes("dictionaryapi") ||
      sources.includes("youdao") ||
      sources.includes("offline-glossary")
    );
  }
  return true;
}

/**
 * Looks a word up through the local cache, then dictionaryapi.dev (English
 * definitions) plus Youdao/MyMemory (Chinese gloss), and finally the bundled
 * offline glossary. External/DB failures never throw: they degrade to a
 * partial result with a status the API can surface to the popover.
 */
export async function lookupWord(
  rawWord: string
): Promise<DictLookupResult | null> {
  const word = normalizeWord(rawWord);
  if (!word) return null;

  const originalWord = rawWord.trim().slice(0, 128);
  const properNoun = isLikelyProperNoun(rawWord);
  const candidates = wordCandidates(word);

  if (candidates.length === 0) {
    // Support 2–4 word English phrases (e.g. "account for", "take advantage of")
    // via dict_cache -> Youdao -> MyMemory.
    if (isLookupPhrase(word)) {
      let phraseDb: Awaited<ReturnType<typeof ensureDbReady>> | null = null;
      try {
        phraseDb = await ensureDbReady();
      } catch {
        phraseDb = null;
      }

      if (phraseDb) {
        try {
          const cached = await phraseDb
            .select()
            .from(dictCache)
            .where(inArray(dictCache.word, [word]))
            .limit(1);
          if (cached[0] && HAS_CJK.test(cached[0].zhSummary)) {
            return resultFromCache(cached[0], word, originalWord, properNoun);
          }
        } catch {
          // ignore cache read error
        }
      }

      const youdao = await fetchYoudaoGloss(word);
      let phraseZh = youdao.text;
      let phraseSource = phraseZh ? "youdao" : "";
      let phraseUnavailable = youdao.unavailable;

      if (!phraseZh) {
        const mm = await fetchMyMemoryGloss(word);
        if (mm.text) {
          phraseZh = mm.text;
          phraseSource = "mymemory-phrase";
        } else if (mm.unavailable) {
          phraseUnavailable = true;
        }
      }

      const phraseStatus: DictLookupStatus = phraseZh
        ? "ok"
        : phraseUnavailable
          ? "upstream-error"
          : "not-found";

      if (phraseStatus === "ok" && phraseDb) {
        try {
          await phraseDb
            .insert(dictCache)
            .values({
              word,
              phonetic: "",
              audioUrl: "",
              zhSummary: phraseZh,
              meaningsJson: "[]",
              source: phraseSource,
              fetchedAt: new Date().toISOString(),
            })
            .onConflictDoUpdate({
              target: dictCache.word,
              set: {
                zhSummary: phraseZh,
                source: phraseSource,
                fetchedAt: new Date().toISOString(),
              },
            });
        } catch {
          // ignore cache write error
        }
      }

      return {
        word,
        originalWord,
        ...(properNoun ? { properNoun: true } : {}),
        phonetic: "",
        audioUrl: "",
        zhSummary: phraseZh,
        meanings: [],
        source: phraseSource || "offline-miss",
        fromCache: false,
        status: phraseStatus,
      };
    }

    // Single letters and non-English tokens have no dictionary candidate.
    return {
      word,
      originalWord,
      ...(properNoun ? { properNoun: true } : {}),
      phonetic: "",
      audioUrl: "",
      zhSummary: "",
      meanings: [],
      source: "offline-miss",
      fromCache: false,
      status: "not-found",
    };
  }

  // The cache is an optimization only: a missing/unreachable database must not
  // take word lookup down with it.
  let db: Awaited<ReturnType<typeof ensureDbReady>> | null = null;
  try {
    db = await ensureDbReady();
  } catch (err) {
    console.error("[dict] cache unavailable:", err);
  }

  if (db) {
    try {
      const cached = await db
        .select()
        .from(dictCache)
        .where(inArray(dictCache.word, candidates))
        .limit(MAX_CANDIDATES);
      const ordered = [
        ...cached.filter((row) => row.word === word),
        ...cached.filter((row) => row.word !== word),
      ];
      const hit = ordered.find(isUsableCacheRow);
      if (hit) return resultFromCache(hit, word, originalWord, properNoun);
    } catch (err) {
      console.error("[dict] cache read failed:", err);
    }
  }

  // Kick off Chinese gloss lookups for the clicked word and its likely base
  // forms in parallel with the (usually fast 404) dictionary attempts.
  const glossTargets = candidates.slice(0, MAX_GLOSS_TARGETS);
  const youdaoPromise = Promise.all(glossTargets.map(fetchYoudaoGloss));

  let dictData: ExternalDictOutcome["data"] = null;
  let matchedWord = word;
  let dictUnavailable = false;

  for (const candidate of candidates) {
    const outcome = await fetchExternalDict(candidate);
    if (outcome.data) {
      dictData = outcome.data;
      matchedWord = candidate;
      break;
    }
    if (outcome.unavailable) dictUnavailable = true;
  }

  const youdaoResults = await youdaoPromise;
  let zhSummary = "";
  let glossSource: "youdao" | "mymemory" | "offline-glossary" | "" = "";
  let glossUnavailable = false;
  for (const outcome of youdaoResults) {
    if (outcome.text) {
      zhSummary = outcome.text;
      glossSource = "youdao";
      break;
    }
    if (outcome.unavailable) glossUnavailable = true;
  }

  if (!zhSummary && dictData && !properNoun) {
    // MyMemory is only used to supplement a word that dictionaryapi already
    // confirmed, and never for likely proper nouns/acronyms. This keeps
    // machine-translation noise out of the popover and the cache.
    for (const target of glossTargets.slice(0, 2)) {
      const outcome = await fetchMyMemoryGloss(target);
      if (outcome.text) {
        zhSummary = outcome.text;
        glossSource = "mymemory";
        break;
      }
      if (outcome.unavailable) glossUnavailable = true;
    }
  }

  let offlineFallback = false;
  const offline = findOfflineGloss([
    ...(dictData ? [matchedWord] : []),
    ...candidates,
  ]);
  if (!zhSummary && offline) {
    zhSummary = offline.entry.pos
      ? `${offline.entry.pos} ${offline.entry.zh}`
      : offline.entry.zh;
    glossSource = "offline-glossary";
    offlineFallback = true;
  }

  let status: DictLookupStatus;
  if (dictData || zhSummary) {
    status = "ok";
  } else if (dictUnavailable || glossUnavailable) {
    status = "upstream-error";
  } else {
    status = "not-found";
  }

  const sources: string[] = [];
  if (dictData) sources.push("dictionaryapi");
  // Tag MyMemory rows so the next lookup does not discard them as legacy
  // entries, while old plain "mymemory" cache rows stay invalidated.
  if (glossSource) {
    sources.push(glossSource === "mymemory" ? "mymemory-v2" : glossSource);
  }

  const result: DictLookupResult = {
    word,
    originalWord,
    ...(properNoun ? { properNoun: true } : {}),
    phonetic: dictData?.phonetic ?? "",
    audioUrl: dictData?.audioUrl ?? "",
    zhSummary,
    meanings: dictData?.meanings ?? [],
    source: sources.length > 0 ? sources.join("+") : "offline-miss",
    fromCache: false,
    status,
    ...(matchedWord !== word ? { matchedWord } : {}),
    ...(offlineFallback ? { offlineFallback: true } : {}),
  };

  const myMemoryOnly = glossSource === "mymemory" && !dictData;
  if (status === "ok" && db && !myMemoryOnly) {
    try {
      await db
        .insert(dictCache)
        .values({
          word: result.word,
          phonetic: result.phonetic,
          audioUrl: result.audioUrl,
          zhSummary: result.zhSummary,
          meaningsJson: JSON.stringify(result.meanings),
          source: result.source,
          fetchedAt: new Date().toISOString(),
        })
        .onConflictDoUpdate({
          target: dictCache.word,
          set: {
            phonetic: result.phonetic,
            audioUrl: result.audioUrl,
            zhSummary: result.zhSummary,
            meaningsJson: JSON.stringify(result.meanings),
            source: result.source,
            fetchedAt: new Date().toISOString(),
          },
        });
    } catch (err) {
      console.error("[dict] cache write failed:", err);
    }
  }

  return result;
}
