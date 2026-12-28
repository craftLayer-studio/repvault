import { formatINR, type Paise } from "./money";
import { PAYMENT_MODES, type PaymentMode } from "./sale";
import { DAY_MS, startOfDayIST } from "./time";

/** A UPI, card or bank line nobody ticked stays on the list for this many days (estimate). */
export const CARRY_DAYS = 31;

/** Cash that should be in the drawer after some of it was handed to the owner. */
export function expectedCash(d: { openingPaise: Paise; takenPaise: Paise; refundedPaise: Paise; handedOverPaise: Paise }): Paise {
  return d.openingPaise + d.takenPaise - d.refundedPaise - d.handedOverPaise;
}

/** "₹100 short", "₹50 extra" or "Cash matches". */
export function differenceText(differencePaise: Paise): string {
  if (differencePaise === 0) return "Cash matches";
  return `${formatINR(Math.abs(differencePaise))} ${differencePaise < 0 ? "short" : "extra"}`;
}

/** Why this person may not cancel a payment, or null when they may. The front desk: only their own, on the day it was taken. */
export function cancelBlock(p: { isOwner: boolean; isOwn: boolean; paidAt: number; now: number }): string | null {
  if (p.isOwner) return null;
  if (!p.isOwn) return "Another person took this payment. Ask them or the owner to cancel it.";
  if (startOfDayIST(p.paidAt) !== startOfDayIST(p.now)) return "Only the owner can cancel a payment from an earlier day.";
  return null;
}

/**
 * Which part of a payment a refund gives back, when the payment cleared several plans: the last part
 * first, because the oldest due was paid first. Earlier refunds of the same payment are passed over.
 */
export function refundParts(parts: readonly { id: string; amount: Paise }[], alreadyRefunded: Paise, amount: Paise): { id: string; amount: Paise }[] {
  const total = parts.reduce((s, p) => s + p.amount, 0);
  if (!Number.isInteger(amount) || amount < 1) throw new Error("Enter how much was given back");
  const open = total - alreadyRefunded;
  if (open <= 0) throw new Error("All of this payment was given back already");
  if (amount > open) throw new Error(`Only ${formatINR(open)} of this payment can still be given back`);
  const out: { id: string; amount: Paise }[] = [];
  let skip = alreadyRefunded;
  let left = amount;
  for (const p of [...parts].reverse()) {
    const free = Math.max(0, p.amount - skip);
    skip = Math.max(0, skip - p.amount);
    const take = Math.min(free, left);
    if (take > 0) out.push({ id: p.id, amount: take });
    left -= take;
  }
  return out;
}

export type StaffKey = string | null;

export interface MoneyEntries {
  payments: readonly { staffId: StaffKey; mode: PaymentMode; amountPaise: Paise; isCancelled: boolean }[];
  /** `staffId` is the person whose drawer or account the money came from. */
  refunds: readonly { staffId: StaffKey; mode: PaymentMode; amountPaise: Paise }[];
  sales: readonly { staffId: StaffKey; discountPaise: Paise; bonusMonths: number; bonusDays: number }[];
  closes: readonly { staffId: StaffKey; differencePaise: Paise }[];
}

export type MoneyRow = {
  collectedPaise: Paise;
  cancelledPaise: Paise;
  refundedPaise: Paise;
};
export interface StaffMoneyRow extends MoneyRow {
  staffId: StaffKey;
  byMode: Record<PaymentMode, Paise>;
  discountPaise: Paise;
  bonusMonths: number;
  bonusDays: number;
  differencePaise: Paise;
}

const add = <T,>(rows: readonly T[], value: (r: T) => number): number => rows.reduce((s, r) => s + value(r), 0);
const amount = (r: { amountPaise: Paise }) => r.amountPaise;

function moneyRow(payments: MoneyEntries["payments"], refunds: MoneyEntries["refunds"]): MoneyRow {
  return {
    collectedPaise: add(payments.filter((p) => !p.isCancelled), amount),
    cancelledPaise: add(payments.filter((p) => p.isCancelled), amount),
    refundedPaise: add(refunds, amount),
  };
}

/** What was collected, by person and by way of paying. Cancelled payments are shown but never counted as collected. */
export function moneyReport(e: MoneyEntries): { byStaff: StaffMoneyRow[]; byMode: (MoneyRow & { mode: PaymentMode })[]; total: MoneyRow } {
  const people = [...new Set([...e.payments, ...e.refunds, ...e.sales, ...e.closes].map((r) => r.staffId))];
  const byStaff = people.map((staffId) => {
    const own = <T extends { staffId: StaffKey }>(rows: readonly T[]) => rows.filter((r) => r.staffId === staffId);
    const payments = own(e.payments);
    const sales = own(e.sales);
    return {
      staffId,
      ...moneyRow(payments, own(e.refunds)),
      byMode: Object.fromEntries(PAYMENT_MODES.map((m) => [m, add(payments.filter((p) => p.mode === m && !p.isCancelled), amount)])) as Record<PaymentMode, Paise>,
      discountPaise: add(sales, (s) => s.discountPaise),
      bonusMonths: add(sales, (s) => s.bonusMonths),
      bonusDays: add(sales, (s) => s.bonusDays),
      differencePaise: add(own(e.closes), (c) => c.differencePaise),
    };
  });
  const byMode = PAYMENT_MODES.map((mode) => ({ mode, ...moneyRow(e.payments.filter((p) => p.mode === mode), e.refunds.filter((r) => r.mode === mode)) }));
  return { byStaff: byStaff.sort((a, b) => b.collectedPaise - a.collectedPaise), byMode, total: moneyRow(e.payments, e.refunds) };
}

/** First day from which unticked lines are still listed. */
export const carryFrom = (day: number): number => startOfDayIST(day) - CARRY_DAYS * DAY_MS;
