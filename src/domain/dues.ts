import { dues } from "./membership";
import type { Paise } from "./money";
import { calendarDaysBetween } from "./time";

/** What was charged and paid for one membership. */
export interface MembershipBill {
  id: string;
  startAt: number;
  totalPaise: Paise;
  paidPaise: Paise;
  /** Given up by the owner. */
  writtenOffPaise?: Paise;
  /** Day the rest is due. Sales made before due dates existed have none: the first day of the plan counts. */
  dueOn?: number | null;
}

/** What is left to pay on one membership: total, less paid, less written off. */
export const billDue = (b: MembershipBill): Paise => dues(b.totalPaise, b.paidPaise + (b.writtenOffPaise ?? 0));

export const billDueDay = (b: Pick<MembershipBill, "dueOn" | "startAt">): number => b.dueOn ?? b.startAt;

/** What a member owes: the sum over every membership, current or expired. Dues belong to the person. */
export function memberDues(bills: readonly MembershipBill[]): Paise {
  return bills.reduce((sum, b) => sum + billDue(b), 0);
}

/** The earliest due date among open dues, or null when nothing is owed. */
export function oldestDueDay(bills: readonly MembershipBill[]): number | null {
  const open = bills.filter((b) => billDue(b) > 0).map(billDueDay);
  return open.length ? Math.min(...open) : null;
}

/** Split a payment over a member's dues, oldest due date first, or put it on the one staff picked. Overpaying is refused. */
export function allocatePayment(bills: readonly MembershipBill[], amount: Paise, onlyId?: string): { id: string; amount: Paise }[] {
  const open = onlyId ? bills.filter((b) => b.id === onlyId) : bills;
  if (!Number.isInteger(amount) || amount < 1 || amount > memberDues(open)) {
    throw new Error("Amount must be more than ₹0 and no more than the dues");
  }
  const parts: { id: string; amount: Paise }[] = [];
  let left = amount;
  for (const b of [...open].sort((x, y) => billDueDay(x) - billDueDay(y) || x.startAt - y.startAt)) {
    const part = Math.min(left, billDue(b));
    if (part > 0) parts.push({ id: b.id, amount: part });
    left -= part;
  }
  return parts;
}

/** Whole days since the due date; 0 on the day itself and before it. */
export const daysLate = (dueDay: number, now: number): number => Math.max(0, calendarDaysBetween(dueDay, now));

/** How the dues list is grouped, latest first (the borders are estimates). */
export const DUE_GROUPS = [
  { key: "over_30", label: "Over 30 days late", from: 31 },
  { key: "to_30", label: "8 to 30 days late", from: 8 },
  { key: "to_7", label: "1 to 7 days late", from: 1 },
  { key: "not_late", label: "Not late yet", from: 0 },
] as const;
export type DueGroup = (typeof DUE_GROUPS)[number]["key"];

export const dueGroup = (late: number): DueGroup => DUE_GROUPS.find((g) => late >= g.from)!.key;
