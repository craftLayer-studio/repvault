import { planPeriod, renewalFirstDay, type PlanLength } from "./membership";
import { formatINR, type Paise } from "./money";
import { DAY_MS, formatDateIST, startOfDayIST } from "./time";

/** Limits of one sale. All are starting values (estimates) from docs/08, feature 3. */
export const SALE_START_BACK_DAYS = 7;
export const SALE_START_AHEAD_DAYS = 30;
export const DEFAULT_DUE_DAYS = 7;
export const DEFAULT_DESK_DISCOUNT_BP = 1000;
export const MAX_BONUS_MONTHS = 12;
export const MAX_BONUS_DAYS = 90;
/** One sale can be paid in two parts, for example some cash and some UPI. */
export const MAX_PAYMENT_LINES = 2;

export const PAYMENT_MODES = ["upi", "cash", "card", "bank"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = { upi: "UPI", cash: "Cash", card: "Card", bank: "Bank transfer" };

/** What the member pays for a plan: the plan's final price, less the discount, plus the joining fee. */
export function saleTotal(planPaise: Paise, deal: { discountPaise: Paise; admissionPaise: Paise }): Paise {
  if (!Number.isInteger(deal.discountPaise) || deal.discountPaise < 0) throw new Error("Enter the discount as an amount in rupees");
  if (deal.discountPaise > planPaise) throw new Error(`The discount cannot be more than the plan price of ${formatINR(planPaise)}`);
  return planPaise - deal.discountPaise + deal.admissionPaise;
}

/** True when the discount is over what desk staff may give, so only the owner can save the sale. */
export function discountNeedsOwner(planPaise: Paise, discountPaise: Paise, deskLimitBp: number): boolean {
  return discountPaise * 10_000 > planPaise * deskLimitBp;
}

export interface Bonus {
  bonusMonths: number;
  bonusDays: number;
}
export const NO_BONUS: Bonus = { bonusMonths: 0, bonusDays: 0 };

/** First and last day of a sale with its free time. "12+2" counts as 14 calendar months, so no day is lost in between. */
export function salePeriod(plan: PlanLength, firstDay: number, bonus: Bonus): { startAt: number; endAt: number } {
  const { bonusMonths, bonusDays } = bonus;
  if (!Number.isInteger(bonusMonths) || bonusMonths < 0 || bonusMonths > MAX_BONUS_MONTHS) throw new Error(`Free months can be 0 to ${MAX_BONUS_MONTHS}`);
  if (!Number.isInteger(bonusDays) || bonusDays < 0 || bonusDays > MAX_BONUS_DAYS) throw new Error(`Free days can be 0 to ${MAX_BONUS_DAYS}`);
  const isInMonths = plan.durationMonths != null;
  const paid = planPeriod(isInMonths ? { ...plan, durationMonths: plan.durationMonths! + bonusMonths } : plan, firstDay);
  const endAt = isInMonths || bonusMonths === 0 ? paid.endAt : planPeriod({ durationDays: 0, durationMonths: bonusMonths }, paid.endAt + DAY_MS).endAt;
  return { startAt: paid.startAt, endAt: endAt + bonusDays * DAY_MS };
}

/** "2 months free", or null without free time. */
export function bonusText({ bonusMonths, bonusDays }: Bonus): string | null {
  const parts = [bonusMonths > 0 && `${bonusMonths} month${bonusMonths === 1 ? "" : "s"}`, bonusDays > 0 && `${bonusDays} day${bonusDays === 1 ? "" : "s"}`].filter(Boolean);
  return parts.length ? `${parts.join(" and ")} free` : null;
}

/**
 * First day of a sale. Without a choice a renewal follows the earlier plan. A chosen day may be a
 * little back or ahead, but never on a day the member already has.
 */
export function saleStartDay(prevEndAt: number | null, now: number, asked?: number): number {
  const usual = renewalFirstDay(prevEndAt === null ? null : { endAt: prevEndAt }, now);
  if (asked === undefined || asked === usual) return usual;
  const today = startOfDayIST(now);
  if (prevEndAt !== null && asked <= prevEndAt) throw new Error(`The earlier plan runs till ${formatDateIST(prevEndAt)}. Start the new one after that.`);
  if (asked < today - SALE_START_BACK_DAYS * DAY_MS) throw new Error(`A plan can start up to ${SALE_START_BACK_DAYS} days back`);
  if (asked > today + SALE_START_AHEAD_DAYS * DAY_MS) throw new Error(`A plan can start up to ${SALE_START_AHEAD_DAYS} days from today`);
  return asked;
}

/** Day the rest of the money is due: 7 days from now unless chosen, and never after the plan ends. */
export function saleDueDay(endAt: number, now: number, asked?: number): number {
  const today = startOfDayIST(now);
  const latest = Math.max(today, endAt);
  if (asked === undefined) return Math.min(today + DEFAULT_DUE_DAYS * DAY_MS, latest);
  if (asked < today) throw new Error("The due date cannot be in the past");
  if (asked > latest) throw new Error(`The due date cannot be after the plan ends on ${formatDateIST(endAt)}`);
  return asked;
}
