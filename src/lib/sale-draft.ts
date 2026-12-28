import {
  discountNeedsOwner,
  formatDateIST,
  formatINR,
  PAYMENT_MODE_LABEL,
  parseIstDateKey,
  percentOf,
  saleDueDay,
  salePeriod,
  saleStartDay,
  saleTotal,
  splitGst,
  type PaymentMode,
} from "@/domain";

/** A plan as the desk needs it to show the deal live. The server works everything out again when it saves. */
export type PlanOption = {
  id: string;
  name: string;
  /** "3 months" or "45 days". */
  length: string;
  durationMonths: number | null;
  durationDays: number;
  /** What the member pays for the plan. */
  totalPaise: number;
  /** GST rate inside the total; 0 when the gym charges none. */
  gstBp: number;
  /** Joining fee with a person's first plan. */
  admissionPaise: number;
};

/** What staff have typed so far. Money is in rupees as typed. */
export type SaleDraft = {
  planId: string;
  startOn?: string;
  discount: number;
  discountIn: "rupees" | "percent";
  discountReason: string;
  bonusMonths: number;
  bonusDays: number;
  chargeAdmission: boolean;
  /** Null until staff type an amount: then the full total is suggested. */
  received: number | null;
  mode: PaymentMode;
  second: { amount: number; mode: PaymentMode } | null;
  dueOn?: string;
};

export const newDraft = (planId: string): SaleDraft => ({ planId, discount: 0, discountIn: "rupees", discountReason: "", bonusMonths: 0, bonusDays: 0, chargeAdmission: true, received: null, mode: "upi", second: null });

export type SaleContext = { now: number; prevEndAt: number | null; isOwner: boolean; deskDiscountBp: number };

const paise = (rupees: number) => Math.round((rupees || 0) * 100);
const RUPEE = 100;

export type SaleQuote = {
  discountPaise: number;
  admissionPaise: number;
  totalPaise: number;
  gstPaise: number;
  startAt: number;
  endAt: number;
  payments: { mode: PaymentMode; amountPaise: number }[];
  leftPaise: number;
  /** Null when nothing is left to pay. */
  dueDay: number | null;
  needsReason: boolean;
};

/** The deal so far in numbers, or what is wrong with it in plain words. Uses the same rules as the server. */
export function quoteDraft(draft: SaleDraft, plan: PlanOption, ctx: SaleContext): SaleQuote | { problem: string } {
  try {
    // Whole rupees, rounded down, so typing exactly the desk's limit never lands just over it.
    const discountPaise = draft.discountIn === "percent" ? Math.floor(percentOf(plan.totalPaise, draft.discount || 0) / RUPEE) * RUPEE : paise(draft.discount);
    const admissionPaise = ctx.prevEndAt === null && draft.chargeAdmission ? plan.admissionPaise : 0;
    const totalPaise = saleTotal(plan.totalPaise, { discountPaise, admissionPaise });
    const needsReason = discountNeedsOwner(plan.totalPaise, discountPaise, ctx.deskDiscountBp);
    if (needsReason && !ctx.isOwner) return { problem: `You can take off up to ${ctx.deskDiscountBp / 100}%. Ask the owner to give more.` };
    if (needsReason && !draft.discountReason.trim()) return { problem: "Write why the discount is higher than usual." };

    const asked = draft.startOn ? (parseIstDateKey(draft.startOn) ?? undefined) : undefined;
    const { startAt, endAt } = salePeriod(plan, saleStartDay(ctx.prevEndAt, ctx.now, asked), { bonusMonths: draft.bonusMonths || 0, bonusDays: draft.bonusDays || 0 });

    const second = draft.second ? paise(draft.second.amount) : 0;
    const first = draft.received === null ? Math.max(0, totalPaise - second) : paise(draft.received);
    if (first + second > totalPaise) return { problem: `Received ${formatINR(first + second)} is more than the total of ${formatINR(totalPaise)}.` };
    const payments = [{ mode: draft.mode, amountPaise: first }, ...(draft.second ? [{ mode: draft.second.mode, amountPaise: second }] : [])].filter((p) => p.amountPaise > 0);
    const leftPaise = totalPaise - first - second;
    const due = draft.dueOn ? (parseIstDateKey(draft.dueOn) ?? undefined) : undefined;
    return { discountPaise, admissionPaise, totalPaise, gstPaise: splitGst(totalPaise, plan.gstBp).gst, startAt, endAt, payments, leftPaise, dueDay: leftPaise > 0 ? saleDueDay(endAt, ctx.now, due) : null, needsReason };
  } catch (e) {
    return { problem: `${(e as Error).message}.`.replace(/\.\.$/, ".") };
  }
}

/** "₹2,000 by Cash and ₹1,000 by UPI", or "Nothing". */
export const paymentsText = (payments: SaleQuote["payments"]): string => (payments.length ? payments.map((p) => `${formatINR(p.amountPaise)} by ${PAYMENT_MODE_LABEL[p.mode]}`).join(" and ") : "Nothing");

/** The question asked once before a sale is saved. */
export function saleQuestion(planName: string, q: SaleQuote): string {
  const rest = q.dueDay === null ? "" : ` ${formatINR(q.leftPaise)} stays due by ${formatDateIST(q.dueDay)}.`;
  return `${planName} for ${formatINR(q.totalPaise)}, ${formatDateIST(q.startAt)} to ${formatDateIST(q.endAt)}. Received now: ${paymentsText(q.payments)}.${rest}`;
}
