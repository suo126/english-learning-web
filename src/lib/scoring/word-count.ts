/**
 * Shared English word counting for CET-4 subjective scoring and the writing UI.
 *
 * A word is a run of ASCII letters, optionally joined by an internal
 * apostrophe or hyphen (`don't`, `well-known`, `teachers'`). Standalone
 * numbers and CJK characters are deliberately excluded so a Chinese draft is
 * not credited with English words and `2024` is not counted as one.
 */
const ENGLISH_WORD_RE = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;

/** Returns the English words in `text`, preserving their original spelling. */
export function extractEnglishWords(text: string): string[] {
  if (!text) return [];
  const matches = text.match(ENGLISH_WORD_RE);
  if (!matches) return [];
  // Fold typographic apostrophes/dashes so lexical-diversity comparisons treat
  // `don’t` and `don't` as the same word.
  return matches.map((word) =>
    word.replace(/[’]/g, "'").replace(/[‐‑‒–—−]/g, "-")
  );
}

/** Counts English words in `text` using the shared CET-4 definition. */
export function countEnglishWords(text: string): number {
  return extractEnglishWords(text).length;
}
