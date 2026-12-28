import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { DAY_MS, HOUR_MS, istDateKey, parseIstDateKey } from "@/domain";
import { createMemoryDb, type Db } from "../db/client";
import { auditLog, documents, memberships, orgs, payments, plans } from "../db/schema";
import { resetDb } from "../db/seed";
import { runDailyAutomations } from "./automations";
import { ownerDashboard } from "./dashboard";
import { documentPage } from "./documents";
import { eraseCustomer, memberPage, memberSetConsent } from "./member-page";
import type { Org } from "./org";
import { duesList, recordPayment, undoWriteOff, writeOffDue } from "./payments";
import { savePlan, type Plan } from "./plans";
import { listMembers } from "./roster";
import { sellMembership, type SellInput } from "./sales";
import { realGym } from "./test-gym";

const NOW = Date.UTC(2026, 11, 29, 6, 0); // 29 Dec 2026, 11:30 IST
const day = (key: string) => parseIstDateKey(key)!;
const cash = (rupees: number) => ({ mode: "cash" as const, amountPaise: rupees * 100 });
const upi = (rupees: number) => ({ mode: "upi" as const, amountPaise: rupees * 100 });

let db: Db;
let org: Org;
let ownerId: string;
let deskId: string;
let monthly: Plan;
let yearly: Plan;

beforeAll(async () => {
  db = await createMemoryDb();
});
beforeEach(async () => {
  await resetDb(db);
  ({ org, ownerId, deskId } = await realGym(db, "org_iron", { receiptPrefix: "IRON" }));
  const plan = { durationDays: null, gstBp: 500, active: true };
  monthly = await savePlan(db, org, { ...plan, name: "Monthly", durationMonths: 1, finalPricePaise: 150000 });
  yearly = await savePlan(db, org, { ...plan, name: "Yearly", durationMonths: 12, finalPricePaise: 1000000, admissionPaise: 50000 });
});

let nextPhone = 9100000000;
const person = (name: string) => ({ name, phone: `+91${nextPhone++}`, consentService: true, consentMarketing: false });
const sell = (over: Partial<SellInput> = {}, at = NOW) =>
  sellMembership(db, { orgId: org.id, staffId: deskId, planId: monthly.id, payments: [], ...(over.customerId ? {} : { newCustomer: person("Asha Rao") }), ...over }, at);
const pay = (customerId: string, rupees: number, over: { membershipId?: string; mode?: "cash" | "upi" } = {}, at = NOW + HOUR_MS) =>
  recordPayment(db, { orgId: org.id, staffId: deskId, customerId, amountPaise: rupees * 100, mode: "cash", ...over }, at);
const membership = async (id: string) => (await db.select().from(memberships).where(eq(memberships.id, id)))[0];
const token = (link: string) => link.split("/r/")[1];
const register = async () => {
  await db.update(orgs).set({ gstRegistered: true, gstin: "23ABCDE1234F1Z5" }).where(eq(orgs.id, org.id));
};

/** ₹500 due on a plan that has ended and ₹1,000 on the one running now. */
async function twoDues() {
  const old = await sell({ payments: [cash(1000)] }, NOW - 60 * DAY_MS);
  const current = await sell({ customerId: old.customerId, payments: [cash(500)] }, NOW);
  return { id: old.customerId, old: old.membership.id, current: current.membership.id };
}

describe("a sale", () => {
  it("adds the joining fee, takes the discount off and keeps the rest due", async () => {
    const r = await sell({ planId: yearly.id, discountPaise: 100000, payments: [cash(2000), upi(1000)] });
    expect(r.membership).toMatchObject({ totalPaise: 950000, paidPaise: 300000, duesPaise: 650000 });
    const m = await membership(r.membership.id);
    expect(m).toMatchObject({ admissionPaise: 50000, discountPaise: 100000, gstBp: 0, taxablePaise: 950000, soldBy: deskId });
    expect(istDateKey(m.dueOn!.getTime())).toBe("2027-01-05");
    const rows = await db.select().from(payments).orderBy(asc(payments.invoiceNo));
    expect(rows.map((p) => [p.mode, p.amountPaise, p.invoiceNo])).toEqual([["cash", 200000, "IRON2627-000001"], ["upi", 100000, "IRON2627-000002"]]);
  });

  it("charges the joining fee once per person, and lets staff waive it", async () => {
    const first = await sell({ planId: yearly.id });
    expect(first.membership.totalPaise).toBe(1050000);
    expect((await sell({ planId: yearly.id, customerId: first.customerId }, NOW + HOUR_MS)).membership.totalPaise).toBe(1000000);
    expect((await sell({ planId: yearly.id, newCustomer: person("Ravi Jain"), waiveAdmission: true })).membership.totalPaise).toBe(1000000);
    expect(await db.select().from(auditLog)).toMatchObject([{ action: "joining_fee_waived", after: { waivedPaise: expect.any(Number) } }]);
  });

  it("runs 12+2 from 1 January 2027 to 29 February 2028", async () => {
    const r = await sell({ planId: yearly.id, startOn: day("2027-01-01"), bonusMonths: 2 });
    expect([istDateKey(r.membership.startAt), istDateKey(r.membership.endAt)]).toEqual(["2027-01-01", "2028-02-29"]);
    expect(await membership(r.membership.id)).toMatchObject({ bonusMonths: 2, bonusDays: 0 });
  });

  it("refuses 15% off from the front desk and allows it for the owner, with a reason in the log", async () => {
    const off = { discountPaise: 22500 };
    await expect(sell(off)).rejects.toMatchObject({ status: 403, message: expect.stringContaining("10%") });
    await expect(sell({ ...off, isOwner: true })).rejects.toThrow(/Write why/);
    expect(await db.select().from(memberships)).toHaveLength(0);
    const r = await sell({ ...off, isOwner: true, staffId: ownerId, discountReason: "Old friend of the gym" });
    expect(r.membership.totalPaise).toBe(127500);
    expect(await db.select().from(auditLog)).toMatchObject([{ action: "discount_over_limit", entityId: r.membership.id, staffId: ownerId, reason: "Old friend of the gym", after: { discountPaise: 22500 } }]);
    expect((await sell({ discountPaise: 15000, newCustomer: person("Ravi Jain") })).membership.totalPaise).toBe(135000);
  });

  it("stops when the price changed after the desk opened the form", async () => {
    await savePlan(db, org, { id: monthly.id, name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 180000, gstBp: 500, active: true });
    await expect(sell({ payments: [cash(1500)], shownTotalPaise: 150000 })).rejects.toThrow(/now ₹1,800, not ₹1,500/);
    expect(await db.select().from(payments)).toHaveLength(0);
  });

  it("refuses payments over the total, more than two parts, and wrong dates", async () => {
    await expect(sell({ payments: [cash(1000), upi(501)] })).rejects.toThrow(/more than the total/);
    await expect(sell({ payments: [cash(1), cash(1), cash(1)] })).rejects.toThrow(/2 parts/);
    await expect(sell({ payments: [cash(0)] })).rejects.toThrow(/more than ₹0/);
    await expect(sell({ startOn: day("2026-12-01") })).rejects.toThrow(/7 days back/);
    await expect(sell({ dueOn: day("2027-02-10") })).rejects.toThrow(/after the plan ends/);
    expect(await db.select().from(memberships)).toHaveLength(0);
  });

  it("never overlaps the plan the member already has", async () => {
    const first = await sell();
    await expect(sell({ customerId: first.customerId, planId: yearly.id, startOn: day("2027-01-10") })).rejects.toThrow(/runs till 28 Jan 2027/);
    const next = await sell({ customerId: first.customerId, planId: yearly.id });
    expect(istDateKey(next.membership.startAt)).toBe("2027-01-29");
  });
});

describe("paper numbers", () => {
  it("follow each other when two sales are saved at the same moment", async () => {
    const both = await Promise.all([sell({ newCustomer: person("Asha Rao"), payments: [cash(1500)] }), sell({ newCustomer: person("Ravi Jain"), payments: [upi(1500)] })]);
    expect(both.flatMap((r) => r.papers.map((p) => p.number)).sort()).toEqual(["IRON2627-000001", "IRON2627-000002"]);
  });

  it("skip nothing when a sale fails, and count apart for another gym and another year", async () => {
    await sell({ payments: [cash(1500)] });
    await expect(sell({ newCustomer: person("Ravi Jain"), payments: [cash(1500), upi(100)] })).rejects.toThrow();
    const other = await realGym(db, "org_other");
    const theirs = await savePlan(db, other.org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    const there = await sellMembership(db, { orgId: other.org.id, newCustomer: person("Zoya Khan"), planId: theirs.id, payments: [cash(1000)] }, NOW);
    expect(there.papers[0].number).toBe("RV2627-000001");
    expect((await sell({ newCustomer: person("Ravi Jain"), payments: [cash(1500)] })).papers[0].number).toBe("IRON2627-000002");
    expect((await sell({ newCustomer: person("Ravi Jain"), payments: [cash(1500)] }, day("2027-04-01"))).papers[0].number).toBe("IRON2728-000001");
  });
});

describe("a receipt", () => {
  it("keeps the plan name and price it was made with", async () => {
    const r = await sell({ payments: [cash(1000)] });
    await savePlan(db, org, { id: monthly.id, name: "Silver", durationMonths: 1, durationDays: null, finalPricePaise: 200000, gstBp: 500, active: true });
    await db.update(orgs).set({ name: "New Name Gym" }).where(eq(orgs.id, org.id));
    const page = (await documentPage(db, token(r.papers[0].link)))!;
    expect(page).toMatchObject({ title: "Receipt", number: "IRON2627-000001", customerName: "Asha Rao", totalPaise: 100000, mode: "cash", balancePaise: 50000, gym: { name: "Iron Gym" } });
    expect(page.lines).toEqual([{ label: "Monthly", detail: "29 Dec 2026 to 28 Jan 2027", amountPaise: 100000 }]);
  });

  it("names no GST and no GSTIN at a gym that is not registered", async () => {
    const r = await sell({ payments: [cash(1500)] });
    const page = (await documentPage(db, token(r.papers[0].link)))!;
    expect(r.papers.map((p) => p.title)).toEqual(["Receipt"]);
    expect(page.tax).toBeNull();
    expect(page.gym.gstin).toBeNull();
    expect(JSON.stringify(page)).not.toMatch(/tax invoice/i);
  });

  it("comes with one tax invoice for the full value at a registered gym", async () => {
    await register();
    const r = await sell({ planId: yearly.id, discountPaise: 100000, payments: [cash(2000), upi(1000)] });
    expect(r.papers.map((p) => p.number)).toEqual(["IRON2627T-000001", "IRON2627-000001", "IRON2627-000002"]);
    const invoice = (await documentPage(db, token(r.papers[0].link)))!;
    // ₹9,500 with 5% GST inside: ₹9,047.62 and ₹452.38, half of it each to centre and state.
    expect(invoice).toMatchObject({ title: "Tax invoice", totalPaise: 950000, tax: { taxablePaise: 904762, cgstPaise: 22619, sgstPaise: 22619, serviceCode: "999723" }, gym: { gstin: "23ABCDE1234F1Z5" } });
    expect(invoice.lines.map((l) => [l.label, l.amountPaise])).toEqual([["Yearly", 1000000], ["Discount", -100000], ["Joining fee", 50000]]);
    const receipt = (await documentPage(db, token(r.papers[1].link)))!;
    expect(receipt).toMatchObject({ title: "Receipt", tax: null, against: ["IRON2627T-000001"], totalPaise: 200000 });
    // A later payment gets a receipt, and no second invoice.
    const later = await pay(r.customerId, 500);
    expect(later.papers.map((p) => p.title)).toEqual(["Receipt"]);
    expect(await db.select().from(documents).where(eq(documents.kind, "tax_invoice"))).toHaveLength(1);
  });

  it("opens only with its own link, and loses the name when the person is erased", async () => {
    const r = await sell({ discountPaise: 10000, discountReason: "Cousin of Asha", payments: [cash(1400)] });
    expect((await membership(r.membership.id)).discountReason).toBe("Cousin of Asha");
    const key = token(r.papers[0].link);
    expect(key.length).toBeGreaterThanOrEqual(22);
    expect(await documentPage(db, "guess")).toBeNull();
    await eraseCustomer(db, org.id, r.customerId, NOW);
    expect(JSON.stringify(await documentPage(db, key))).not.toMatch(/Asha|Rao/);
    expect((await membership(r.membership.id)).discountReason).toBeNull();
  });

  it("is listed on the member's own page", async () => {
    const r = await sell({ payments: [cash(1500)] });
    const m = (await listMembers(db, org.id, NOW)).find((x) => x.id === r.customerId)!;
    expect((await memberPage(db, m.accessToken, NOW)).papers).toMatchObject([{ number: "IRON2627-000001", totalPaise: 150000 }]);
  });
});

describe("dues", () => {
  it("₹1,200 clears the ₹500 on the old plan and leaves ₹300", async () => {
    const m = await twoDues();
    const r = await pay(m.id, 1200);
    expect(r.duesPaise).toBe(30000);
    expect((await duesList(db, org.id, NOW)).map((d) => d.lines.map((l) => [l.membershipId, l.duePaise]))).toEqual([[[m.current, 30000]]]);
  });

  it("can be paid on the plan that staff picked", async () => {
    const m = await twoDues();
    await pay(m.id, 1000, { membershipId: m.current });
    expect((await duesList(db, org.id, NOW))[0].lines.map((l) => [l.membershipId, l.duePaise])).toEqual([[m.old, 50000]]);
    await expect(pay(m.id, 501, { membershipId: m.old, mode: "upi" })).rejects.toThrow(/no more than the dues/);
  });

  it("add up to the dashboard total, expired members included", async () => {
    await twoDues();
    const lapsed = await sell({ newCustomer: person("Old Member"), payments: [cash(1100)] }, NOW - 90 * DAY_MS);
    const list = await duesList(db, org.id, NOW);
    expect(list.find((d) => d.customerId === lapsed.customerId)).toMatchObject({ duesPaise: 40000, group: "over_30" });
    const dashboard = await ownerDashboard(db, org.id, NOW);
    expect(dashboard.duesTotal).toBe(190000);
    expect(list.reduce((s, d) => s + d.duesPaise, 0)).toBe(190000);
    expect((await listMembers(db, org.id, NOW)).reduce((s, m) => s + m.duesPaise, 0)).toBe(190000);
  });

  it("are grouped by days past the due date", async () => {
    const at = (daysAgo: number, name: string) => sell({ newCustomer: person(name) }, NOW - daysAgo * DAY_MS);
    await at(0, "New Sale");
    await at(8, "Late One");
    await at(20, "Late Thirteen");
    await at(50, "Late Fifty");
    expect((await duesList(db, org.id, NOW)).map((d) => [d.name, d.late, d.group])).toEqual([
      ["Late Fifty", 43, "over_30"],
      ["Late Thirteen", 13, "to_30"],
      ["Late One", 1, "to_7"],
      ["New Sale", 0, "not_late"],
    ]);
  });

  it("take one payment when Save is tapped twice, and a real second one later", async () => {
    const m = await twoDues();
    const taps = await Promise.allSettled([pay(m.id, 300), pay(m.id, 300)]);
    expect(taps.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(pay(m.id, 300, {}, NOW + HOUR_MS + 10_000)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("a moment ago") });
    expect((await pay(m.id, 300, {}, NOW + 2 * HOUR_MS)).duesPaise).toBe(90000);
  });

  it("are written off by the owner with a reason, and can come back", async () => {
    const m = await twoDues();
    const input = { orgId: org.id, staffId: ownerId, membershipId: m.old };
    expect(await writeOffDue(db, { ...input, reason: "Moved to another city" }, NOW)).toEqual({ writtenOffPaise: 50000 });
    expect((await ownerDashboard(db, org.id, NOW)).duesTotal).toBe(100000);
    await expect(writeOffDue(db, { ...input, reason: "Again" }, NOW)).rejects.toMatchObject({ status: 409 });
    await undoWriteOff(db, { ...input, reason: "Came back and will pay" }, NOW + HOUR_MS);
    expect((await ownerDashboard(db, org.id, NOW)).duesTotal).toBe(150000);
    const log = await db.select().from(auditLog).orderBy(asc(auditLog.createdAt));
    expect(log.map((l) => [l.action, l.before, l.after, l.reason])).toEqual([
      ["write_off", { duePaise: 50000 }, { duePaise: 0 }, "Moved to another city"],
      ["write_off_undone", { duePaise: 0 }, { duePaise: 50000 }, "Came back and will pay"],
    ]);
  });

  it("write off once when the owner taps twice", async () => {
    const m = await twoDues();
    const tap = () => writeOffDue(db, { orgId: org.id, staffId: ownerId, membershipId: m.old, reason: "Left" }, NOW);
    expect((await Promise.allSettled([tap(), tap()])).map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await membership(m.old)).writtenOffPaise).toBe(50000);
  });

  it("are closed to another gym", async () => {
    const m = await twoDues();
    const other = await realGym(db, "org_other");
    expect(await duesList(db, other.org.id, NOW)).toEqual([]);
    await expect(recordPayment(db, { orgId: other.org.id, customerId: m.id, amountPaise: 100, mode: "cash" }, NOW)).rejects.toMatchObject({ status: 404 });
    for (const change of [writeOffDue, undoWriteOff]) await expect(change(db, { orgId: other.org.id, staffId: other.ownerId, membershipId: m.old, reason: "x" }, NOW)).rejects.toMatchObject({ status: 404 });
    const theirs = await savePlan(db, other.org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    await expect(sell({ planId: theirs.id })).rejects.toMatchObject({ status: 404 });
    await expect(sellMembership(db, { orgId: other.org.id, customerId: m.id, planId: theirs.id, payments: [] }, NOW)).rejects.toMatchObject({ status: 404 });
    expect((await ownerDashboard(db, org.id, NOW)).duesTotal).toBe(150000);
  });

  it("are not chased before their due date", async () => {
    const r = await sell({ payments: [cash(500)] });
    const m = (await listMembers(db, org.id, NOW)).find((x) => x.id === r.customerId)!;
    await memberSetConsent(db, m.accessToken, "service", true, NOW);
    expect((await runDailyAutomations(db, org.id, NOW)).byTemplate.dues).toBeUndefined();
    expect((await runDailyAutomations(db, org.id, NOW + 7 * DAY_MS)).byTemplate.dues).toBe(1);
  });
});

describe("rows from before due dates and receipts", () => {
  it("still count as dues from the first day of the plan, and can be paid", async () => {
    const r = await sell({}, NOW - 3 * DAY_MS);
    await db.update(memberships).set({ dueOn: null, gstBp: null, taxablePaise: null, soldBy: null }).where(eq(memberships.id, r.membership.id));
    expect((await duesList(db, org.id, NOW))[0]).toMatchObject({ late: 3, group: "to_7", duesPaise: 150000 });
    expect((await pay(r.customerId, 1500)).duesPaise).toBe(0);
    expect(await db.select().from(plans).where(and(eq(plans.orgId, org.id), eq(plans.admissionPaise, 0)))).toHaveLength(1);
  });
});
