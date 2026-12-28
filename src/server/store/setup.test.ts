import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { istDateKey, planPrice } from "@/domain";
import { createMemoryDb, type Db } from "../db/client";
import { customers, memberships, orgs, outbox, plans } from "../db/schema";
import * as schema from "../db/schema";
import { ORG_TABLES, resetDb, resetDemo, seedDemo } from "../db/seed";
import { listMembers } from "./roster";
import { orgById, updateGym, type GymDetails } from "./org";
import { addStarterPlans, listPlans, savePlan } from "./plans";
import { sellMembership } from "./sales";
import { setupSteps } from "./setup";
import { realGym } from "./test-gym";

const NOW = Date.UTC(2027, 0, 15, 6, 0); // 15 Jan 2027, 11:30 IST
let db: Db;

beforeAll(async () => {
  db = await createMemoryDb();
});
beforeEach(async () => {
  await resetDb(db);
});

const details = (over: Partial<GymDetails> = {}): GymDetails => ({ name: "Iron Gym", city: "Nagpur", address: "12 MG Road", upiVpa: "iron@okbank", whatsapp: "+919800000001", gstRegistered: false, gstin: null, receiptPrefix: "IRON", deskDiscountBp: 1000, serviceCode: "999723", ...over });
const newPerson = (name: string, phone = "+919811122233") => ({ name, phone, consentService: true, consentMarketing: false });

describe("gym details", () => {
  it("are saved for one gym only", async () => {
    const { org } = await realGym(db);
    const other = await realGym(db, "org_other");
    await updateGym(db, org.id, details({ name: "Iron Gym Nagpur" }));
    expect(await orgById(db, org.id)).toMatchObject({ name: "Iron Gym Nagpur", address: "12 MG Road", gstRegistered: false, receiptPrefix: "IRON" });
    expect(await orgById(db, other.org.id)).toEqual(other.org);
  });

  it("need a valid GSTIN when the gym is registered, and drop it when it is not", async () => {
    const { org } = await realGym(db);
    for (const gstin of [null, "", "23ABC"]) await expect(updateGym(db, org.id, details({ gstRegistered: true, gstin }))).rejects.toThrow(/15-character GSTIN/);
    expect(await updateGym(db, org.id, details({ gstRegistered: true, gstin: " 23abcde1234f1z5 " }))).toMatchObject({ gstRegistered: true, gstin: "23ABCDE1234F1Z5" });
    expect(await updateGym(db, org.id, details({ gstRegistered: false, gstin: "23ABCDE1234F1Z5" }))).toMatchObject({ gstRegistered: false, gstin: null });
  });

  it("explain a wrong UPI ID or prefix", async () => {
    const { org } = await realGym(db);
    await expect(updateGym(db, org.id, details({ upiVpa: "iron" }))).rejects.toThrow(/UPI ID/);
    await expect(updateGym(db, org.id, details({ receiptPrefix: "IRONS" }))).rejects.toThrow(/up to 4 letters/);
  });

  it("keep the shared demo gym's name, UPI ID and WhatsApp number", async () => {
    const { orgId } = await seedDemo(db, NOW);
    const before = await orgById(db, orgId);
    await expect(updateGym(db, orgId, details({ upiVpa: "stranger@okbank" }))).rejects.toThrow(/demo gym/);
    const same = { name: before.name, city: before.city, address: before.address, upiVpa: before.upiVpa, whatsapp: before.whatsapp };
    expect(await updateGym(db, orgId, details({ ...same, gstRegistered: true, gstin: "23ABCDE1234F1Z5" }))).toMatchObject({ gstRegistered: true });
  });
});

describe("plans", () => {
  it("keep the final price the owner typed, with or without GST", async () => {
    const { org } = await realGym(db);
    const plan = await savePlan(db, org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 160000, gstBp: 500, active: true });
    expect(planPrice(org, plan)).toEqual({ base: 160000, gst: 0, total: 160000 });
    const registered = await updateGym(db, org.id, details({ gstRegistered: true, gstin: "23ABCDE1234F1Z5" }));
    expect(planPrice(registered, plan)).toEqual({ base: 152381, gst: 7619, total: 160000 });
  });

  it("run for calendar months when sold", async () => {
    const { org } = await realGym(db);
    const plan = await savePlan(db, org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    const r = await sellMembership(db, { orgId: org.id, newCustomer: newPerson("Asha Rao"), planId: plan.id, payments: [] }, NOW);
    expect([istDateKey(r.membership.startAt), istDateKey(r.membership.endAt)]).toEqual(["2027-01-15", "2027-02-14"]);
  });

  it("cannot be changed by another gym", async () => {
    const { org } = await realGym(db);
    const other = await realGym(db, "org_other");
    const plan = await savePlan(db, org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    await expect(savePlan(db, other.org, { id: plan.id, name: "Mine now", durationMonths: 1, durationDays: null, finalPricePaise: 100, gstBp: 0, active: true })).rejects.toThrow(/not found/);
    expect(await listPlans(db, other.org.id, true)).toEqual([]);
  });

  it("start from one monthly price, once, also on a double tap", async () => {
    const { org } = await realGym(db);
    const taps = await Promise.allSettled([addStarterPlans(db, org, 100000), addStarterPlans(db, org, 100000)]);
    expect(taps.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await listPlans(db, org.id)).map((p) => [p.name, p.finalPricePaise])).toEqual([["1 month", 100000], ["3 months", 280000], ["6 months", 540000], ["12 months", 900000]]);
  });
});

describe("a gym that is not registered for GST", () => {
  it("sells a ₹1,000 plan for exactly ₹1,000, with no GST on the receipt", async () => {
    const { org } = await realGym(db);
    await updateGym(db, org.id, details({ gstRegistered: false }));
    const plan = await savePlan(db, org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    const r = await sellMembership(db, { orgId: org.id, newCustomer: newPerson("Asha Rao"), planId: plan.id, payments: [{ mode: "cash", amountPaise: 100000 }] }, NOW);
    expect(r.membership).toMatchObject({ totalPaise: 100000, paidPaise: 100000, duesPaise: 0 });
    for (const m of await db.select().from(outbox)) expect(m.body).not.toMatch(/GST|tax/i);
  });
});

describe("a family on one phone", () => {
  const sale = async () => {
    const { org } = await realGym(db);
    const plan = await savePlan(db, org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    return { org, base: { orgId: org.id, planId: plan.id, payments: [] } };
  };

  it("is never sold to by mistake: a new name on a known number is asked about first", async () => {
    const { org, base } = await sale();
    await sellMembership(db, { ...base, newCustomer: newPerson("Rahul Sharma") }, NOW);
    await expect(sellMembership(db, { ...base, newCustomer: newPerson("Neha Sharma") }, NOW)).rejects.toThrow(/Rahul Sharma already uses this number/);
    await sellMembership(db, { ...base, newCustomer: { ...newPerson("Neha Sharma"), sharesPhone: true } }, NOW);
    const people = await listMembers(db, org.id, NOW);
    expect(people.map((p) => [p.name, p.phone])).toEqual([["Neha Sharma", "+919811122233"], ["Rahul Sharma", "+919811122233"]]);
  });

  it("adds one person and one plan when Save is tapped twice", async () => {
    const { org, base } = await sale();
    const tap = () => sellMembership(db, { ...base, newCustomer: newPerson("Rahul Sharma") }, NOW);
    const taps = await Promise.allSettled([tap(), tap()]);
    expect(taps.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((taps.find((t) => t.status === "rejected") as PromiseRejectedResult).reason.message).toMatch(/a moment ago/);
    expect(await db.select().from(customers).where(eq(customers.orgId, org.id))).toHaveLength(1);
    expect(await db.select().from(memberships)).toHaveLength(1);
  });
});

describe("setup steps", () => {
  it("tick themselves off as the gym fills up", async () => {
    const { org, deskId } = await realGym(db);
    const done = async () => (await setupSteps(db, await orgById(db, org.id))).filter((s) => s.isDone).map((s) => s.key);
    expect(await done()).toEqual([]);
    await updateGym(db, org.id, details());
    await addStarterPlans(db, org, 100000);
    expect(await done()).toEqual(["gym", "plans"]);
    const [plan] = await listPlans(db, org.id);
    await sellMembership(db, { orgId: org.id, newCustomer: newPerson("Asha Rao"), planId: plan.id, payments: [{ mode: "cash", amountPaise: 100000 }], staffId: deskId }, NOW);
    expect(await done()).toEqual(["gym", "plans", "members", "payment"]);
  });
});

describe("demo reset", () => {
  it("knows every table that belongs to a gym", () => {
    const withOrg = Object.values(schema).filter((x) => is(x, PgTable) && "orgId" in x);
    expect(withOrg.length).toBeGreaterThan(10);
    expect(withOrg.filter((x) => !(ORG_TABLES as readonly unknown[]).includes(x)).map((x) => getTableName(x as PgTable))).toEqual([]);
  });

  it("wipes and refills the demo gym and leaves every real gym alone", async () => {
    await seedDemo(db, NOW);
    const { org } = await realGym(db);
    const plan = await savePlan(db, org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    await sellMembership(db, { orgId: org.id, newCustomer: newPerson("Asha Rao"), planId: plan.id, payments: [{ mode: "cash", amountPaise: 100000 }] }, NOW);
    await Promise.all([resetDemo(db, NOW), resetDemo(db, NOW)]);
    expect((await listMembers(db, org.id, NOW)).map((m) => m.name)).toEqual(["Asha Rao"]);
    expect(await db.select().from(plans).where(eq(plans.orgId, org.id))).toHaveLength(1);
    const demos = await db.select().from(orgs).where(eq(orgs.isDemo, true));
    expect(demos).toHaveLength(1);
    expect((await listMembers(db, demos[0].id, NOW)).length).toBeGreaterThan(30);
  });
});
