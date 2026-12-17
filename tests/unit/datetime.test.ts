import { describe, expect, it } from "vitest";
import {
  formatKarachiDate,
  formatKarachiDateTime,
  karachiWallTimeToUtc,
  karachiYmd,
} from "@/lib/datetime";
import { resolvePresetDates } from "@/features/reports/schema";

describe("Karachi timestamps", () => {
  it("formats a UTC instant in Asia/Karachi", () => {
    const instant = new Date("2026-10-30T13:30:00.000Z");
    expect(formatKarachiDateTime(instant)).toBe("30 Oct 2026, 6:30 PM");
    expect(formatKarachiDate(instant)).toBe("30 Oct 2026");
  });

  it("maps Karachi wall time to UTC+5", () => {
    const midnight = karachiWallTimeToUtc(2026, 12, 1, 0, 0, 0, 0);
    expect(midnight.toISOString()).toBe("2026-11-30T19:00:00.000Z");
    expect(karachiYmd(midnight)).toEqual({ year: 2026, month: 12, day: 1 });
  });

  it("resolves custom report presets on Karachi civil days", () => {
    const { startDate, endDate } = resolvePresetDates(
      "custom",
      "2026-03-01",
      "2026-03-31",
    );
    expect(startDate.toISOString()).toBe("2026-02-28T19:00:00.000Z");
    expect(endDate.toISOString()).toBe("2026-03-31T18:59:59.999Z");
  });
});
