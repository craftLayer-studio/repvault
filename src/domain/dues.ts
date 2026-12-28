import { dues } from "./membership";
import type { Paise } from "./money";

/** What was charged and paid for one membership. */
export interface MembershipBill {
  id: string;
  startAt: number;
  totalPaise: Paise;
  paidPaise: Paise;
}

/** What a member owes: the sum over every membership, current or expired. Dues belong to the person. */
export function memberDues(bills: readonly MembershipBill[]): Paise {
  return bills.reduce((sum, b) => sum + dues(b.totalPaise, b.paidPaise), 0);
}

/** Split a payment over a member's dues, oldest membership first. Overpaying is refused. */
export function allocatePayment(bills: readonly MembershipBill[], amount: Paise): { id: string; amount: Paise }[] {
  if (!Number.isInteger(amount) || amount < 1 || amount > memberDues(bills)) {
    throw new Error("Amount must be more than ₹0 and no more than the dues");
  }
  const parts: { id: string; amount: Paise }[] = [];
  let left = amount;
  for (const b of [...bills].sort((x, y) => x.startAt - y.startAt)) {
    const part = Math.min(left, dues(b.totalPaise, b.paidPaise));
    if (part > 0) parts.push({ id: b.id, amount: part });
    left -= part;
  }
  return parts;
}
