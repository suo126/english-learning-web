export type ReadingTheme = "paper" | "sage" | "dark";
export type ReadingFontSize = "sm" | "md" | "lg";
export type ReadingLineHeight = "compact" | "normal" | "relaxed";

export interface ReadingPreferences {
  theme: ReadingTheme;
  fontSize: ReadingFontSize;
  lineHeight: ReadingLineHeight;
}

export const READING_PREFS_STORAGE_KEY = "cet4-reading-prefs:v1";

export const DEFAULT_READING_PREFS: ReadingPreferences = {
  theme: "paper",
  fontSize: "md",
  lineHeight: "normal",
};

export function isValidTheme(v: unknown): v is ReadingTheme {
  return v === "paper" || v === "sage" || v === "dark";
}

export function isValidFontSize(v: unknown): v is ReadingFontSize {
  return v === "sm" || v === "md" || v === "lg";
}

export function isValidLineHeight(v: unknown): v is ReadingLineHeight {
  return v === "compact" || v === "normal" || v === "relaxed";
}

export function readReadingPreferences(): ReadingPreferences {
  if (typeof window === "undefined") return DEFAULT_READING_PREFS;
  try {
    const raw = window.localStorage.getItem(READING_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_READING_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReadingPreferences>;
    return {
      theme: isValidTheme(parsed.theme) ? parsed.theme : "paper",
      fontSize: isValidFontSize(parsed.fontSize) ? parsed.fontSize : "md",
      lineHeight: isValidLineHeight(parsed.lineHeight)
        ? parsed.lineHeight
        : "normal",
    };
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

export const THEME_CHROME_COLORS: Record<ReadingTheme, string> = {
  paper: "#faf8f3",
  sage: "#eef4ed",
  dark: "#15171a",
};

export function applyReadingPreferences(prefs: ReadingPreferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.dataset.readingSize = prefs.fontSize;
  root.dataset.readingLeading = prefs.lineHeight;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute("content", THEME_CHROME_COLORS[prefs.theme]);
  }
}

export function saveReadingPreferences(prefs: ReadingPreferences): void {
  applyReadingPreferences(prefs);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      READING_PREFS_STORAGE_KEY,
      JSON.stringify(prefs)
    );
  } catch {
    // ignore storage quota errors
  }
}
