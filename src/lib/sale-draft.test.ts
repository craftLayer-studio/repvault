import { describe, expect, it } from "vitest";
import { istDateKey, parseIstDateKey } from "@/domain";
import { newDraft, quoteDraft, saleQuestion, type PlanOption, type SaleContext, type SaleDraft, type SaleQuote } from "./sale-draft";

const now = parseIstDateKey("2026-12-29")! + 11 * 3_600_000;
const plan: PlanOption = { id: "p", name: "Yearly", length: "12 months", durationMonths: 12, durationDays: 365, totalPaise: 1000000, gstBp: 0, admissionPaise: 50000 };
const ctx: SaleContext = { now, prevEndAt: null, isOwner: false, deskDiscountBp: 1000 };
const quote = (over: Partial<SaleDraft> = {}, c: Partial<SaleContext> = {}) => quoteDraft({ ...newDraft("p"), ...over }, plan, { ...ctx, ...c });
const good = (...args: Parameters<typeof quote>) => {
  const q = quote(...args);
  if ("problem" in q) throw new Error(q.problem);
  return q;
};

describe("the sale form", () => {
  it("suggests the full total and asks for no due date", () => {
    expect(good()).toMatchObject({ totalPaise: 1050000, admissionPaise: 50000, payments: [{ mode: "upi", amountPaise: 1050000 }], leftPaise: 0, dueDay: null });
  });
  it("leaves the joining fee out when waived, and for someone who had a plan before", () => {
    expect(good({ chargeAdmission: false }).totalPaise).toBe(1000000);
    expect(good({}, { prevEndAt: parseIstDateKey("2026-12-01")! }).totalPaise).toBe(1000000);
  });
  it("turns a percentage into whole rupees, never over what was typed", () => {
    expect(quoteDraft({ ...newDraft("p"), discount: 7, discountIn: "percent" }, { ...plan, totalPaise: 149900 }, ctx)).toMatchObject({ discountPaise: 10400 });
    // ₹155.50 off ₹1,555 is exactly the desk's 10%, so the desk may give it as ₹155.
    expect(quoteDraft({ ...newDraft("p"), discount: 10, discountIn: "percent" }, { ...plan, totalPaise: 155500 }, ctx)).toMatchObject({ discountPaise: 15500, needsReason: false });
  });
  it("tells desk staff their limit, and asks the owner for a reason", () => {
    expect(quote({ discount: 15, discountIn: "percent" })).toEqual({ problem: "You can take off up to 10%. Ask the owner to give more." });
    expect(quote({ discount: 15, discountIn: "percent" }, { isOwner: true })).toMatchObject({ problem: expect.stringContaining("why") });
    expect(good({ discount: 15, discountIn: "percent", discountReason: "Friend" }, { isOwner: true })).toMatchObject({ discountPaise: 150000, needsReason: true });
  });
  it("splits a payment and puts the rest on a due date", () => {
    const q = good({ received: 2000, mode: "cash", second: { amount: 1000, mode: "upi" } });
    expect(q).toMatchObject({ payments: [{ mode: "cash", amountPaise: 200000 }, { mode: "upi", amountPaise: 100000 }], leftPaise: 750000 });
    expect(istDateKey(q.dueDay!)).toBe("2027-01-05");
    expect(saleQuestion("Yearly", q)).toBe("Yearly for ₹10,500, 29 Dec 2026 to 28 Dec 2027. Received now: ₹2,000 by Cash and ₹1,000 by UPI. ₹7,500 stays due by 5 Jan 2027.");
  });
  it("suggests what is left for the first part once a second part is typed", () => {
    expect((good({ second: { amount: 500, mode: "cash" } }) as SaleQuote).payments.map((p) => p.amountPaise)).toEqual([1000000, 50000]);
  });
  it("says what is wrong in one sentence", () => {
    expect(quote({ received: 20000 })).toMatchObject({ problem: expect.stringContaining("more than the total") });
    expect(quote({ discount: 20000 })).toMatchObject({ problem: expect.stringContaining("cannot be more than the plan price") });
    expect(quote({ startOn: "2026-12-01" })).toMatchObject({ problem: "A plan can start up to 7 days back." });
    expect(quote({ received: 0, dueOn: "2028-01-01" })).toMatchObject({ problem: expect.stringContaining("after the plan ends") });
  });
  it("treats an emptied number box as nothing", () => {
    expect(good({ received: Number.NaN, discount: Number.NaN, bonusMonths: Number.NaN })).toMatchObject({ payments: [], discountPaise: 0, leftPaise: 1050000 });
  });
});
