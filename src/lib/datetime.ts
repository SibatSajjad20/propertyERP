export const KARACHI_TZ = "Asia/Karachi";
const KARACHI = KARACHI_TZ;
/** Pakistan does not observe DST. */
const KARACHI_OFFSET_HOURS = 5;

function part(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string {
  return parts.find((item) => item.type === type)?.value ?? "";
}

export function formatKarachiDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: KARACHI,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);

  const dayPeriod = part(parts, "dayPeriod").replaceAll(".", "").toUpperCase();
  return `${part(parts, "day")} ${part(parts, "month")} ${part(parts, "year")}, ${part(parts, "hour")}:${part(parts, "minute")} ${dayPeriod}`;
}

export function formatKarachiDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: KARACHI,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function toKarachiDayStamp(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [year, month, day] = value.trim().split("-").map(Number);
    return Date.UTC(year!, month! - 1, day!);
  }
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: KARACHI,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = Number(part(parts, "year"));
  const month = Number(part(parts, "month"));
  const day = Number(part(parts, "day"));
  if (!year || !month || !day) return null;
  return Date.UTC(year, month - 1, day);
}

/**
 * Returns true if the due date's calendar day (in Asia/Karachi) is strictly
 * before the reference date's calendar day.
 */
export function isDueDatePassed(
  dueDate: Date | string | null | undefined,
  asOfDate: Date = new Date(),
): boolean {
  const dueStamp = toKarachiDayStamp(dueDate);
  const asOfStamp = toKarachiDayStamp(asOfDate);
  if (dueStamp === null || asOfStamp === null) return false;
  return dueStamp < asOfStamp;
}

export function karachiYmd(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: KARACHI,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return {
    year: Number(part(parts, "year")),
    month: Number(part(parts, "month")),
    day: Number(part(parts, "day")),
  };
}

/** Instant for a civil datetime in Asia/Karachi (UTC+5, no DST). */
export function karachiWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
): Date {
  return new Date(
    Date.UTC(year, month - 1, day, hour - KARACHI_OFFSET_HOURS, minute, second, ms),
  );
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
