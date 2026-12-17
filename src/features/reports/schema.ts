import { z } from "zod";
import { karachiWallTimeToUtc, karachiYmd, lastDayOfMonth } from "@/lib/datetime";

export const reportPresets = [
  "this_month",
  "last_month",
  "this_quarter",
  "this_year",
  "custom",
  "all",
] as const;

export type ReportPreset = (typeof reportPresets)[number];

export const reportFiltersSchema = z.object({
  preset: z.enum(reportPresets).catch("this_month").default("this_month"),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  floorId: z.string().optional(),
  categoryId: z.string().optional(),
  blockId: z.string().optional(),
  status: z.string().optional(),
  quickFilter: z.enum(["all", "due_this_week", "due_this_month", "overdue"]).optional(),
  clientId: z.string().optional(),
  unitId: z.string().optional(),
  q: z.string().optional(),
});

export type ReportFilters = z.infer<typeof reportFiltersSchema>;

function startOfKarachiDay(year: number, month: number, day: number): Date {
  return karachiWallTimeToUtc(year, month, day, 0, 0, 0, 0);
}

function endOfKarachiDay(year: number, month: number, day: number): Date {
  return karachiWallTimeToUtc(year, month, day, 23, 59, 59, 999);
}

function parseIsoDate(
  value: string,
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/**
 * Resolves standard date presets into concrete startDate and endDate instants
 * for Asia/Karachi civil days (not the server local timezone).
 */
export function resolvePresetDates(
  preset: ReportPreset = "this_month",
  customStart?: string,
  customEnd?: string,
): { startDate: Date; endDate: Date } {
  const { year: y, month: m } = karachiYmd();

  if (preset === "custom" && customStart && customEnd) {
    const s = parseIsoDate(customStart);
    const e = parseIsoDate(customEnd);
    if (s && e) {
      return {
        startDate: startOfKarachiDay(s.year, s.month, s.day),
        endDate: endOfKarachiDay(e.year, e.month, e.day),
      };
    }
  }

  switch (preset) {
    case "last_month": {
      const month = m === 1 ? 12 : m - 1;
      const year = m === 1 ? y - 1 : y;
      return {
        startDate: startOfKarachiDay(year, month, 1),
        endDate: endOfKarachiDay(year, month, lastDayOfMonth(year, month)),
      };
    }
    case "this_quarter": {
      const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
      const qEndMonth = qStartMonth + 2;
      return {
        startDate: startOfKarachiDay(y, qStartMonth, 1),
        endDate: endOfKarachiDay(y, qEndMonth, lastDayOfMonth(y, qEndMonth)),
      };
    }
    case "this_year": {
      return {
        startDate: startOfKarachiDay(y, 1, 1),
        endDate: endOfKarachiDay(y, 12, 31),
      };
    }
    case "all": {
      return {
        startDate: startOfKarachiDay(2020, 1, 1),
        endDate: endOfKarachiDay(y + 5, 12, 31),
      };
    }
    case "this_month":
    default: {
      return {
        startDate: startOfKarachiDay(y, m, 1),
        endDate: endOfKarachiDay(y, m, lastDayOfMonth(y, m)),
      };
    }
  }
}

export function formatDateToIso(d: Date): string {
  const { year, month, day } = karachiYmd(d);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
