import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { DAY_MS, HOUR_MS, istDateKey, MINUTE_MS, parseIstDateKey } from "@/domain";
import { createMemoryDb, type Db } from "../db/client";
import { auditLog, dayCloses, documents, memberships, orgs, paymentAllocations, payments, refunds } from "../db/schema";
import { resetDb } from "../db/seed";
import { collections } from "./collections";
import { cancelPayment, refundPayment } from "./corrections";
import { ownerDashboard } from "./dashboard";
import { closeDay, daySheet, matchPayment, reopenDay } from "./day-close";
import { documentPage } from "./documents";
import { eraseCustomer, exportCustomer } from "./member-page";
import type { Org } from "./org";
import { duesList, recordPayment } from "./payments";
import { savePlan, type Plan } from "./plans";
import { memberProfile } from "./profile";
import { sellMembership, type SellInput } from "./sales";
import { realGym } from "./test-gym";

const NOW = Date.UTC(2026, 11, 29, 6, 0); // 29 Dec 2026, 11:30 IST
const TODAY = parseIstDateKey("2026-12-29")!;
const cash = (rupees: number) => ({ mode: "cash" as const, amountPaise: rupees * 100 });
const upi = (rupees: number) => ({ mode: "upi" as const, amountPaise: rupees * 100 });

let db: Db;
let org: Org;
let ownerId: string;
let deskId: string;
let plan: Plan;

beforeAll(async () => {
  db = await createMemoryDb();
});
beforeEach(async () => {
  await resetDb(db);
  ({ org, ownerId, deskId } = await realGym(db, "org_iron", { receiptPrefix: "IRON" }));
  plan = await savePlan(db, org, { name: "Quarterly", durationDays: null, durationMonths: 3, gstBp: 500, active: true, finalPricePaise: 400000 });
});

let nextPhone = 9200000000;
const sell = (payments: SellInput["payments"], over: Partial<SellInput> = {}, at = NOW) =>
  sellMembership(db, { orgId: org.id, staffId: deskId, planId: plan.id, payments, newCustomer: { name: "Asha Rao", phone: `+91${nextPhone++}`, consentService: true, consentMarketing: false }, ...over }, at);
const allPayments = () => db.select().from(payments).orderBy(asc(payments.invoiceNo));
const cancel = (paymentId: string, over: { staffId?: string; isOwner?: boolean } = {}, at = NOW + HOUR_MS) => cancelPayment(db, { orgId: org.id, staffId: deskId, isOwner: false, paymentId, reason: "Typed twice", ...over }, at);
const refund = (paymentId: string, rupees: number, over: { mode?: "cash" | "upi"; paidBy?: string; orgId?: string } = {}, at = NOW + HOUR_MS) =>
  refundPayment(db, { orgId: org.id, staffId: ownerId, paymentId, amountPaise: rupees * 100, mode: "cash", reason: "Moved away", ...over }, at);
const close = (over: Partial<Parameters<typeof closeDay>[1]> = {}, at = NOW + 8 * HOUR_MS) =>
  closeDay(db, { orgId: org.id, staffId: deskId, day: TODAY, openingPaise: 0, countedPaise: 0, handedOverPaise: 0, shownExpectedPaise: 0, ...over }, at);
const dues = async () => (await duesList(db, org.id, NOW)).reduce((s, d) => s + d.duesPaise, 0);

describe("cancelling a payment", () => {
  it("raises the dues by the same amount, keeps the number and leaves no gap", async () => {
    const r = await sell([cash(3000)]);
    expect(await dues()).toBe(100000);
    const [p] = await allPayments();
    expect(await cancel(p.id)).toEqual({ amountPaise: 300000, duesPaise: 400000 });
    expect(await dues()).toBe(400000);
    // The right amount can be entered at once: a cancelled payment is not a double tap.
    await recordPayment(db, { orgId: org.id, staffId: deskId, customerId: r.customerId, amountPaise: 300000, mode: "cash" }, NOW + 20_000);
    expect((await allPayments()).map((x) => [x.invoiceNo, x.status])).toEqual([["IRON2627-000001", "cancelled"], ["IRON2627-000002", "ok"]]);
    expect(await dues()).toBe(100000);
    const page = await documentPage(db, r.papers[0].link.split("/r/")[1]);
    expect(page).toMatchObject({ isCancelled: true, number: "IRON2627-000001", totalPaise: 300000 });
    expect(await db.select().from(auditLog)).toMatchObject([{ action: "payment_cancelled", entityId: p.id, staffId: deskId, reason: "Typed twice", before: { amountPaise: 300000, mode: "cash", number: "IRON2627-000001" } }]);
  });

  it("makes a plan that was paid in full due from today", async () => {
    const r = await sell([upi(4000)], {}, NOW - 5 * DAY_MS);
    const [p] = await allPayments();
    await cancel(p.id, { staffId: ownerId, isOwner: true });
    const [m] = await db.select().from(memberships).where(eq(memberships.id, r.membership.id));
    expect([m.paidPaise, istDateKey(m.dueOn!.getTime())]).toEqual([0, "2026-12-29"]);
  });

  it("puts back every plan the payment cleared", async () => {
    const old = await sell([cash(3500)], {}, NOW - 120 * DAY_MS);
    await sell([cash(3000)], { customerId: old.customerId, newCustomer: undefined }, NOW);
    await recordPayment(db, { orgId: org.id, staffId: deskId, customerId: old.customerId, amountPaise: 120000, mode: "upi" }, NOW + MINUTE_MS);
    expect(await dues()).toBe(30000);
    await cancel((await allPayments()).at(-1)!.id);
    const ms = await db.select().from(memberships).orderBy(asc(memberships.startAt));
    expect(ms.map((m) => m.paidPaise)).toEqual([350000, 300000]);
  });

  it("works on a payment from before payments said what they were for", async () => {
    const r = await sell([cash(4000)]);
    const [p] = await allPayments();
    await db.delete(paymentAllocations);
    await cancel(p.id);
    expect((await db.select().from(memberships).where(eq(memberships.id, r.membership.id)))[0].paidPaise).toBe(0);
  });

  it("is refused to the desk for yesterday's payment and for another person's", async () => {
    await sell([cash(1000)], {}, NOW - DAY_MS);
    await sell([cash(500)], { staffId: ownerId });
    const [yesterday, byOwner] = await allPayments();
    await expect(cancel(yesterday.id)).rejects.toMatchObject({ status: 403, message: expect.stringContaining("Only the owner") });
    await expect(cancel(byOwner.id)).rejects.toMatchObject({ status: 403 });
    expect((await cancel(yesterday.id, { staffId: ownerId, isOwner: true })).amountPaise).toBe(100000);
  });

  it("counts once on a double tap", async () => {
    await sell([cash(3000)]);
    const [p] = await allPayments();
    const taps = await Promise.allSettled([cancel(p.id), cancel(p.id)]);
    expect(taps.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await dues()).toBe(400000);
    expect(await db.select().from(auditLog)).toHaveLength(1);
  });

  it("does not touch another gym", async () => {
    await sell([cash(3000)]);
    const [p] = await allPayments();
    const other = await realGym(db, "org_other");
    await expect(cancelPayment(db, { orgId: other.org.id, staffId: other.ownerId, isOwner: true, paymentId: p.id, reason: "x" }, NOW)).rejects.toMatchObject({ status: 404 });
    await expect(refund(p.id, 100, { orgId: other.org.id })).rejects.toMatchObject({ status: 404 });
    await expect(matchPayment(db, { orgId: other.org.id, staffId: other.ownerId, isOwner: true, paymentId: p.id, isMatched: true })).rejects.toMatchObject({ status: 404 });
  });
});

describe("a refund", () => {
  it("gives back up to what was paid, keeps the dues and lowers the collections", async () => {
    await sell([cash(3000)]);
    const [p] = await allPayments();
    expect(await refund(p.id, 1000)).toEqual({ papers: [], leftPaise: 200000 });
    expect(await dues()).toBe(100000);
    expect((await ownerDashboard(db, org.id, NOW + 2 * HOUR_MS)).revenue.today).toBe(200000);
    await expect(refund(p.id, 2500, {}, NOW + 2 * HOUR_MS)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("Only ₹2,000") });
    expect(await refund(p.id, 2000, {}, NOW + 2 * HOUR_MS)).toMatchObject({ leftPaise: 0 });
    await expect(cancel(p.id, { staffId: ownerId, isOwner: true })).rejects.toMatchObject({ status: 409 });
    expect((await db.select().from(auditLog)).map((l) => l.action)).toEqual(["refund", "refund"]);
  });

  it("is saved once on a double tap", async () => {
    await sell([cash(3000)]);
    const [p] = await allPayments();
    const taps = await Promise.allSettled([refund(p.id, 1000), refund(p.id, 1000)]);
    expect(taps.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.select().from(refunds)).toHaveLength(1);
  });

  it("makes a credit note against a tax invoice, with the tax inside", async () => {
    await db.update(orgs).set({ gstRegistered: true, gstin: "23ABCDE1234F1Z5" }).where(eq(orgs.id, org.id));
    await sell([upi(4000)]);
    const [p] = await allPayments();
    const { papers } = await refund(p.id, 2100, { mode: "upi" });
    expect(papers).toMatchObject([{ title: "Credit note", number: "IRON2627C-000001" }]);
    const page = await documentPage(db, papers[0].link.split("/r/")[1]);
    expect(page).toMatchObject({ totalPaise: 210000, tax: { taxablePaise: 200000, cgstPaise: 5000, sgstPaise: 5000 }, against: ["IRON2627T-000001"], mode: "upi" });
    expect(await db.select().from(documents).where(eq(documents.kind, "tax_invoice"))).toMatchObject([{ cancelledAt: null }]);
  });

  it("cannot be made for a cancelled payment", async () => {
    await sell([cash(3000)]);
    const [p] = await allPayments();
    await cancel(p.id);
    await expect(refund(p.id, 100)).rejects.toMatchObject({ status: 409 });
  });
});

describe("closing the day", () => {
  /** ₹4,000 cash taken by the desk, ₹300 of it given back from the desk's drawer. */
  async function busyDay() {
    await sell([cash(4000)]);
    const [p] = await allPayments();
    await refund(p.id, 300, { paidBy: deskId });
    return p;
  }

  it("₹500 opening, ₹4,000 cash, ₹300 refund and ₹2,000 handed over should leave ₹2,200", async () => {
    await busyDay();
    expect(await daySheet(db, org.id, deskId, TODAY, NOW + 2 * HOUR_MS)).toMatchObject({ openingPaise: 0, takenPaise: 400000, refundedPaise: 30000, close: null });
    const c = await close({ openingPaise: 50000, handedOverPaise: 200000, countedPaise: 210000, note: "Gave ₹100 change", shownExpectedPaise: 220000 });
    expect(c).toMatchObject({ expectedPaise: 220000, countedPaise: 210000, differencePaise: -10000 });
    // What was left in the drawer is tomorrow's opening cash.
    expect(await daySheet(db, org.id, deskId, TODAY + DAY_MS, NOW + DAY_MS)).toMatchObject({ openingPaise: 210000, takenPaise: 0, close: null, forgottenDays: [] });
  });

  it("asks for a reason when a day starts with other cash than the last count, and tells the owner both", async () => {
    await close({ openingPaise: 500000, countedPaise: 500000, shownExpectedPaise: 500000 }, NOW);
    const tomorrow = { day: TODAY + DAY_MS, openingPaise: 400000, countedPaise: 400000, shownExpectedPaise: 400000 };
    expect((await daySheet(db, org.id, deskId, TODAY + DAY_MS, NOW + DAY_MS)).lastCountPaise).toBe(500000);
    await expect(close(tomorrow, NOW + DAY_MS)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("the last count was ₹5,000") });
    expect((await close({ ...tomorrow, note: "Owner took it home" }, NOW + DAY_MS)).note).toBe("Started with ₹4,000, but the last count was ₹5,000. Owner took it home");
  });

  it("does not stop a sale on dues after the close: no cash moves", async () => {
    await close({}, NOW);
    expect((await sell([], {}, NOW + HOUR_MS)).membership.paidPaise).toBe(0);
    await expect(sell([cash(100)], {}, NOW + HOUR_MS)).rejects.toMatchObject({ status: 409 });
  });

  it("stops when an entry came in after the screen was loaded", async () => {
    await sell([cash(4000)]);
    await expect(close({ shownExpectedPaise: 300000, countedPaise: 300000 })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("₹4,000") });
    expect(await db.select().from(dayCloses)).toHaveLength(0);
  });

  it("closes once on a double tap, and a payment at the same moment is counted or refused", async () => {
    const { customerId } = await sell([cash(3000)]);
    const at = NOW + 8 * HOUR_MS;
    const [a, b, late] = await Promise.allSettled([
      close({ shownExpectedPaise: 300000, countedPaise: 300000 }, at),
      close({ shownExpectedPaise: 300000, countedPaise: 300000 }, at),
      recordPayment(db, { orgId: org.id, staffId: deskId, customerId, amountPaise: 50000, mode: "cash" }, at),
    ]);
    const saved = await db.select().from(dayCloses);
    expect([a, b].filter((r) => r.status === "fulfilled")).toHaveLength(saved.length);
    expect(saved.length).toBeLessThanOrEqual(1);
    if (late.status === "fulfilled") expect(saved).toHaveLength(0);
    else expect(saved[0].expectedPaise).toBe(300000);
  });

  it("stops that person's money entries until the owner reopens the day with a reason", async () => {
    const p = await busyDay();
    const c = await close({ shownExpectedPaise: 370000, countedPaise: 370000 });
    const later = NOW + 9 * HOUR_MS;
    await expect(sell([cash(100)], {}, later)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("closed the day") });
    await expect(cancel(p.id, {}, later)).rejects.toMatchObject({ status: 409 });
    await expect(refund(p.id, 200, { paidBy: deskId }, later)).rejects.toMatchObject({ status: 409 });
    // The owner still has an open day of their own.
    await sell([cash(700)], { staffId: ownerId }, later);
    await reopenDay(db, { orgId: org.id, staffId: ownerId, closeId: c.id, reason: "One sale was missing" }, later);
    await expect(reopenDay(db, { orgId: org.id, staffId: ownerId, closeId: c.id, reason: "Again" }, later)).rejects.toMatchObject({ status: 409 });
    await sell([cash(100)], {}, later);
    const again = await close({ shownExpectedPaise: 380000, countedPaise: 380000 }, later + HOUR_MS);
    expect(again.differencePaise).toBe(0);
    expect(await db.select().from(dayCloses)).toHaveLength(2);
    expect((await db.select().from(auditLog)).at(-1)).toMatchObject({ action: "day_reopened", entityId: c.id, staffId: ownerId, reason: "One sale was missing", before: { expectedPaise: 370000, countedPaise: 370000 } });
  });

  it("keeps a saved count when the owner cancels a payment of that day later", async () => {
    await sell([cash(4000)]);
    const [p] = await allPayments();
    await close({ shownExpectedPaise: 400000, countedPaise: 100000 });
    await cancel(p.id, { staffId: ownerId, isOwner: true }, NOW + DAY_MS);
    expect(await db.select().from(dayCloses)).toMatchObject([{ expectedPaise: 400000, countedPaise: 100000 }]);
  });

  it("can be done late, but not for a day to come or long gone", async () => {
    await sell([cash(1000)], {}, NOW - DAY_MS);
    expect((await daySheet(db, org.id, deskId, TODAY, NOW)).forgottenDays).toEqual([TODAY - DAY_MS]);
    expect(await close({ day: TODAY - DAY_MS, shownExpectedPaise: 100000, countedPaise: 100000 })).toMatchObject({ differencePaise: 0 });
    expect((await daySheet(db, org.id, deskId, TODAY, NOW)).forgottenDays).toEqual([]);
    await expect(close({ day: TODAY + DAY_MS })).rejects.toMatchObject({ status: 400 });
    await expect(close({ day: TODAY - 40 * DAY_MS })).rejects.toMatchObject({ status: 400 });
  });

  it("belongs to one gym", async () => {
    const other = await realGym(db, "org_other");
    const c = await close();
    await expect(reopenDay(db, { orgId: other.org.id, staffId: other.ownerId, closeId: c.id, reason: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(close({ staffId: other.deskId })).rejects.toMatchObject({ status: 404 });
  });
});

describe("UPI, card and bank lines", () => {
  it("carry to the next day until they are ticked", async () => {
    await sell([upi(1000), cash(500)]);
    const [p] = await allPayments();
    const names = async (day: number) => (await daySheet(db, org.id, deskId, day, NOW)).toMatch.map((l) => [l.customerName, l.amountPaise]);
    expect(await names(TODAY)).toEqual([["Asha Rao", 100000]]);
    expect(await names(TODAY + DAY_MS)).toEqual([["Asha Rao", 100000]]);
    await expect(matchPayment(db, { orgId: org.id, staffId: "stf_someone", isOwner: false, paymentId: p.id, isMatched: true })).rejects.toMatchObject({ status: 404 });
    await matchPayment(db, { orgId: org.id, staffId: deskId, isOwner: false, paymentId: p.id, isMatched: true });
    expect(await names(TODAY + DAY_MS)).toEqual([]);
    await matchPayment(db, { orgId: org.id, staffId: ownerId, isOwner: true, paymentId: p.id, isMatched: false });
    expect(await names(TODAY)).toHaveLength(1);
  });

  it("leave the list when the payment is cancelled, and cash is never on it", async () => {
    await sell([upi(1000), cash(500)]);
    const [line, note] = await allPayments();
    await expect(matchPayment(db, { orgId: org.id, staffId: deskId, isOwner: true, paymentId: note.id, isMatched: true })).rejects.toMatchObject({ status: 404 });
    await cancel(line.id);
    expect((await daySheet(db, org.id, deskId, TODAY, NOW)).toMatch).toEqual([]);
  });
});

describe("the owner's report", () => {
  it("adds up to the same total by person and by way of paying", async () => {
    await sell([cash(2000), upi(1000)], { discountPaise: 20000, bonusMonths: 1 });
    await sell([upi(4000)], { staffId: ownerId });
    const wrong = await sell([cash(900)]);
    const list = await allPayments();
    await cancel(list.find((p) => p.customerId === wrong.customerId)!.id);
    await refund(list[0].id, 300, { paidBy: deskId }, NOW + 2 * HOUR_MS);
    await close({ shownExpectedPaise: 170000, countedPaise: 160000 });
    const r = await collections(db, org.id, TODAY, TODAY);
    const sum = (rows: readonly { collectedPaise: number }[]) => rows.reduce((s, x) => s + x.collectedPaise, 0);
    expect(r.total).toEqual({ collectedPaise: 700000, cancelledPaise: 90000, refundedPaise: 30000 });
    expect([sum(r.byStaff), sum(r.byMode)]).toEqual([700000, 700000]);
    expect(r.byStaff.find((s) => s.name === "Dina Desk")).toMatchObject({ collectedPaise: 300000, cancelledPaise: 90000, refundedPaise: 30000, discountPaise: 20000, bonusMonths: 1, differencePaise: -10000 });
    expect(r.closes).toMatchObject([{ staffName: "Dina Desk", differencePaise: -10000 }]);
    expect(r.changes.map((c) => [c.label, c.amountPaise, c.staffName, c.customer?.name])).toEqual([["Money given back", 30000, "Ravi Owner", "Asha Rao"], ["Payment cancelled", 90000, "Dina Desk", "Asha Rao"]]);
    expect(r.unmatched).toHaveLength(2);
    expect((await collections(db, org.id, TODAY - DAY_MS, TODAY - DAY_MS)).total.collectedPaise).toBe(0);
  });

  it("shows nothing of another gym", async () => {
    await sell([upi(1000)]);
    await cancel((await allPayments())[0].id);
    const other = await realGym(db, "org_other");
    expect(await collections(db, other.org.id, TODAY, TODAY)).toMatchObject({ total: { collectedPaise: 0 }, byStaff: [], closes: [], changes: [], unmatched: [] });
  });
});

describe("the member's history", () => {
  it("shows cancelled payments, refunds and who may change what", async () => {
    const { customerId } = await sell([cash(3000), upi(500)]);
    const [first, second] = await allPayments();
    await refund(first.id, 1000);
    await cancel(second.id);
    const at = NOW + 2 * HOUR_MS;
    const forDesk = await memberProfile(db, org.id, customerId, { staffId: deskId, isOwner: false }, at);
    expect(forDesk.payments).toMatchObject([
      { isCancelled: true, cancelReason: "Typed twice", canCancel: false, refundablePaise: 0 },
      { isCancelled: false, refunds: [{ amountPaise: 100000, reason: "Moved away" }], canCancel: false, refundablePaise: 0 },
    ]);
    expect(forDesk.history.map((h) => h.label).sort()).toEqual(["Money given back", "Payment cancelled"]);
    const forOwner = await memberProfile(db, org.id, customerId, { staffId: ownerId, isOwner: true }, at);
    expect(forOwner.payments[1]).toMatchObject({ refundablePaise: 200000 });
  });

  it("is in the export, and an erased person's reasons are cleared", async () => {
    const { customerId } = await sell([cash(3000), upi(500)]);
    const [first, second] = await allPayments();
    await refund(first.id, 1000);
    await cancel(second.id);
    expect((await exportCustomer(db, org.id, customerId))!.refunds).toMatchObject([{ amountPaise: 100000 }]);
    await eraseCustomer(db, org.id, customerId, NOW);
    expect((await allPayments()).map((p) => p.cancelReason)).toEqual([null, null]);
    expect(await db.select().from(refunds)).toMatchObject([{ reason: null, amountPaise: 100000 }]);
    expect((await db.select().from(auditLog)).map((l) => l.reason)).toEqual([null, null]);
  });
});
