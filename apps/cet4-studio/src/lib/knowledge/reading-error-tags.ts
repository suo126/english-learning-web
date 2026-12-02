export const READING_ERROR_TAGS = [
  "原词诱饵",
  "时间/主体错位",
  "因果倒置",
  "空壳主语指代错",
  "正负极性误读",
  "长难句谓语抓错",
] as const;

export type ReadingErrorTag = (typeof READING_ERROR_TAGS)[number];

export function parseErrorTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
    return result;
  } catch {
    return [];
  }
}

export function serializeErrorTags(tags: string[]): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      clean.push(trimmed);
    }
  }
  return JSON.stringify(clean);
}
