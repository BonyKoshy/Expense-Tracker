export interface BudgetCycle {
  startDate: string; // YYYY-MM-DD (local)
  endDate: string; // YYYY-MM-DD (local)
  isCustom: boolean;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

/**
 * Converts a Date or ISO date string into a local YYYY-MM-DD key.
 * Date-only strings (YYYY-MM-DD) are returned as-is to avoid UTC-to-local shifts.
 */
export function toLocalDateKey(input: Date | string): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    return "";
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function getLastDayOfMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

/**
 * Computes a budget cycle starting on `startDateStr` (YYYY-MM-DD).
 * If the cycle starts on day 20 or later (e.g. salary arriving on the 27th),
 * the cycle runs through the last day of the NEXT calendar month.
 * Otherwise it runs through the last day of the start date's calendar month.
 */
export function computeCycleForStartDate(startDateStr: string): BudgetCycle {
  const [y, m, d] = startDateStr.split("-").map(Number);
  const startYear = y || new Date().getFullYear();
  const startMonth = m || new Date().getMonth() + 1;
  const startDay = d || 1;

  let endYear = startYear;
  let endMonth = startMonth;

  if (startDay >= 20) {
    if (startMonth === 12) {
      endYear = startYear + 1;
      endMonth = 1;
    } else {
      endMonth = startMonth + 1;
    }
  }

  const endDay = getLastDayOfMonth(endYear, endMonth - 1);
  return {
    startDate: `${startYear}-${pad2(startMonth)}-${pad2(startDay)}`,
    endDate: `${endYear}-${pad2(endMonth)}-${pad2(endDay)}`,
    isCustom: true,
  };
}

/**
 * Returns the standard 1st-to-last-day calendar month cycle for `today`.
 */
export function getDefaultCalendarCycle(today: Date = new Date()): BudgetCycle {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const endDay = getLastDayOfMonth(year, month - 1);
  return {
    startDate: `${year}-${pad2(month)}-01`,
    endDate: `${year}-${pad2(month)}-${pad2(endDay)}`,
    isCustom: false,
  };
}

/**
 * Resolves the active budget cycle for `today`.
 * If a stored custom cycle exists and `today` falls within [startDate, endDate],
 * it is returned; once `today` passes `endDate`, it automatically refreshes
 * to the new calendar month.
 */
export function resolveActiveCycle(
  storedCycle: BudgetCycle | null | undefined,
  today: Date = new Date(),
): BudgetCycle {
  const todayKey = toLocalDateKey(today);
  if (
    storedCycle &&
    storedCycle.startDate &&
    storedCycle.endDate &&
    todayKey >= storedCycle.startDate &&
    todayKey <= storedCycle.endDate
  ) {
    return { ...storedCycle, isCustom: true };
  }
  return getDefaultCalendarCycle(today);
}

function toUtcMidnightMs(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Computes inclusive daysLeft, daysPassed, and totalDays for a budget cycle.
 */
export function getCyclePaceStats(
  cycle: BudgetCycle,
  today: Date = new Date(),
): { daysLeft: number; daysPassed: number; totalDays: number } {
  const MS_PER_DAY = 86_400_000;
  const startMs = toUtcMidnightMs(cycle.startDate);
  const endMs = toUtcMidnightMs(cycle.endDate);
  const todayMs = toUtcMidnightMs(toLocalDateKey(today));

  const totalDays = Math.max(1, Math.round((endMs - startMs) / MS_PER_DAY) + 1);
  const daysLeft = Math.max(1, Math.round((endMs - todayMs) / MS_PER_DAY) + 1);
  const daysPassed = Math.max(
    1,
    Math.round((todayMs - startMs) / MS_PER_DAY) + 1,
  );

  return { daysLeft, daysPassed, totalDays };
}

/**
 * Formats a YYYY-MM-DD key as a short readable date like "Nov 27" or "Dec 31".
 */
export function formatCycleShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}
