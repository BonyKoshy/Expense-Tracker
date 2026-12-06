import { roundMoney } from "./money";

/**
 * Formats a number into Indian Rupee (INR) currency representation.
 * e.g., 45146 -> "₹45,146.00"
 */
export function formatINR(
  amount: number,
  showDecimals: boolean = true,
): string {
  if (
    amount === null ||
    amount === undefined ||
    typeof amount !== "number" ||
    isNaN(amount) ||
    !isFinite(amount)
  ) {
    return "₹0.00";
  }

  const rounded = showDecimals ? roundMoney(amount) : Math.round(amount);
  const safeValue = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  const isNegative = safeValue < 0;
  const absAmount = Math.abs(safeValue);

  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(absAmount);

  return isNegative ? `-${formatted}` : formatted;
}

/**
 * Formats an ISO date string into a user-friendly readable date.
 * Parses date-only YYYY-MM-DD strings in local time to prevent off-by-one timezone shifts.
 */
export function formatDate(isoString: string): string {
  try {
    const trimmed = isoString.trim();
    let d: Date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, day] = trimmed.split("-").map(Number);
      d = new Date(y, m - 1, day);
    } else {
      d = new Date(isoString);
    }
    if (Number.isNaN(d.getTime())) {
      return isoString;
    }
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(d);
  } catch {
    return isoString;
  }
}

/**
 * Returns relative time or short date format.
 */
export function formatDateTime(isoString: string): string {
  try {
    const d = new Date(isoString);
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return isoString;
  }
}
