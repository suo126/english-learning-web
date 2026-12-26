export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DEFAULT_LAB_TIMEZONE = "Asia/Shanghai";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isValidCalendarDate(dateKey: string): boolean {
  if (!ISO_DATE_RE.test(dateKey)) return false;
  const [y, m, d] = dateKey.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Formats a Date as `YYYY-MM-DD` in the given IANA timeZone, or the runtime's
 * local timezone when `timeZone` is omitted.
 */
export function formatDateKeyInTimeZone(
  date: Date = new Date(),
  timeZone?: string
): string {
  try {
    const formatted = new Intl.DateTimeFormat("en-CA", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
    if (ISO_DATE_RE.test(formatted)) return formatted;
  } catch {
    // Fallback below if runtime lacks IANA timezone data
  }

  if (timeZone === DEFAULT_LAB_TIMEZONE) {
    // Asia/Shanghai is fixed UTC+8 with no DST
    const shanghai = new Date(date.getTime() + 8 * 60 * 60 * 1000);
    return `${shanghai.getUTCFullYear()}-${pad2(shanghai.getUTCMonth() + 1)}-${pad2(shanghai.getUTCDate())}`;
  }

  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getLocalTodayKey(now: Date = new Date()): string {
  return formatDateKeyInTimeZone(now);
}

export function getServerTodayKey(now: Date = new Date()): string {
  return formatDateKeyInTimeZone(now, DEFAULT_LAB_TIMEZONE);
}

/**
 * Accepts a strict `YYYY-MM-DD` override (validated as a real calendar date),
 * falling back to the server default timezone (`Asia/Shanghai`) date.
 */
export function resolveLabDateKey(
  raw?: string | null,
  fallbackNow: Date = new Date()
): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (isValidCalendarDate(trimmed)) return trimmed;
  }
  return getServerTodayKey(fallbackNow);
}

/**
 * Converts an ISO timestamp string to a `YYYY-MM-DD` date key in the requested
 * timezone (or browser local timezone when omitted).
 */
export function getDateKeyFromIso(
  iso: string | null | undefined,
  timeZone?: string
): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return formatDateKeyInTimeZone(new Date(ms), timeZone);
}

export function isIsoOnDateKey(
  iso: string | null | undefined,
  dateKey: string,
  timeZone?: string
): boolean {
  if (!iso || !ISO_DATE_RE.test(dateKey)) return false;
  return getDateKeyFromIso(iso, timeZone) === dateKey;
}
