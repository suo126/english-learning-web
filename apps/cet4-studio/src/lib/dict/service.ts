import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/lib/db";
import { dictCache } from "@/lib/db/schema";

export interface DictDefinition {
  en: string;
  example?: string;
}

export interface DictMeaningGroup {
  partOfSpeech: string;
  definitions: DictDefinition[];
}

export interface DictLookupResult {
  word: string;
  phonetic: string;
  audioUrl: string;
  zhSummary: string;
  meanings: DictMeaningGroup[];
  source: string;
  fromCache: boolean;
}

export function normalizeWord(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[^a-z]+|[^a-z'-]+$/g, "");
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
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

async function fetchChineseGloss(word: string): Promise<string> {
  try {
    const res = await fetchWithTimeout(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|zh-CN`,
      3000
    );
    if (!res.ok) return "";
    const json = (await res.json()) as {
      responseData?: { translatedText?: string };
    };
    const text = json.responseData?.translatedText?.trim() ?? "";
    if (!text || text.toLowerCase() === word.toLowerCase()) return "";
    return text;
  } catch {
    return "";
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

async function fetchExternalDict(word: string): Promise<{
  phonetic: string;
  audioUrl: string;
  meanings: DictMeaningGroup[];
} | null> {
  try {
    const res = await fetchWithTimeout(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      4500
    );
    if (!res.ok) return null;
    const entries = (await res.json()) as FreeDictEntry[];
    if (!Array.isArray(entries) || entries.length === 0) return null;

    const first = entries[0];
    const phonetic =
      first.phonetic ||
      first.phonetics?.find((p) => p.text)?.text ||
      "";
    const audioUrl =
      first.phonetics?.find((p) => p.audio && p.audio.startsWith("http"))?.audio ||
      "";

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

    return { phonetic, audioUrl, meanings };
  } catch {
    return null;
  }
}

export async function lookupWord(rawWord: string): Promise<DictLookupResult | null> {
  const word = normalizeWord(rawWord);
  if (!word) return null;

  const db = await ensureDbReady();

  // 1. SQLite cache hit (instant offline lookup)
  const cached = await db
    .select()
    .from(dictCache)
    .where(eq(dictCache.word, word))
    .limit(1);

  if (cached.length > 0) {
    const row = cached[0];
    let meanings: DictMeaningGroup[] = [];
    try {
      meanings = JSON.parse(row.meaningsJson) as DictMeaningGroup[];
    } catch {
      meanings = [];
    }
    return {
      word: row.word,
      phonetic: row.phonetic,
      audioUrl: row.audioUrl,
      zhSummary: row.zhSummary,
      meanings,
      source: row.source,
      fromCache: true,
    };
  }

  // 2. Fetch external free dictionary API + concise Chinese gloss in parallel
  const [dictData, zhSummary] = await Promise.all([
    fetchExternalDict(word),
    fetchChineseGloss(word),
  ]);

  if (!dictData && !zhSummary) {
    return {
      word,
      phonetic: "",
      audioUrl: "",
      zhSummary: "",
      meanings: [],
      source: "offline-miss",
      fromCache: false,
    };
  }

  const result: DictLookupResult = {
    word,
    phonetic: dictData?.phonetic ?? "",
    audioUrl: dictData?.audioUrl ?? "",
    zhSummary,
    meanings: dictData?.meanings ?? [],
    source: dictData ? "dictionaryapi" : "mymemory",
    fromCache: false,
  };

  // 3. Persist to SQLite dict_cache so next lookup works fully offline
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

  return result;
}
