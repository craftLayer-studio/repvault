import { assertPaise, type Paise } from "./money";
import { calendarDaysBetween, DAY_MS, istDateKey, parseIstDateKey, startOfDayIST } from "./time";

/**
 * A membership covers whole IST calendar days. `startAt` is IST midnight of the first day and
 * `endAt` is IST midnight of the LAST valid day (inclusive), so "days to expiry" is a plain
 * calendar difference: 0 means "expires today", -3 means "expired three days ago".
 */
export interface MembershipPeriod {
  startAt: number;
  endAt: number;
  frozenFrom?: number | null;
  frozenUntil?: number | null;
}

export type MembershipStatus = "upcoming" | "active" | "expiring" | "frozen" | "expired";

/** Members inside this many days of expiry are "expiring" and get renewal nudges. */
export const EXPIRING_WINDOW_DAYS = 7;
export const MAX_FREEZE_DAYS = 30;

export function periodFor(durationDays: number, firstDay: number): { startAt: number; endAt: number } {
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3660) throw new Error("durationDays must be 1-3660");
  const startAt = startOfDayIST(firstDay);
  return { startAt, endAt: startAt + (durationDays - 1) * DAY_MS };
}

/** A plan's length: calendar months when set, else days. */
export interface PlanLength {
  durationDays: number;
  durationMonths?: number | null;
}

/** Days a month plan is stored and sorted under. The real end date always comes from `planPeriod`. */
export const daysForMonths = (months: number): number => (months % 12 === 0 ? (months / 12) * 365 : months * 30);

/**
 * Last valid day of `months` calendar months from `firstDay`: the day before the same date, or the
 * last day of a month that has no such date (31 January plus one month ends on 28 February).
 */
function lastDayOfMonths(firstDay: number, months: number): number {
  const [y, m, d] = istDateKey(firstDay).split("-").map(Number);
  const daysInTarget = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  const last = new Date(Date.UTC(y, m - 1 + months, d <= daysInTarget ? d - 1 : daysInTarget));
  return parseIstDateKey(last.toISOString().slice(0, 10))!;
}

/** First and last valid day of a plan bought to start on `firstDay`. */
export function planPeriod(plan: PlanLength, firstDay: number): { startAt: number; endAt: number } {
  if (plan.durationMonths == null) return periodFor(plan.durationDays, firstDay);
  if (!Number.isInteger(plan.durationMonths) || plan.durationMonths < 1 || plan.durationMonths > 120) throw new Error("durationMonths must be 1-120");
  const startAt = startOfDayIST(firstDay);
  return { startAt, endAt: lastDayOfMonths(startAt, plan.durationMonths) };
}

/** "3 months", or "45 days" for a plan counted in days. */
export function planLengthText(plan: PlanLength): string {
  const [n, unit] = plan.durationMonths == null ? [plan.durationDays, "day"] : [plan.durationMonths, "month"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export function daysToExpiry(m: Pick<MembershipPeriod, "endAt">, now: number): number {
  return calendarDaysBetween(now, m.endAt);
}

export function isFrozen(m: MembershipPeriod, now: number): boolean {
  return m.frozenFrom != null && m.frozenUntil != null && now >= m.frozenFrom && now < m.frozenUntil;
}

export function membershipStatus(m: MembershipPeriod, now: number): MembershipStatus {
  if (now < m.startAt) return "upcoming";
  const left = daysToExpiry(m, now);
  if (left < 0) return "expired";
  if (isFrozen(m, now)) return "frozen";
  return left <= EXPIRING_WINDOW_DAYS ? "expiring" : "active";
}

/** True while the membership is running (active, expiring or frozen). Whether the member may train today: `checkInBlock`. */
export function isCurrent(m: MembershipPeriod, now: number): boolean {
  const s = membershipStatus(m, now);
  return s === "active" || s === "expiring" || s === "frozen";
}

/**
 * Why a member may not check in today, or null when they may. Frozen days are given back at the end
 * of the membership, so they are not training days.
 */
export function checkInBlock(status: MembershipStatus): "expired" | "frozen" | null {
  if (status === "frozen") return "frozen";
  return status === "expired" || status === "upcoming" ? "expired" : null;
}

/**
 * First day of a renewal. Renewing early continues from the day after the current end, so the
 * member never loses days; renewing after expiry starts today.
 */
export function renewalFirstDay(current: Pick<MembershipPeriod, "endAt"> | null, now: number): number {
  const today = startOfDayIST(now);
  if (!current) return today;
  const next = current.endAt + DAY_MS;
  return next > today ? next : today;
}

/** Freeze for `days` from today; the end date moves out by the same number of days. */
export function freeze(m: MembershipPeriod, days: number, now: number): MembershipPeriod {
  if (!Number.isInteger(days) || days < 1 || days > MAX_FREEZE_DAYS) throw new Error(`Freeze must be 1-${MAX_FREEZE_DAYS} days`);
  if (membershipStatus(m, now) === "expired") throw new Error("Cannot freeze an expired membership");
  if (isFrozen(m, now)) throw new Error("Membership is already frozen");
  const from = startOfDayIST(now);
  return { ...m, frozenFrom: from, frozenUntil: from + days * DAY_MS, endAt: m.endAt + days * DAY_MS };
}

export function dues(price: Paise, paid: Paise): Paise {
  assertPaise(price, "price");
  assertPaise(paid, "paid");
  return Math.max(0, price - paid);
}
