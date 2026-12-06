import { describe, it, expect } from "vitest";
import {
  computeCycleForStartDate,
  getCyclePaceStats,
  getDefaultCalendarCycle,
  resolveActiveCycle,
  toLocalDateKey,
} from "./budgetCycle";

describe("budgetCycle", () => {
  it("builds default calendar cycle for a month", () => {
    const cycle = getDefaultCalendarCycle(new Date(2026, 11, 6)); // Dec 6, 2026
    expect(cycle).toEqual({
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      isCustom: false,
    });
  });

  it("extends cycle to the last day of next month when started on the 27th", () => {
    const cycle = computeCycleForStartDate("2026-11-27");
    expect(cycle).toEqual({
      startDate: "2026-11-27",
      endDate: "2026-12-31",
      isCustom: true,
    });
  });

  it("handles year rollover when started on Dec 27", () => {
    const cycle = computeCycleForStartDate("2026-12-27");
    expect(cycle).toEqual({
      startDate: "2026-12-27",
      endDate: "2027-01-31",
      isCustom: true,
    });
  });

  it("ends on the same month's last day when started early in the month", () => {
    const cycle = computeCycleForStartDate("2026-12-06");
    expect(cycle).toEqual({
      startDate: "2026-12-06",
      endDate: "2026-12-31",
      isCustom: true,
    });
  });

  it("calculates remaining days to end of next month for a 27th start", () => {
    const cycle = computeCycleForStartDate("2026-11-27"); // Nov 27 -> Dec 31
    // On Nov 27: 4 days in Nov + 31 days in Dec = 35 days
    expect(getCyclePaceStats(cycle, new Date(2026, 10, 27))).toEqual({
      daysLeft: 35,
      daysPassed: 1,
      totalDays: 35,
    });
    // On Dec 6: Dec 6..31 = 26 days left, Nov 27..Dec 6 = 10 days passed
    expect(getCyclePaceStats(cycle, new Date(2026, 11, 6))).toEqual({
      daysLeft: 26,
      daysPassed: 10,
      totalDays: 35,
    });
  });

  it("auto-refreshes to the new calendar month once a custom cycle expires", () => {
    const stored = computeCycleForStartDate("2026-11-27"); // ends 2026-12-31
    // Still active on Dec 31
    expect(resolveActiveCycle(stored, new Date(2026, 11, 31))).toEqual(stored);
    // Expired on Jan 1 -> refreshes to Jan 1 - Jan 31
    expect(resolveActiveCycle(stored, new Date(2027, 0, 1))).toEqual({
      startDate: "2027-01-01",
      endDate: "2027-01-31",
      isCustom: false,
    });
  });

  it("preserves YYYY-MM-DD strings without timezone shifting", () => {
    expect(toLocalDateKey("2026-11-27")).toBe("2026-11-27");
  });
});
