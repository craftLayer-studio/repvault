import type { Paise } from "./money";

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** 15 characters: state code, PAN, entity number, Z, check character. Only the shape is checked. */
export function isValidGstin(gstin: string): boolean {
  return GSTIN_RE.test(gstin);
}

/** Letters in front of receipt numbers: up to 4, in capitals. "" means none chosen, null means not allowed. */
export function cleanReceiptPrefix(input: string): string | null {
  const v = input.trim().toUpperCase();
  return /^[A-Z]{0,4}$/.test(v) ? v : null;
}

/** GST for gym services from 22 September 2025 (Notification 15/2025); the owner can change it per plan. */
export const DEFAULT_GST_BP = 500;

export interface StarterPlan {
  name: string;
  durationMonths: number;
  finalPricePaise: Paise;
}

/** Usual multiples of the monthly price (docs/08, "First-hour setup"; 9 x is an estimate). */
const STARTER_MULTIPLES = [
  { name: "1 month", months: 1, times: 1 },
  { name: "3 months", months: 3, times: 2.8 },
  { name: "6 months", months: 6, times: 5.4 },
  { name: "12 months", months: 12, times: 9 },
] as const;
const HUNDRED_RUPEES = 100_00;

/** The plans most gyms sell, filled in from one number the owner knows. Longer plans are rounded to ₹100. */
export function starterPlans(monthlyPaise: Paise): StarterPlan[] {
  return STARTER_MULTIPLES.map(({ name, months, times }) => ({
    name,
    durationMonths: months,
    finalPricePaise: times === 1 ? monthlyPaise : Math.round((monthlyPaise * times) / HUNDRED_RUPEES) * HUNDRED_RUPEES,
  }));
}
