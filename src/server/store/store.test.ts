import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { desc, eq } from "drizzle-orm";
import { DAY_MS, expectedCash, HOUR_MS, planPrice, reminderStage, startOfDayIST } from "@/domain";
import { createMemoryDb, type Db } from "../db/client";
import { checkIns, customers, memberships, orgs, outbox, paymentAllocations, payments, plans, staff } from "../db/schema";
import { resetDb, seedDemo, DEMO } from "../db/seed";
import { demoStaffSession, requestOtp, verifyOtp } from "./auth";
import { runDailyAutomations, nudgeAtRisk, listOutbox } from "./automations";
import { deskCheckIn, punchCards, selfCheckIn, todayAttendance } from "./checkins";
import { collections } from "./collections";
import { consentState } from "./customers";
import { ownerDashboard } from "./dashboard";
import { daySheet } from "./day-close";
import { eraseCustomer, exportCustomer, memberPage, memberSetConsent } from "./member-page";
import { freezeMembership } from "./memberships";
import { recordPayment } from "./payments";
import { sellMembership, simulateMemberPayment } from "./sales";
import { bookPt, commissionReport, freeSlots, memberBookPt, setPtStatus } from "./pt";
import { atRiskMembers, listLeads, listMembers, moveLead } from "./roster";
import { claimTrial } from "./trials";

const NOW = Date.UTC(2026, 10, 25, 6, 0); // 25 Nov 2026, 11:30 IST
let db: Db;
let orgId: string;
let org: typeof orgs.$inferSelect;

beforeAll(async () => {
  db = await createMemoryDb();
});

beforeEach(async () => {
  await resetDb(db);
  ({ orgId } = await seedDemo(db, NOW));
  [org] = await db.select().from(orgs).where(eq(orgs.id, orgId));
});

const monthly = async () => (await db.select().from(plans).where(eq(plans.orgId, orgId))).find((p) => p.name === "Monthly")!;

describe("seed", () => {
  it("creates a demo gym with a realistic spread", async () => {
    const d = await ownerDashboard(db, orgId, NOW);
    expect(org.isDemo).toBe(true);
    expect(d.activeMembers).toBeGreaterThan(30);
    expect(d.expiringIn7.length).toBeGreaterThanOrEqual(6);
    expect(d.atRiskCount).toBeGreaterThan(2);
    expect(d.attendance.trend).toHaveLength(14);
    expect(d.leads.open).toBeGreaterThan(0);
  });

  it("has a closed yesterday, money taken today and one cancelled payment", async () => {
    const today = startOfDayIST(NOW);
    const [desk] = await db.select().from(staff).where(eq(staff.phone, DEMO.desk.phone));
    const report = await collections(db, orgId, today - DAY_MS, today);
    expect(report.closes).toMatchObject([{ staffName: DEMO.desk.name, differencePaise: -10000 }]);
    expect(report.changes.map((c) => c.label)).toEqual(["Payment cancelled"]);
    const sheet = await daySheet(db, orgId, desk.id, today, NOW);
    expect(sheet).toMatchObject({ close: null, takenPaise: 200000, forgottenDays: [] });
    // Yesterday's UPI payment was not ticked, so it is on today's list too.
    expect(sheet.toMatch.length).toBeGreaterThanOrEqual(2);
    // The close shows the same cash as the payments it was made from, and paid amounts still add up.
    const y = await daySheet(db, orgId, desk.id, today - DAY_MS, NOW);
    expect(y.close!.expectedPaise).toBe(expectedCash({ openingPaise: y.close!.openingPaise, takenPaise: y.takenPaise, refundedPaise: y.refundedPaise, handedOverPaise: y.close!.handedOverPaise }));
    const good = (await db.select().from(payments)).filter((p) => p.status === "ok").reduce((s, p) => s + p.amountPaise, 0);
    expect(good).toBe((await db.select().from(memberships)).reduce((s, m) => s + m.paidPaise, 0));
  });
});

describe("walk-in trial QR", () => {
  it("captures a lead with separate consents and sends the pass only with service consent", async () => {
    const r = await claimTrial(db, { trialToken: org.trialToken, name: "Rohit Kumar", phone: "+919000011111", consentService: true, consentMarketing: false }, NOW);
    expect(r).toMatchObject({ outcome: "issued", whatsapp: "sent" });
    const leads = await listLeads(db, orgId);
    const lead = leads.find((l) => l.phone === "+919000011111")!;
    expect(lead.trialCode).toMatch(/^TRY-\d{4}$/);
    expect(lead.stage).toBe("new");
    expect(lead.consent).toEqual({ service: true, marketing: false });

    const r2 = await claimTrial(db, { trialToken: org.trialToken, name: "Silent Lead", phone: "+919000022222", consentService: false, consentMarketing: false }, NOW);
    expect(r2).toMatchObject({ outcome: "issued", whatsapp: "skipped" });
  });

  it("keeps the same pass on a repeat scan today and gives no second trial later", async () => {
    const input = { trialToken: org.trialToken, name: "Rohit Kumar", phone: "+919000011111", consentService: true, consentMarketing: true };
    const code = async () => (await listLeads(db, orgId)).find((l) => l.phone === "+919000011111")!.trialCode;
    await claimTrial(db, input, NOW);
    const first = await code();
    expect((await claimTrial(db, input, NOW + HOUR_MS)).outcome).toBe("still_valid");
    expect((await claimTrial(db, input, NOW + 5 * DAY_MS)).outcome).toBe("used_recently");
    expect(await code()).toBe(first);
  });

  it("never lets the public form change a choice that is already on file", async () => {
    const input = { trialToken: org.trialToken, name: "Rohit Kumar", phone: "+919000011111" };
    await claimTrial(db, { ...input, consentService: true, consentMarketing: false }, NOW);
    const lead = (await listLeads(db, orgId)).find((l) => l.phone === input.phone)!;
    // Long after the first pass a stranger types the same phone with the opposite answers.
    const later = NOW + 200 * DAY_MS;
    expect((await claimTrial(db, { ...input, consentService: false, consentMarketing: true }, later)).outcome).toBe("issued");
    expect(await consentState(db, orgId, lead.id)).toEqual({ service: true, marketing: false });
  });

  it("rejects a bad token and existing members", async () => {
    await expect(claimTrial(db, { trialToken: "nope", name: "X Y", phone: "+919000011111", consentService: false, consentMarketing: false }, NOW)).rejects.toThrow(/not found/);
    const [m] = await db.select().from(customers).where(eq(customers.kind, "member")).limit(1);
    expect((await claimTrial(db, { trialToken: org.trialToken, name: "X Y", phone: m.phone, consentService: false, consentMarketing: false }, NOW)).outcome).toBe("already_member");
  });

  it("checks a trial lead in at the desk once and marks them visited", async () => {
    await claimTrial(db, { trialToken: org.trialToken, name: "Rohit Kumar", phone: "+919000011111", consentService: true, consentMarketing: false }, NOW);
    const find = async () => (await listLeads(db, orgId)).find((l) => l.phone === "+919000011111")!;
    const r = await deskCheckIn(db, orgId, (await find()).id, NOW + HOUR_MS);
    expect(r.result).toBe("checked_in");
    const lead = await find();
    expect(lead.stage).toBe("visited");
    expect(lead.trialUsed).toBe(true);
    const next = await deskCheckIn(db, orgId, lead.id, NOW + 2 * DAY_MS);
    expect(next.result).toBe("expired");
  });
});

describe("entrance QR check-in", () => {
  it("checks in an active member, dedupes rapid rescans, and appears live", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "active")!;
    const r = await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: m.accessToken }, NOW);
    expect(r.result).toBe("checked_in");
    const again = await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: m.accessToken }, NOW + 10 * 60_000);
    expect(again.result).toBe("already");
    const live = await todayAttendance(db, orgId, NOW + 11 * 60_000);
    expect(live.filter((c) => c.customerId === m.id && c.at >= NOW)).toHaveLength(1);
  });

  it("refuses expired members and points them to renewal", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expired")!;
    const r = await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: m.accessToken }, NOW);
    expect(r.result).toBe("expired");
    if (r.result === "expired") expect(r.memberUrl).toContain(`/m/${m.accessToken}`);
  });

  it("does not accept another gym's member token or an unknown one", async () => {
    const other = await seedDemo(db, NOW);
    const [theirs] = await listMembers(db, other.orgId, NOW);
    expect((await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: theirs.accessToken }, NOW)).result).toBe("not_found");
    expect((await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: "stale" }, NOW)).result).toBe("not_found");
    await expect(selfCheckIn(db, { checkinToken: "bad", accessToken: theirs.accessToken }, NOW)).rejects.toThrow();
  });

  it("keeps frozen members out at the QR and at the desk, and says when they are back", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "active")!;
    await db.delete(checkIns).where(eq(checkIns.customerId, m.id));
    // Checked in this morning, then frozen: a rescan must not read as "already in".
    await deskCheckIn(db, orgId, m.id, NOW);
    await freezeMembership(db, orgId, m.membership!.id, 10, NOW + HOUR_MS);
    const back = startOfDayIST(NOW) + 10 * DAY_MS;
    for (const at of [NOW + 2 * HOUR_MS, back - 1]) {
      expect(await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: m.accessToken }, at)).toMatchObject({ result: "frozen", backOn: back });
      expect(await deskCheckIn(db, orgId, m.id, at)).toMatchObject({ result: "frozen", backOn: back });
    }
    expect(await db.select().from(checkIns).where(eq(checkIns.customerId, m.id))).toHaveLength(1);
    expect((await deskCheckIn(db, orgId, m.id, back)).result).toBe("checked_in");
  });

  it("keeps a frozen member out after an early renewal too", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expiring" && x.membership.daysToExpiry === 3)!;
    await sellMembership(db, { orgId, customerId: m.id, planId: (await monthly()).id, payments: [] }, NOW);
    await freezeMembership(db, orgId, m.membership!.id, 5, NOW);
    expect((await deskCheckIn(db, orgId, m.id, NOW)).result).toBe("frozen");
  });

  it("supports desk check-in", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "active")!;
    expect((await deskCheckIn(db, orgId, m.id, NOW)).result).toBe("checked_in");
    const [row] = await db.select().from(checkIns).where(eq(checkIns.customerId, m.id)).orderBy(checkIns.at);
    expect(row).toBeDefined();
  });
});

describe("memberships, payments and dues", () => {
  it("converts a lead into a member with server-side pricing, the joining fee and a receipt", async () => {
    await claimTrial(db, { trialToken: org.trialToken, name: "Rohit Kumar", phone: "+919000011111", consentService: true, consentMarketing: false }, NOW);
    const lead = (await listLeads(db, orgId)).find((l) => l.phone === "+919000011111")!;
    const plan = await monthly();
    const total = planPrice(org, plan).total + 50000;
    await expect(sellMembership(db, { orgId, customerId: lead.id, planId: plan.id, payments: [{ mode: "cash", amountPaise: total + 1 }] }, NOW)).rejects.toThrow();
    const r = await sellMembership(db, { orgId, customerId: lead.id, planId: plan.id, payments: [{ mode: "cash", amountPaise: 100000 }] }, NOW);
    expect(r.papers.map((p) => [p.title, p.number])).toEqual([["Receipt", expect.stringMatching(/^KFF2627-\d{6}$/)]]);
    expect(r.membership.duesPaise).toBe(total - 100000);
    expect(r.membership.daysToExpiry).toBe(29);
    const [c] = await db.select().from(customers).where(eq(customers.id, lead.id));
    expect(c.kind).toBe("member");
    expect(c.leadStage).toBe("converted");

    const pay = await recordPayment(db, { orgId, customerId: lead.id, amountPaise: total - 100000, mode: "upi" }, NOW);
    expect(pay.duesPaise).toBe(0);
    await expect(recordPayment(db, { orgId, customerId: lead.id, amountPaise: 100, mode: "upi" }, NOW)).rejects.toThrow(/Nothing is due/);
  });

  it("renews early from the current end date (no lost days)", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expiring" && x.membership.daysToExpiry === 3)!;
    const before = m.membership!.endAt;
    const plan = await monthly();
    const r = await sellMembership(db, { orgId, customerId: m.id, planId: plan.id, payments: [{ mode: "upi", amountPaise: planPrice(org, plan).total }] }, NOW);
    expect(r.isRenewal).toBe(true);
    expect(r.membership.startAt).toBe(before + DAY_MS);
    const after = (await listMembers(db, orgId, NOW)).find((x) => x.id === m.id)!;
    expect(after.membership!.status).toBe("active");
    expect(after.membership!.daysToExpiry).toBe(33);
    // The entrance check-in screen agrees with the member page.
    const scan = await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: m.accessToken }, NOW);
    expect(scan).toMatchObject({ kind: "member", status: "active", daysToExpiry: 33 });
  });

  it("treats the same plan sold twice within seconds as a second tap", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expired")!;
    const sale = { orgId, customerId: m.id, planId: (await monthly()).id, payments: [] };
    const taps = await Promise.allSettled([sellMembership(db, sale, NOW), sellMembership(db, sale, NOW + 400)]);
    expect(taps.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(sellMembership(db, sale, NOW + 5_000)).rejects.toThrow(/a moment ago/);
    expect((await sellMembership(db, sale, NOW + HOUR_MS)).isRenewal).toBe(true);
  });

  it("renews from the member page via simulated UPI payment", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expired")!;
    const page = await memberPage(db, m.accessToken, NOW);
    expect(page.plans[0].upi).toMatch(/^upi:\/\/pay\?pa=kesariforge\.demo%40okdemo/);
    await simulateMemberPayment(db, m.accessToken, page.plans[0].id, NOW);
    const after = await memberPage(db, m.accessToken, NOW);
    expect(after.membership!.status).toBe("active");
    const msgs = await listOutbox(db, orgId);
    expect(msgs.some((x) => x.template === "payment_receipt" && x.to === m.phone)).toBe(true);
  });

  it("freezes a membership", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "active")!;
    const f = await freezeMembership(db, orgId, m.membership!.id, 10, NOW);
    expect(f.status).toBe("frozen");
    expect(f.endAt - m.membership!.endAt).toBe(10 * DAY_MS);
  });
});

describe("GST", () => {
  const quotes = async (at: number) => {
    const plan = await monthly();
    const [m, other] = (await listMembers(db, orgId, at)).filter((x) => x.membership?.planId === plan.id && x.membership.status === "expired");
    const sale = await sellMembership(db, { orgId, customerId: m.id, planId: plan.id, payments: [] }, at);
    const page = await memberPage(db, other.accessToken, at);
    await simulateMemberPayment(db, other.accessToken, plan.id, at);
    const [renewal] = await db.select().from(payments).where(eq(payments.customerId, other.id)).orderBy(desc(payments.paidAt)).limit(1);
    await db.update(memberships).set({ endAt: new Date(startOfDayIST(at) + 7 * DAY_MS) }).where(eq(memberships.id, sale.membership.id));
    await memberSetConsent(db, m.accessToken, "service", true, at);
    await runDailyAutomations(db, orgId, at);
    const reminder = (await listOutbox(db, orgId, 500)).find((x) => x.template === "renewal_T-7" && x.to === m.phone)!;
    return { sale: sale.membership.totalPaise, page: page.plans.find((p) => p.id === plan.id)!, renewal: renewal.amountPaise, reminder: reminder.body };
  };

  it("is not charged anywhere by a gym with no GSTIN", async () => {
    await db.update(plans).set({ pricePaise: 100000, finalPricePaise: null, gstBp: 500 }).where(eq(plans.id, (await monthly()).id));
    const q = await quotes(NOW);
    expect(q).toMatchObject({ sale: 100000, renewal: 100000, page: { totalPaise: 100000, gstPaise: 0 } });
    expect(q.page.upi).toContain("am=1000.00");
    expect(q.reminder).toContain("₹1,000 ");
  });

  it("is charged at the plan's rate everywhere once the gym has a GSTIN", async () => {
    await db.update(orgs).set({ gstRegistered: true, gstin: "23ABCDE1234F1Z5" }).where(eq(orgs.id, orgId));
    await db.update(plans).set({ pricePaise: 100000, finalPricePaise: null, gstBp: 500 }).where(eq(plans.id, (await monthly()).id));
    const q = await quotes(NOW);
    expect(q).toMatchObject({ sale: 105000, renewal: 105000, page: { totalPaise: 105000, gstPaise: 5000 } });
    expect(q.page.upi).toContain("am=1050.00");
    expect(q.reminder).toContain("₹1,050 ");
  });

  it("leaves the demo gym with round prices", async () => {
    const m = (await listMembers(db, orgId, NOW))[0];
    const page = await memberPage(db, m.accessToken, NOW);
    expect(page.plans.map((p) => p.totalPaise)).toEqual([160000, 440000, 800000, 1400000]);
  });
});

describe("dues over every membership", () => {
  /** ₹500 due on an expired plan and ₹1,000 on the current one. */
  async function memberWithTwoDues() {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expired" && x.duesPaise === 0)!;
    const old = m.membership!;
    await db.update(memberships).set({ paidPaise: old.totalPaise - 50000 }).where(eq(memberships.id, old.id));
    const plan = await monthly();
    const total = planPrice(org, plan).total;
    const sale = await sellMembership(db, { orgId, customerId: m.id, planId: plan.id, payments: [{ mode: "cash", amountPaise: total - 100000 }] }, NOW);
    return { id: m.id, phone: m.phone, accessToken: m.accessToken, old: old.id, current: sale.membership.id };
  }
  const dueOn = async (membershipId: string) => {
    const [m] = await db.select().from(memberships).where(eq(memberships.id, membershipId));
    return m.totalPaise - m.paidPaise;
  };

  it("shows one figure at the desk, on the member page and at check-in", async () => {
    const m = await memberWithTwoDues();
    expect((await listMembers(db, orgId, NOW)).find((x) => x.id === m.id)!.duesPaise).toBe(150000);
    const page = await memberPage(db, m.accessToken, NOW);
    expect(page.duesPaise).toBe(150000);
    expect(page.duesUpi).toContain("am=1500.00");
    expect(await deskCheckIn(db, orgId, m.id, NOW)).toMatchObject({ duesPaise: 150000 });
  });

  it("clears the oldest due first, with one payment, one receipt and the split kept", async () => {
    const m = await memberWithTwoDues();
    const before = (await db.select().from(payments).where(eq(payments.customerId, m.id))).length;
    const [desk] = await db.select().from(staff).where(eq(staff.phone, DEMO.desk.phone));
    const r = await recordPayment(db, { orgId, customerId: m.id, amountPaise: 120000, mode: "upi", staffId: desk.id }, NOW + 1000);
    expect(r.duesPaise).toBe(30000);
    expect([await dueOn(m.old), await dueOn(m.current)]).toEqual([0, 30000]);
    const rows = (await db.select().from(payments).where(eq(payments.customerId, m.id)).orderBy(payments.invoiceNo)).slice(before);
    expect(rows.map((p) => [p.membershipId, p.amountPaise])).toEqual([[null, 120000]]);
    expect(rows.map((p) => p.invoiceNo)).toEqual(r.papers.map((p) => p.number));
    const split = await db.select().from(paymentAllocations).where(eq(paymentAllocations.paymentId, rows[0].id));
    expect(split.map((a) => [a.membershipId, a.amountPaise]).sort()).toEqual([[m.old, 50000], [m.current, 70000]].sort());
  });

  it("refuses to take more than is owed, and records nothing", async () => {
    const m = await memberWithTwoDues();
    const before = await db.select().from(payments);
    await expect(recordPayment(db, { orgId, customerId: m.id, amountPaise: 150001, mode: "upi" }, NOW)).rejects.toThrow(/no more than the dues/);
    expect(await db.select().from(payments)).toHaveLength(before.length);
    expect([await dueOn(m.old), await dueOn(m.current)]).toEqual([50000, 100000]);
  });

  it("does not let two payments at the same moment clear the same due twice", async () => {
    const m = await memberWithTwoDues();
    const pay = () => recordPayment(db, { orgId, customerId: m.id, amountPaise: 150000, mode: "upi" as const }, NOW);
    const done = await Promise.allSettled([pay(), pay()]);
    expect(done.filter((d) => d.status === "fulfilled")).toHaveLength(1);
    expect([await dueOn(m.old), await dueOn(m.current)]).toEqual([0, 0]);
  });

  it("refuses another gym's member", async () => {
    const other = await seedDemo(db, NOW);
    const m = await memberWithTwoDues();
    await expect(recordPayment(db, { orgId: other.orgId, customerId: m.id, amountPaise: 100, mode: "upi" }, NOW)).rejects.toThrow(/not found/);
  });

  it("counts expired members on the dashboard", async () => {
    await memberWithTwoDues();
    const lapsed = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expired" && x.duesPaise > 0)!;
    expect(lapsed).toBeDefined();
    const all = await db.select().from(memberships).where(eq(memberships.orgId, orgId));
    expect((await ownerDashboard(db, orgId, NOW)).duesTotal).toBe(all.reduce((s, m) => s + m.totalPaise - m.paidPaise, 0));
  });

  it("reminds expired members, and quotes the whole balance", async () => {
    const m = await memberWithTwoDues();
    const lapsed = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expired" && x.duesPaise > 0)!;
    for (const x of [m, lapsed]) await memberSetConsent(db, x.accessToken, "service", true, NOW);
    await runDailyAutomations(db, orgId, NOW);
    const dues = (await listOutbox(db, orgId, 500)).filter((x) => x.template === "dues");
    expect(dues.find((x) => x.to === m.phone)!.body).toContain("₹1,500 ");
    expect(dues.some((x) => x.to === lapsed.phone)).toBe(true);
  });

  it("clears everything from the member page's demo payment", async () => {
    const m = await memberWithTwoDues();
    await simulateMemberPayment(db, m.accessToken, null, NOW);
    expect((await memberPage(db, m.accessToken, NOW)).duesPaise).toBe(0);
  });
});

describe("the price in a renewal reminder", () => {
  /** The T-7 message to one Monthly member who agreed to updates. */
  async function reminder(change: (plan: typeof plans.$inferSelect) => Promise<unknown>) {
    const plan = await monthly();
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.planId === plan.id && reminderStage(x.membership.daysToExpiry)?.stage === "T-7")!;
    await memberSetConsent(db, m.accessToken, "service", true, NOW);
    await change(plan);
    await runDailyAutomations(db, orgId, NOW);
    return (await listOutbox(db, orgId, 500)).find((x) => x.template === "renewal_T-7" && x.to === m.phone)!.body;
  }

  it("follows the member's own plan, not another plan with the same name", async () => {
    const body = await reminder(async (plan) => {
      await db.update(plans).set({ name: "Monthly 2027", finalPricePaise: 170000 }).where(eq(plans.id, plan.id));
      await db.insert(plans).values({ ...plan, id: "pln_lookalike", durationDays: 1, finalPricePaise: 99900 });
    });
    expect(body).toContain("₹1,700 ");
  });

  it("is left out when the plan is no longer sold", async () => {
    const body = await reminder((plan) => db.update(plans).set({ active: false }).where(eq(plans.id, plan.id)));
    expect(body).not.toContain("₹");
    expect(body).toContain("/m/");
  });
});

describe("reminders and consent", () => {
  it("sends each renewal stage once and respects consent", async () => {
    const run = await runDailyAutomations(db, orgId, NOW);
    expect(run.sent).toBeGreaterThan(0);
    expect(run.byTemplate["renewal_T-7"]).toBeGreaterThan(0);
    const again = await runDailyAutomations(db, orgId, NOW + HOUR_MS);
    expect(again.sent).toBe(0);
    expect(again.alreadySent).toBe(run.sent + run.skippedNoConsent);

    const rows = await db.select().from(outbox).where(eq(outbox.orgId, orgId));
    for (const r of rows.filter((x) => x.status === "sent")) {
      const c = await consentState(db, orgId, r.customerId!);
      expect(r.category === "marketing" ? c.marketing : c.service).toBe(true);
    }
    const upi = rows.find((r) => r.template === "renewal_T-7")!;
    expect(upi.body).toContain("/m/");
  });

  it("lets a member opt out of marketing from their page; marketing then is not sent", async () => {
    const risk = await atRiskMembers(db, orgId, NOW);
    const target = risk[0];
    await memberSetConsent(db, target.accessToken, "marketing", false, NOW);
    const r = await nudgeAtRisk(db, orgId, target.id, "stf_x", NOW);
    expect(r.result).toBe("skipped");
    await memberSetConsent(db, target.accessToken, "marketing", true, NOW + 1);
    const r2 = await nudgeAtRisk(db, orgId, target.id, "stf_x", NOW + DAY_MS);
    expect(r2.result).toBe("sent");
  });
});

describe("churn", () => {
  it("flags idle, dropped and low-attendance new members", async () => {
    const risk = await atRiskMembers(db, orgId, NOW);
    const rules = new Set(risk.flatMap((r) => r.rules));
    expect(rules.has("no_visit_7d")).toBe(true);
    expect(rules.has("new_member_low")).toBe(true);
    expect(risk[0].score).toBeGreaterThanOrEqual(risk.at(-1)!.score);
    // A check-in clears the idle flag.
    const idle = risk.find((r) => r.rules.includes("no_visit_7d") && !r.rules.includes("new_member_low"))!;
    await deskCheckIn(db, orgId, idle.id, NOW);
    const after = await atRiskMembers(db, orgId, NOW + 1000);
    expect(after.find((r) => r.id === idle.id)?.rules ?? []).not.toContain("no_visit_7d");
  });
});

describe("PT booking", () => {
  it("books, prevents double-booking, and reports commission", async () => {
    const [trainer] = await db.select().from(staff).where(eq(staff.role, "trainer")).orderBy(staff.name);
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "active")!;
    const tomorrow = startOfDayIST(NOW) + DAY_MS;
    const slots = await freeSlots(db, orgId, trainer.id, tomorrow, NOW);
    const at = slots.at(-1)!;
    const b = await bookPt(db, { orgId, trainerId: trainer.id, customerId: m.id, startsAt: at, via: "desk" }, NOW);
    expect(b.pricePaise).toBe(trainer.ptRatePaise);
    await expect(memberBookPt(db, m.accessToken, trainer.id, at, NOW)).rejects.toThrow(/Trainer is already booked/);
    expect(await freeSlots(db, orgId, trainer.id, tomorrow, NOW)).not.toContain(at);
    await setPtStatus(db, orgId, b.id, "done");
    await expect(setPtStatus(db, orgId, b.id, "cancelled")).rejects.toThrow(/already done/);
    const report = await commissionReport(db, orgId, startOfDayIST(NOW) - 30 * DAY_MS, NOW + 3 * DAY_MS);
    const mine = report.find((r) => r.trainerId === trainer.id)!;
    expect(mine.commissionPaise).toBe(Math.round((mine.revenuePaise * trainer.commissionBp) / 10_000));
  });

  it("refuses PT for leads", async () => {
    const [trainer] = await db.select().from(staff).where(eq(staff.role, "trainer"));
    const lead = (await listLeads(db, orgId))[0];
    await expect(bookPt(db, { orgId, trainerId: trainer.id, customerId: lead.id, startsAt: startOfDayIST(NOW) + DAY_MS + 8 * HOUR_MS, via: "desk" }, NOW)).rejects.toThrow(/PT is for members/);
  });
});

describe("leads", () => {
  it("moves leads through allowed stages only", async () => {
    const lead = (await listLeads(db, orgId)).find((l) => l.stage === "new")!;
    await moveLead(db, orgId, lead.id, "contacted");
    await expect(moveLead(db, orgId, lead.id, "converted")).rejects.toThrow(/Sell a plan/);
  });
});

describe("punch cards", () => {
  it("stamps each member's check-in days for the last four weeks", async () => {
    const [a, b] = await listMembers(db, orgId, NOW);
    await db.delete(checkIns).where(eq(checkIns.customerId, a.id));
    await deskCheckIn(db, orgId, a.id, NOW);
    const cards = await punchCards(db, orgId, [a.id, b.id], NOW);
    expect(cards.get(a.id)).toHaveLength(28);
    expect(cards.get(a.id)!.filter((d) => d.visited)).toEqual([{ date: "2026-11-25", visited: true, isToday: true }]);
    expect(cards.get(b.id)).toHaveLength(28);
    expect((await punchCards(db, orgId, [], NOW)).size).toBe(0);
  });
});

describe("staff OTP auth", () => {
  it("issues a demo OTP to staff only and verifies once", async () => {
    const r = await requestOtp(db, DEMO.owner.phone, NOW);
    expect(r.demoOtp).toMatch(/^\d{6}$/);
    await expect(verifyOtp(db, DEMO.owner.phone, "000000" === r.demoOtp ? "111111" : "000000", NOW)).rejects.toThrow(/Wrong code/);
    const s = await verifyOtp(db, DEMO.owner.phone, r.demoOtp!, NOW);
    expect(s.role).toBe("owner");
    expect(s.orgId).toBe(orgId);
    await expect(verifyOtp(db, DEMO.owner.phone, r.demoOtp!, NOW)).rejects.toThrow(/expired/);
    const stranger = await requestOtp(db, "+919000000000", NOW);
    expect(stranger.demoOtp).toBeUndefined();
  });

  it("rate-limits OTP requests for ordinary numbers", async () => {
    const realGym = (await db.insert(orgs).values({ ...org, id: "org_real", name: "Real Gym", isDemo: false, checkinToken: "real-c", trialToken: "real-t" }).returning())[0];
    await db.insert(staff).values({ id: "stf_real", orgId: realGym.id, name: "Real Owner", phone: "+919811099999", role: "owner" });
    for (let i = 0; i < 3; i++) await requestOtp(db, "+919811099999", NOW);
    await expect(requestOtp(db, "+919811099999", NOW)).rejects.toThrow(/Too many/);
    for (let i = 0; i < 3; i++) await requestOtp(db, "+919000000000", NOW);
    await expect(requestOtp(db, "+919000000000", NOW)).rejects.toThrow(/Too many/);
  });

  it("keeps the shared demo staff phones usable by many visitors at once", async () => {
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) codes.push((await requestOtp(db, DEMO.desk.phone, NOW + i * 1000)).demoOtp!);
    expect(codes.every((c) => /^\d{6}$/.test(c))).toBe(true);
    // The first visitor's code still works after five other visitors asked for one.
    const s = await verifyOtp(db, DEMO.desk.phone, codes[0], NOW + 10_000);
    expect(s.role).toBe("desk");
    expect((await verifyOtp(db, DEMO.desk.phone, codes[5], NOW + 10_000)).role).toBe("desk");
  });

  it("signs straight into the demo gym by role", async () => {
    const owner = await demoStaffSession(db, "owner");
    expect(owner).toMatchObject({ role: "owner", orgId });
    expect((await demoStaffSession(db, "trainer")).role).toBe("trainer");
  });
});

describe("DPDP export and erase", () => {
  it("exports and then erases personal data", async () => {
    const m = (await listMembers(db, orgId, NOW))[0];
    const data = await exportCustomer(db, orgId, m.id);
    expect(data!.customer.phone).toBe(m.phone);
    expect(data!.consents.length).toBeGreaterThan(0);
    expect(JSON.stringify(data!.messages)).not.toContain('"status":"sent"');
    await eraseCustomer(db, orgId, m.id, NOW);
    const [c] = await db.select().from(customers).where(eq(customers.id, m.id));
    expect(c.name).toBe("Erased member");
    expect(c.phone).not.toBe(m.phone);
    expect(await consentState(db, orgId, m.id)).toEqual({ service: false, marketing: false });
  });
});

describe("tenancy", () => {
  it("never returns another org's rows", async () => {
    const other = await seedDemo(db, NOW);
    const mine = await listMembers(db, orgId, NOW);
    const theirs = await listMembers(db, other.orgId, NOW);
    const ids = new Set(mine.map((m) => m.id));
    expect(theirs.every((m) => !ids.has(m.id))).toBe(true);
    await expect(deskCheckIn(db, other.orgId, mine[0].id, NOW)).rejects.toThrow(/not found/);
  });
});

describe("member page after early renewal", () => {
  it("shows the member as active until the renewed end date", async () => {
    const m = (await listMembers(db, orgId, NOW)).find((x) => x.membership?.status === "expiring" && x.membership.daysToExpiry === 3)!;
    const page = await memberPage(db, m.accessToken, NOW);
    await simulateMemberPayment(db, m.accessToken, page.plans[0].id, NOW);
    const after = await memberPage(db, m.accessToken, NOW);
    expect(after.membership!.status).toBe("active");
    expect(after.renewsTo).not.toBeNull();
    expect(after.membership!.daysToExpiry).toBe(33);
    // The entrance check-in screen agrees with the member page.
    const scan = await selfCheckIn(db, { checkinToken: org.checkinToken, accessToken: m.accessToken }, NOW);
    expect(scan).toMatchObject({ kind: "member", status: "active", daysToExpiry: 33 });
  });
});
