import { and, desc, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { checkImport, DAY_MS, HOUR_MS, IMPORT_FIELDS, IMPORT_MAX_ROWS, nameKey, toCsv, type CheckedRow, type ImportCheck, type ImportMember, type ImportRowInput } from "@/domain";
import type { Db, Tx } from "../db/client";
import { checkIns, consentRecords, customers, importBatches, importRows, memberships, orgs, outbox, payments, plans, ptSessions, riskActions, trialPasses } from "../db/schema";
import { notFound, StoreError } from "./errors";
import { newId, newToken } from "./ids";
import { orgById, type Org } from "./org";
import { listPlans } from "./plans";

/** How long an import can be undone, and how long the text of rows that failed is kept (both estimates). */
export const UNDO_WINDOW_MS = 24 * HOUR_MS;
export const IMPORT_TEXT_DAYS = 30;
/** Length stored for an old plan. It cannot be sold, and `isOldPlan` keeps later imports from working anything out from it. */
const OLD_PLAN_DAYS = 30;
const isOldPlan = (p: Pick<typeof plans.$inferSelect, "active" | "pricePaise" | "durationDays">) => !p.active && p.pricePaise === 0 && p.durationDays === OLD_PLAN_DAYS;
const INSERT_CHUNK = 250;

export interface ImportInput {
  orgId: string;
  rows: readonly ImportRowInput[];
  /** The owner's answer per unknown plan name: one of our plan ids, or "old". */
  planChoices: Readonly<Record<string, string>>;
}

function chunks<T>(items: readonly T[], size = INSERT_CHUNK): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

/** What saving would do, row by row. Writes nothing. */
export async function previewImport(db: Db | Tx, input: ImportInput, nowMs = Date.now()): Promise<ImportCheck> {
  if (input.rows.length > IMPORT_MAX_ROWS) throw new StoreError(400, "This list has more than 2,000 rows. Split it and import it in parts.");
  const [allPlans, existing] = await Promise.all([
    listPlans(db, input.orgId, true),
    db.select({ phone: customers.phone, name: customers.name, kind: customers.kind }).from(customers).where(eq(customers.orgId, input.orgId)),
  ]);
  return checkImport(input.rows, { plans: allPlans.map((p) => ({ ...p, isOld: isOldPlan(p) })), planChoices: input.planChoices, existing, now: nowMs });
}

/** One hidden plan per old plan name, so its members keep the name they know. A second import uses the same one. */
async function addOldPlans(tx: Tx, org: Org, members: readonly ImportMember[]): Promise<Map<string, string>> {
  const names = new Map(members.flatMap((m) => (m.oldPlanName ? [[nameKey(m.oldPlanName), m.oldPlanName] as const] : [])));
  if (names.size === 0) return new Map();
  const have = new Map((await listPlans(tx, org.id, true)).filter(isOldPlan).map((p) => [nameKey(p.name), p.id]));
  const rows = [...names].filter(([key]) => !have.has(key)).map(([key, name]) => ({ key, id: newId("pln"), name }));
  if (rows.length) await tx.insert(plans).values(rows.map(({ id, name }) => ({ id, orgId: org.id, name, durationDays: OLD_PLAN_DAYS, pricePaise: 0, gstBp: 0, active: false })));
  return new Map([...have, ...rows.map((r) => [r.key, r.id] as const)]);
}

async function addMembers(tx: Tx, org: Org, members: readonly ImportMember[], now: Date): Promise<string[]> {
  const oldPlans = await addOldPlans(tx, org, members);
  const planNames = new Map((await listPlans(tx, org.id, true)).map((p) => [p.id, p.name]));
  const phones = [...new Set(members.map((m) => m.phone))];
  const nextFamilyNo = new Map<string, number>();
  for (const part of chunks(phones)) {
    for (const c of await tx.select({ phone: customers.phone, familyNo: customers.familyNo }).from(customers).where(and(eq(customers.orgId, org.id), inArray(customers.phone, part)))) {
      nextFamilyNo.set(c.phone, Math.max(nextFamilyNo.get(c.phone) ?? 0, c.familyNo + 1));
    }
  }
  const rows = members.map((m) => {
    const familyNo = nextFamilyNo.get(m.phone) ?? 0;
    nextFamilyNo.set(m.phone, familyNo + 1);
    const planId = m.planId ?? oldPlans.get(nameKey(m.oldPlanName!))!;
    const id = newId("cus");
    return {
      customer: { id, orgId: org.id, phone: m.phone, familyNo, name: m.name, kind: "member" as const, source: "import" as const, accessToken: newToken(), memberSince: new Date(m.memberSince ?? m.startAt), importedAt: now, memberCode: m.code, batchLabel: m.batch, notes: m.notes, createdAt: now },
      membership: { id: newId("mem"), orgId: org.id, customerId: id, planId, planName: planNames.get(planId)!, startAt: new Date(m.startAt), endAt: new Date(m.endAt), totalPaise: m.totalPaise, paidPaise: m.paidPaise, isOpening: true, createdAt: now },
    };
  });
  for (const part of chunks(rows)) {
    await tx.insert(customers).values(part.map((r) => r.customer));
    await tx.insert(memberships).values(part.map((r) => r.membership));
  }
  return rows.map((r) => r.customer.id);
}

/**
 * Save the good rows of a list, all of them or none. The rows are checked again here, against what the
 * gym has now, so a second tap or a second run finds everyone already there and adds nobody.
 * Fees are opening balances: no payment, no receipt, no message, and no consent is recorded.
 */
export async function importMembers(
  db: Db,
  input: ImportInput & { staffId: string; fileName?: string; agreed: boolean },
  nowMs = Date.now(),
): Promise<{ batchId: string; added: number; toFix: number; already: number }> {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const org = await orgById(tx, input.orgId);
    // Imports of one gym wait for each other.
    await tx.select({ id: orgs.id }).from(orgs).where(eq(orgs.id, org.id)).for("no key update");
    const { rows } = await previewImport(tx, input, nowMs);
    const ready = rows.filter((r): r is CheckedRow & { member: ImportMember } => r.status === "ready");
    const toFix = rows.filter((r) => r.status === "fix").length;
    const already = rows.filter((r) => r.status === "already").length;
    if (ready.length === 0) throw new StoreError(409, `Nothing new to add. ${already} already here, ${toFix} to fix.`);

    const batchId = newId("imp");
    await tx.insert(importBatches).values({
      id: batchId,
      orgId: org.id,
      staffId: input.staffId,
      fileName: input.fileName ?? null,
      rowCount: rows.length,
      okCount: ready.length,
      errorCount: toFix,
      consentStatementAt: input.agreed ? now : null,
      createdAt: now,
    });
    const ids = await addMembers(tx, org, ready.map((r) => r.member), now);
    const customerOf = new Map<CheckedRow, string>(ready.map((r, i) => [r, ids[i]]));
    const saved = rows.map((r) => ({
      id: newId("imr"),
      batchId,
      orgId: org.id,
      rowNo: r.rowNo,
      raw: r.status === "fix" ? r.cells : null,
      status: r.status === "ready" ? ("imported" as const) : r.status,
      error: r.problem ?? null,
      customerId: customerOf.get(r) ?? null,
    }));
    for (const part of chunks(saved)) await tx.insert(importRows).values(part);
    await clearOldImportText(tx, org.id, nowMs);
    return { batchId, added: ready.length, toFix, already };
  });
}

/** Imported people with anything recorded about them since: they are real members now, so an undo leaves them. */
async function touchedSince(tx: Tx, orgId: string, ids: readonly string[]): Promise<Set<string>> {
  const touched = new Set<string>();
  for (const part of chunks(ids)) {
    for (const table of [payments, checkIns, ptSessions, riskActions, trialPasses, consentRecords]) {
      for (const r of await tx.selectDistinct({ id: table.customerId }).from(table).where(and(eq(table.orgId, orgId), inArray(table.customerId, part)))) touched.add(r.id);
    }
    const ms = await tx.select().from(memberships).where(and(eq(memberships.orgId, orgId), inArray(memberships.customerId, part))).for("update");
    for (const m of ms) if (!m.isOpening || m.frozenFrom !== null || m.writtenOffPaise > 0) touched.add(m.customerId);
  }
  return touched;
}

/** Take an import back within 24 hours. People with a payment, visit or sale since then stay, and are named. */
export async function undoImport(db: Db, input: { orgId: string; batchId: string }, nowMs = Date.now()): Promise<{ removed: number; kept: string[] }> {
  return db.transaction(async (tx) => {
    const [batch] = await tx.select().from(importBatches).where(and(eq(importBatches.orgId, input.orgId), eq(importBatches.id, input.batchId))).for("update");
    if (!batch) throw notFound("Import");
    if (batch.status === "undone") throw new StoreError(409, "This import was already undone");
    if (nowMs - batch.createdAt.getTime() > UNDO_WINDOW_MS) throw new StoreError(409, "An import can be undone for 24 hours only. Change these members one by one at the front desk.");
    const rows = await tx.select({ customerId: importRows.customerId }).from(importRows).where(and(eq(importRows.orgId, input.orgId), eq(importRows.batchId, batch.id), isNotNull(importRows.customerId)));
    const ids = rows.map((r) => r.customerId!);
    const people = [];
    for (const part of chunks(ids)) people.push(...(await tx.select({ id: customers.id, name: customers.name }).from(customers).where(and(eq(customers.orgId, input.orgId), inArray(customers.id, part))).for("update")));
    const touched = await touchedSince(tx, input.orgId, ids);
    const gone = people.filter((p) => !touched.has(p.id)).map((p) => p.id);
    for (const part of chunks(gone)) {
      // Messages prepared for them never left the app and hold their number, so they go too.
      for (const table of [outbox, memberships]) await tx.delete(table).where(and(eq(table.orgId, input.orgId), inArray(table.customerId, part)));
      await tx.delete(customers).where(and(eq(customers.orgId, input.orgId), inArray(customers.id, part)));
      await tx.update(importRows).set({ status: "undone", customerId: null }).where(and(eq(importRows.orgId, input.orgId), eq(importRows.batchId, batch.id), inArray(importRows.customerId, part)));
    }
    await tx.update(importBatches).set({ status: "undone", undoneAt: new Date(nowMs) }).where(and(eq(importBatches.orgId, input.orgId), eq(importBatches.id, batch.id)));
    return { removed: gone.length, kept: people.filter((p) => touched.has(p.id)).map((p) => p.name) };
  });
}

export async function listImports(db: Db, orgId: string, nowMs = Date.now()) {
  const batches = await db.select().from(importBatches).where(eq(importBatches.orgId, orgId)).orderBy(desc(importBatches.createdAt)).limit(20);
  return batches.map((b) => ({
    id: b.id,
    fileName: b.fileName,
    createdAt: b.createdAt.getTime(),
    added: b.okCount,
    toFix: b.errorCount,
    isUndone: b.status === "undone",
    canUndo: b.status === "done" && nowMs - b.createdAt.getTime() <= UNDO_WINDOW_MS,
    hasRowsToFix: b.errorCount > 0 && nowMs - b.createdAt.getTime() < IMPORT_TEXT_DAYS * DAY_MS,
  }));
}

/** The rows that were not saved, as a CSV that can be fixed and imported again. Null when there are none to give back. */
export async function rowsToFixCsv(db: Db, orgId: string, batchId: string): Promise<string | null> {
  const rows = await db
    .select({ rowNo: importRows.rowNo, raw: importRows.raw, error: importRows.error })
    .from(importRows)
    .where(and(eq(importRows.orgId, orgId), eq(importRows.batchId, batchId), isNotNull(importRows.raw)))
    .orderBy(importRows.rowNo);
  if (rows.length === 0) return null;
  return toCsv([[...IMPORT_FIELDS.map((f) => f.label), "Row", "Problem"], ...rows.map((r) => [...IMPORT_FIELDS.map((f) => r.raw![f.key] ?? ""), String(r.rowNo), r.error ?? ""])]);
}

/** Forget the text of rows that failed more than 30 days ago. Runs with every import and with the daily job. */
export async function clearOldImportText(db: Db | Tx, orgId: string, nowMs: number): Promise<number> {
  const old = db.select({ id: importBatches.id }).from(importBatches).where(and(eq(importBatches.orgId, orgId), lt(importBatches.createdAt, new Date(nowMs - IMPORT_TEXT_DAYS * DAY_MS))));
  const cleared = await db.update(importRows).set({ raw: null }).where(and(eq(importRows.orgId, orgId), isNotNull(importRows.raw), inArray(importRows.batchId, old))).returning({ id: importRows.id });
  return cleared.length;
}
