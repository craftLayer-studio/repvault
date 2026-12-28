import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { cellsFor, DAY_MS, guessColumns, HOUR_MS, istDateKey, parseImportText, type ImportRowInput } from "@/domain";
import { createMemoryDb, type Db } from "../db/client";
import { checkIns, consentRecords, customers, importBatches, importRows, memberships, outbox, payments, plans } from "../db/schema";
import { resetDb } from "../db/seed";
import { runDailyAutomations } from "./automations";
import { deskCheckIn } from "./checkins";
import { askConsentAtDesk, consentState } from "./customers";
import { ownerDashboard } from "./dashboard";
import { clearOldImportText, importMembers, listImports, previewImport, rowsToFixCsv, undoImport } from "./imports";
import { eraseCustomer, memberSetConsent } from "./member-page";
import { recordPayment } from "./payments";
import { sellMembership } from "./sales";
import type { Org } from "./org";
import { savePlan } from "./plans";
import { memberProfile } from "./profile";
import { atRiskMembers, listMembers } from "./roster";
import { realGym } from "./test-gym";
import { claimTrial } from "./trials";

const NOW = Date.UTC(2026, 11, 29, 6, 0); // 29 Dec 2026, 11:30 IST
let db: Db;
let org: Org;
let ownerId: string;

beforeAll(async () => {
  db = await createMemoryDb();
});
beforeEach(async () => {
  await resetDb(db);
  ({ org, ownerId } = await realGym(db));
  await savePlan(db, org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
});

/** From pasted text to the rows the browser posts, as the import page does it. */
function pasted(text: string): ImportRowInput[] {
  const t = parseImportText(text);
  const { map } = guessColumns(t.headers);
  return t.rows.map((r) => ({ rowNo: r.rowNo, cells: cellsFor(r.cells, map) }));
}
const list = (...rows: string[]) => pasted(["Name\tMobile\tPlan\tExpiry Date\tPlan Fee\tPaid Amount", ...rows].join("\n"));
const save = (rows: ImportRowInput[], over: { planChoices?: Record<string, string>; agreed?: boolean } = {}, at = NOW, orgId = org.id) =>
  importMembers(db, { orgId, staffId: ownerId, rows, planChoices: {}, agreed: false, ...over }, at);
const three = () => list("Rahul Sharma\t9876543210\tMonthly\t05/01/2027\t1000\t600", "Neha Verma\t9876543211\tMonthly\t20/01/2027\t1000\t1000", "Kiran Rao\t9876543212\tMonthly\t01/12/2026\t1000\t1000");
const person = async (name: string) => (await listMembers(db, org.id, NOW)).find((m) => m.name === name)!;

describe("importing members", () => {
  it("adds 293 of 300 rows and lists the 7 bad phones with a reason", async () => {
    const rows = list(...Array.from({ length: 300 }, (_, i) => `Member ${i + 1}\t${i % 45 === 3 ? "98765" : 9100000000 + i}\tMonthly\t05/01/2027\t1000\t1000`));
    const r = await save(rows);
    expect(r).toMatchObject({ added: 293, toFix: 7, already: 0 });
    expect(await listMembers(db, org.id, NOW)).toHaveLength(293);
    const bad = await db.select().from(importRows).where(eq(importRows.status, "fix"));
    expect(bad).toHaveLength(7);
    for (const b of bad) expect(b.error).toMatch(/10-digit/);
    const csv = (await rowsToFixCsv(db, org.id, r.batchId))!;
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(8);
    expect(csv).toContain("Problem");
    expect(csv).toContain("98765");
  });

  it("reads 05/01/2027 as 5 January 2027 and keeps balances as dues", async () => {
    await save(three());
    const m = await person("Rahul Sharma");
    expect(istDateKey(m.membership!.endAt)).toBe("2027-01-05");
    expect(m.duesPaise).toBe(40000);
  });

  it("leaves the outbox, the collections and the at-risk list empty", async () => {
    await save(three());
    expect(await db.select().from(outbox)).toHaveLength(0);
    expect(await db.select().from(payments)).toHaveLength(0);
    const d = await ownerDashboard(db, org.id, NOW + HOUR_MS);
    expect(d).toMatchObject({ atRiskCount: 0, revenue: { month: 0, today: 0 }, activeMembers: 2, duesTotal: 40000 });
    expect(await atRiskMembers(db, org.id, NOW + 13 * DAY_MS)).toEqual([]);
    expect((await atRiskMembers(db, org.id, NOW + 14 * DAY_MS)).map((r) => r.name)).toEqual(["Neha Verma"]);
  });

  it("records no consent for the people in the list, only what the owner ticked", async () => {
    const r = await save(three(), { agreed: true });
    expect(await db.select().from(consentRecords)).toHaveLength(0);
    expect(await consentState(db, org.id, (await person("Rahul Sharma")).id)).toEqual({ service: false, marketing: false });
    const [batch] = await db.select().from(importBatches).where(eq(importBatches.id, r.batchId));
    expect(batch).toMatchObject({ staffId: ownerId, consentStatementAt: new Date(NOW) });
    await runDailyAutomations(db, org.id, NOW + HOUR_MS);
    expect((await db.select().from(outbox)).every((m) => m.status === "skipped_no_consent")).toBe(true);
  });

  it("adds nobody twice, whether it is run again or tapped twice", async () => {
    const taps = await Promise.allSettled([save(three()), save(three())]);
    expect(taps.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(save(three(), {}, NOW + DAY_MS)).rejects.toThrow(/Nothing new to add/);
    expect(await listMembers(db, org.id, NOW)).toHaveLength(3);
    expect(await db.select().from(importBatches)).toHaveLength(1);
    const more = await save([...three(), ...list("Asha Rao\t9876543213\tMonthly\t05/01/2027\t1000\t1000")], {}, NOW + DAY_MS);
    expect(more).toMatchObject({ added: 1, already: 3 });
  });

  it("saves all of a batch or none of it", async () => {
    // The last write of the import fails: an import row can only be added once per batch and row in this test.
    await db.execute(sql`create unique index one_row on import_rows (org_id, row_no)`);
    try {
      await db.insert(importBatches).values({ id: "imp_old", orgId: org.id, staffId: ownerId, rowCount: 1, okCount: 0, errorCount: 1 });
      await db.insert(importRows).values({ id: "imr_old", batchId: "imp_old", orgId: org.id, rowNo: 4, status: "fix" });
      await expect(save(three())).rejects.toThrow();
      expect(await listMembers(db, org.id, NOW)).toHaveLength(0);
      expect(await db.select().from(importBatches)).toHaveLength(1);
    } finally {
      await db.execute(sql`drop index one_row`);
    }
  });

  it("keeps two people on one phone, and the desk list shows both", async () => {
    await save(list("Rahul Sharma\t9876543210\tMonthly\t05/01/2027\t\t", "Neha Sharma\t9876543210\tMonthly\t05/01/2027\t\t"));
    const both = (await listMembers(db, org.id, NOW)).filter((m) => m.phone === "+919876543210");
    expect(both.map((m) => m.name)).toEqual(["Neha Sharma", "Rahul Sharma"]);
    await save(list("Tara Sharma\t9876543210\tMonthly\t05/01/2027\t\t"));
    const rows = await db.select().from(customers).where(eq(customers.phone, "+919876543210"));
    expect(rows.map((c) => c.familyNo).sort()).toEqual([0, 1, 2]);
    // A stranger typing that number at the trial QR changes nothing.
    expect((await claimTrial(db, { trialToken: org.trialToken, name: "X Y", phone: "+919876543210", consentService: true, consentMarketing: true }, NOW)).outcome).toBe("already_member");
  });

  it("keeps an unknown plan as one old plan that cannot be sold", async () => {
    const rows = list("Rahul Sharma\t9876543210\tGold\t05/01/2027\t3000\t3000", "Neha Verma\t9876543211\tgold\t05/02/2027\t3000\t3000");
    expect((await previewImport(db, { orgId: org.id, rows, planChoices: {} }, NOW)).unknownPlans).toEqual([{ key: "gold", name: "Gold", count: 2 }]);
    await expect(save(rows)).rejects.toThrow(/Nothing new to add/);
    await save(rows, { planChoices: { gold: "old" } });
    const [old, ...rest] = await db.select().from(plans).where(eq(plans.name, "Gold"));
    expect(rest).toEqual([]);
    expect(old.active).toBe(false);
    expect((await person("Neha Verma")).membership!.planName).toBe("Gold");
    await expect(sellMembership(db, { orgId: org.id, customerId: (await person("Neha Verma")).id, planId: old.id, payments: [] }, NOW)).rejects.toThrow(/no longer on sale/);
  });

  it("puts a second list with the same old plan on the plan that is already there", async () => {
    await save(list("Rahul Sharma\t9876543210\tGold\t05/01/2027\t3000\t3000"), { planChoices: { gold: "old" } });
    const second = list("Neha Verma\t9876543211\tgold\t05/02/2027\t3000\t3000");
    expect((await previewImport(db, { orgId: org.id, rows: second, planChoices: {} }, NOW)).unknownPlans).toEqual([]);
    await save(second);
    expect(await db.select().from(plans).where(eq(plans.name, "Gold"))).toHaveLength(1);
    expect((await person("Neha Verma")).membership!).toMatchObject({ planName: "Gold", status: "active" });
  });

  it("lets the desk ask an imported member once, and never change an answer", async () => {
    await save(three());
    const { id } = await person("Rahul Sharma");
    const desk = { staffId: ownerId, isOwner: true };
    expect((await memberProfile(db, org.id, id, desk, NOW)).needsConsentAnswer).toBe(true);
    await expect(askConsentAtDesk(db, "org_other", id, { service: true, marketing: false })).rejects.toMatchObject({ status: 404 });
    expect(await askConsentAtDesk(db, org.id, id, { service: true, marketing: false }, new Date(NOW))).toEqual({ service: true, marketing: false });
    expect((await memberProfile(db, org.id, id, desk, NOW)).needsConsentAnswer).toBe(false);
    await expect(askConsentAtDesk(db, org.id, id, { service: true, marketing: true })).rejects.toMatchObject({ status: 409 });
  });

  it("previews without saving anything", async () => {
    const p = await previewImport(db, { orgId: org.id, rows: three(), planChoices: {} }, NOW);
    expect(p.rows.map((r) => r.status)).toEqual(["ready", "ready", "ready"]);
    expect(await db.select().from(customers)).toHaveLength(0);
    expect(await db.select().from(importBatches)).toHaveLength(0);
  });
});

describe("undoing an import", () => {
  it("removes untouched members and keeps the one who has paid since", async () => {
    const { batchId } = await save(three());
    await recordPayment(db, { orgId: org.id, customerId: (await person("Rahul Sharma")).id, amountPaise: 40000, mode: "cash" }, NOW + HOUR_MS);
    await runDailyAutomations(db, org.id, NOW + HOUR_MS);
    const r = await undoImport(db, { orgId: org.id, batchId }, NOW + 2 * HOUR_MS);
    expect(r).toEqual({ removed: 2, kept: ["Rahul Sharma"] });
    expect((await listMembers(db, org.id, NOW)).map((m) => m.name)).toEqual(["Rahul Sharma"]);
    expect(await db.select().from(memberships)).toHaveLength(1);
    await expect(undoImport(db, { orgId: org.id, batchId }, NOW + 3 * HOUR_MS)).rejects.toThrow(/already undone/);
    expect(await save(three(), {}, NOW + 4 * HOUR_MS)).toMatchObject({ added: 2, already: 1 });
  });

  it("keeps people who checked in, bought a plan or answered the consent question", async () => {
    const { batchId } = await save([...three(), ...list("Asha Rao\t9876543213\tMonthly\t05/01/2027\t\t")]);
    await deskCheckIn(db, org.id, (await person("Rahul Sharma")).id, NOW + HOUR_MS);
    const [plan] = await db.select().from(plans).where(eq(plans.orgId, org.id));
    await sellMembership(db, { orgId: org.id, customerId: (await person("Kiran Rao")).id, planId: plan.id, payments: [] }, NOW + HOUR_MS);
    await memberSetConsent(db, (await person("Asha Rao")).accessToken, "service", true, NOW + HOUR_MS);
    const r = await undoImport(db, { orgId: org.id, batchId }, NOW + 2 * HOUR_MS);
    expect(r.removed).toBe(1);
    expect([...r.kept].sort()).toEqual(["Asha Rao", "Kiran Rao", "Rahul Sharma"]);
    expect(await db.select().from(checkIns)).toHaveLength(1);
  });

  it("is possible for 24 hours only, and never for another gym's import", async () => {
    const { batchId } = await save(three());
    const other = await realGym(db, "org_other");
    await expect(undoImport(db, { orgId: other.org.id, batchId }, NOW)).rejects.toThrow(/not found/);
    expect((await listImports(db, org.id, NOW + 23 * HOUR_MS))[0].canUndo).toBe(true);
    expect((await listImports(db, org.id, NOW + 25 * HOUR_MS))[0].canUndo).toBe(false);
    await expect(undoImport(db, { orgId: org.id, batchId }, NOW + 25 * HOUR_MS)).rejects.toThrow(/24 hours/);
    expect(await listMembers(db, org.id, NOW)).toHaveLength(3);
  });
});

describe("imported data and privacy", () => {
  const withBadRow = () => [...three(), ...list("Sunil Bad\t98765\tMonthly\t05/01/2027\t\t")];

  it("keeps cells only for rows to fix, and clears them after 30 days", async () => {
    const { batchId } = await save(withBadRow());
    const raw = async () => (await db.select().from(importRows).where(eq(importRows.orgId, org.id))).filter((r) => r.raw !== null).map((r) => r.status);
    expect(await raw()).toEqual(["fix"]);
    expect(await clearOldImportText(db, org.id, NOW + 29 * DAY_MS)).toBe(0);
    await runDailyAutomations(db, org.id, NOW + 31 * DAY_MS);
    expect(await raw()).toEqual([]);
    expect(await rowsToFixCsv(db, org.id, batchId)).toBeNull();
  });

  it("is not shown to another gym", async () => {
    const { batchId } = await save(withBadRow());
    const other = await realGym(db, "org_other");
    expect(await listImports(db, other.org.id, NOW)).toEqual([]);
    expect(await rowsToFixCsv(db, other.org.id, batchId)).toBeNull();
    // The same person can be a member of both gyms.
    expect(await save(three(), {}, NOW, other.org.id).catch((e: Error) => e.message)).toMatch(/Nothing new to add/);
    await savePlan(db, other.org, { name: "Monthly", durationMonths: 1, durationDays: null, finalPricePaise: 100000, gstBp: 500, active: true });
    expect(await save(three(), {}, NOW, other.org.id)).toMatchObject({ added: 3 });
    expect(await listMembers(db, org.id, NOW)).toHaveLength(3);
  });

  it("goes when a person asks to be erased, notes and leftover rows included", async () => {
    await save(pasted("Name\tMobile\tPlan\tExpiry Date\tNotes\tMember Code\nRahul Sharma\t9876543210\tMonthly\t05/01/2027\tKnee pain\tM-1\nRahul S\t9876543210\tMonthly\tsoon\t\t"));
    const m = await person("Rahul Sharma");
    await eraseCustomer(db, org.id, m.id, NOW);
    const [c] = await db.select().from(customers).where(and(eq(customers.orgId, org.id), eq(customers.id, m.id)));
    expect(c).toMatchObject({ name: "Erased member", notes: null, memberCode: null, batchLabel: null });
    expect((await db.select().from(importRows)).every((r) => r.raw === null)).toBe(true);
  });
});
