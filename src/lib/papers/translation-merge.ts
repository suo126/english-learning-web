import type { PaperTranslationFile } from "./translations";

/**
 * Applies a paper's offline translation sidecar (content/translations/<paperId>.json)
 * onto the paper payload that the practice client renders.
 *
 * The sidecar is pinned to the paper's `contentHash`; callers must only pass a sidecar
 * whose hash has already been validated against the paper (see `resolveParsedTranslation`
 * / `readTranslationForPaperFromStore`). Matching is by id:
 *
 *   reading.sentences  -> paragraph sentence `zh`
 *   reading.questions  -> question `promptZh` and option `zh` (by option key)
 *   reading.wordBank   -> banked-cloze word bank entries `zh` (by unit id, then key)
 *   listening.*        -> same, on listening transcripts/questions
 *
 * Fields the sidecar does not cover are left untouched, so a partially translated paper
 * still renders the parts it has. Works for both the runtime `Paper` and the sanitized
 * `ClientPaper`, since both carry the same id keyed parts.
 */

type ZhSentence = { id: string; zh?: string };
type ZhOption = { key: string; zh?: string };
type ZhQuestion = { id: string; promptZh?: string; options?: ZhOption[] | null };
type ZhParagraph = { sentences: ZhSentence[] };
type ZhUnit = {
  id: string;
  transcript?: ZhParagraph[];
  paragraphs?: ZhParagraph[];
  questions?: ZhQuestion[];
  wordBank?: ZhOption[] | null;
};

interface MergeShape {
  parts: {
    listening?: { units: ZhUnit[] };
    reading?: { units: ZhUnit[] };
  };
}

function mergeSentences(
  paragraphs: ZhParagraph[] | undefined,
  translations: Record<string, string> | undefined
): ZhParagraph[] | undefined {
  if (!paragraphs || !translations) return paragraphs;
  let changed = false;
  const next = paragraphs.map((paragraph) => {
    let paraChanged = false;
    const sentences = paragraph.sentences.map((sentence) => {
      const zh = translations[sentence.id];
      if (!zh || sentence.zh === zh) return sentence;
      paraChanged = true;
      return { ...sentence, zh };
    });
    if (!paraChanged) return paragraph;
    changed = true;
    return { ...paragraph, sentences };
  });
  return changed ? next : paragraphs;
}

function mergeQuestions(
  questions: ZhQuestion[] | undefined,
  translations: Record<string, { promptZh?: string; options?: Record<string, string> }> | undefined
): ZhQuestion[] | undefined {
  if (!questions || !translations) return questions;
  let changed = false;
  const next = questions.map((question) => {
    const entry = translations[question.id];
    if (!entry) return question;
    let qChanged = false;
    let promptZh = question.promptZh;
    if (entry.promptZh && entry.promptZh !== promptZh) {
      promptZh = entry.promptZh;
      qChanged = true;
    }
    let options = question.options ?? null;
    if (entry.options && options) {
      let optChanged = false;
      const mergedOptions = options.map((option) => {
        const zh = entry.options?.[option.key] ?? entry.options?.[option.key.toUpperCase()];
        if (!zh || option.zh === zh) return option;
        optChanged = true;
        return { ...option, zh };
      });
      if (optChanged) {
        options = mergedOptions;
        qChanged = true;
      }
    }
    if (!qChanged) return question;
    changed = true;
    return { ...question, promptZh, options };
  });
  return changed ? next : questions;
}

function mergeWordBank(
  wordBank: ZhOption[] | null | undefined,
  translations: Record<string, string> | undefined
): ZhOption[] | null | undefined {
  if (!wordBank || !translations) return wordBank;
  let changed = false;
  const next = wordBank.map((word) => {
    const zh = translations[word.key] ?? translations[word.key.toUpperCase()];
    if (!zh || word.zh === zh) return word;
    changed = true;
    return { ...word, zh };
  });
  return changed ? next : wordBank;
}

function mergeUnits(
  units: ZhUnit[] | undefined,
  sentenceTranslations: Record<string, string> | undefined,
  questionTranslations:
    | Record<string, { promptZh?: string; options?: Record<string, string> }>
    | undefined,
  wordBankTranslations?: Record<string, Record<string, string>>
): ZhUnit[] | undefined {
  if (!units) return units;
  let changed = false;
  const next = units.map((unit) => {
    const transcript = mergeSentences(unit.transcript, sentenceTranslations);
    const paragraphs = mergeSentences(unit.paragraphs, sentenceTranslations);
    const questions = mergeQuestions(unit.questions, questionTranslations);
    const wordBank = mergeWordBank(unit.wordBank, wordBankTranslations?.[unit.id]);
    if (
      transcript === unit.transcript &&
      paragraphs === unit.paragraphs &&
      questions === unit.questions &&
      wordBank === unit.wordBank
    ) {
      return unit;
    }
    changed = true;
    return { ...unit, transcript, paragraphs, questions, wordBank };
  });
  return changed ? next : units;
}

export function mergeTranslationIntoPaper<T>(paper: T, translation: PaperTranslationFile): T {
  const target = paper as unknown as MergeShape;
  const parts = target.parts;

  const reading = parts.reading
    ? {
        ...parts.reading,
        units: mergeUnits(
          parts.reading.units,
          translation.reading.sentences,
          translation.reading.questions,
          translation.reading.wordBank
        ) as ZhUnit[],
      }
    : parts.reading;

  const listening = parts.listening
    ? {
        ...parts.listening,
        units: mergeUnits(
          parts.listening.units,
          translation.listening?.sentences,
          translation.listening?.questions
        ) as ZhUnit[],
      }
    : parts.listening;

  if (reading === parts.reading && listening === parts.listening) {
    return paper;
  }

  return { ...(paper as object), parts: { ...parts, reading, listening } } as T;
}
