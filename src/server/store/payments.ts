import { and, asc, eq, gt, gte, inArray, sql } from "drizzle-orm";
import {
  allocatePayment,
  billDue,
  billDueDay,
  bonusText,
  daysLate,
  daysToExpiry,
  dueGroup,
  formatDateIST,
  formatINR,
  PAYMENT_MODE_LABEL,
  receiptText,
  type DocumentLine,
  type DueGroup,
  type PaperLink,
  type PaymentMode,
} from "@/domain";
import type { Db, Tx } from "../db/client";
import { customers, memberships, paymentAllocations, payments } from "../db/schema";
import { logAudit } from "./audit";
import { customerById, messageCustomer } from "./customers";
import { holdOpenDay } from "./day-close";
import { invoiceNumbers, issueDocument } from "./documents";
import { checked, notFound, StoreError } from "./errors";
import { newId } from "./ids";
import { duesOf, lockCustomer, toBill, type Membership } from "./memberships";
import { orgById, type Org } from "./org";

/** The same payment taken twice from one member within this time is a second tap, not a second payment. */
const REPEAT_MS = 30_000;

/** "Monthly, 5 Jan 2027 to 4 Feb 2027, 1 month free" as a line on a paper. */
export function membershipLine(m: Membership, amountPaise: number): DocumentLine {
  const free = bonusText(m);
  return { label: m.planName, detail: `${formatDateIST(m.startAt.getTime())} to ${formatDateIST(m.endAt.getTime())}${free ? `, ${free}` : ""}`, amountPaise };
}

/** Save one payment, what it was for, and its receipt. Call inside the transaction that updates the memberships. */
export async function insertPayment(
  tx: Tx,
  org: Org,
  p: { customerId: string; parts: readonly { membership: Membership; amount: number }[]; mode: PaymentMode; staffId?: string; balancePaise: number },
  now: Date,
): Promise<PaperLink> {
  const paymentId = newId("pay");
  const amountPaise = p.parts.reduce((s, x) => s + x.amount, 0);
  const ids = p.parts.map((x) => x.membership.id);
  const membershipId = ids.length === 1 ? ids[0] : null;
  const against = await invoiceNumbers(tx, org.id, ids);
  // The receipt points at the payment, and the payment carries the receipt's number.
  await tx.insert(payments).values({ id: paymentId, orgId: org.id, customerId: p.customerId, membershipId, amountPaise, mode: p.mode, invoiceNo: paymentId, paidAt: now, recordedBy: p.staffId ?? null });
  await tx.insert(paymentAllocations).values(p.parts.map((x) => ({ id: newId("pal"), orgId: org.id, paymentId, membershipId: x.membership.id, amountPaise: x.amount })));
  const paper = await issueDocument(
    tx,
    org,
    {
      kind: "receipt",
      customerId: p.customerId,
      membershipId: membershipId ?? undefined,
      paymentId,
      totalPaise: amountPaise,
      snapshot: { lines: p.parts.map((x) => membershipLine(x.membership, x.amount)), gstBp: 0, mode: p.mode, against, balancePaise: p.balancePaise },
    },
    now,
  );
  await tx.update(payments).set({ invoiceNo: paper.number }).where(eq(payments.id, paymentId));
  return paper;
}

/**
 * Record a payment against what a member owes: the oldest due first, or only the one staff picked.
 * One payment makes one row and one receipt, whatever it was split over.
 */
export async function recordPayment(
  db: Db,
  input: { orgId: string; customerId: string; membershipId?: string; amountPaise: number; mode: PaymentMode; staffId?: string },
  nowMs = Date.now(),
) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const org = await orgById(tx, input.orgId);
    const customer = await customerById(tx, org.id, input.customerId);
    // Two payments taken at the same moment wait for each other, so both cannot clear the same due.
    await lockCustomer(tx, org.id, customer.id);
    const ms = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, org.id), eq(memberships.customerId, customer.id)))
      .orderBy(asc(memberships.startAt))
      .for("update");
    const owed = duesOf(ms);
    if (owed === 0) throw new StoreError(409, "Nothing is due from this member");
    const [repeat] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.orgId, org.id), eq(payments.customerId, customer.id), eq(payments.amountPaise, input.amountPaise), eq(payments.mode, input.mode), eq(payments.status, "ok"), gte(payments.paidAt, new Date(nowMs - REPEAT_MS))))
      .limit(1);
    if (repeat) throw new StoreError(409, `${formatINR(input.amountPaise)} by ${PAYMENT_MODE_LABEL[input.mode]} was recorded for ${customer.name} a moment ago. If this is a second payment, wait 30 seconds and save it again.`);

    const parts = checked(() => allocatePayment(ms.map(toBill), input.amountPaise, input.membershipId));
    await holdOpenDay(tx, org.id, input.staffId, nowMs);
    for (const part of parts) {
      await tx
        .update(memberships)
        .set({ paidPaise: sql`${memberships.paidPaise} + ${part.amount}` })
        .where(and(eq(memberships.orgId, org.id), eq(memberships.id, part.id)));
    }
    const duesPaise = owed - input.amountPaise;
    const paper = await insertPayment(
      tx,
      org,
      { customerId: customer.id, parts: parts.map((p) => ({ membership: ms.find((m) => m.id === p.id)!, amount: p.amount })), mode: input.mode, staffId: input.staffId, balancePaise: duesPaise },
      now,
    );
    const lastDay = Math.max(...ms.map((m) => m.endAt.getTime()));
    const endAt = daysToExpiry({ endAt: lastDay }, nowMs) < 0 ? null : lastDay;
    await messageCustomer(tx, org, customer, { template: "payment_receipt", category: "utility", body: receiptText({ name: customer.name, gym: org.name, amount: input.amountPaise, papers: [paper], endAt }) }, now);
    return { papers: [paper], duesPaise };
  });
}

/** Lock one membership with its owner's money. */
async function lockedMembership(tx: Tx, orgId: string, membershipId: string): Promise<Membership> {
  const where = and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId));
  const [found] = await tx.select({ customerId: memberships.customerId }).from(memberships).where(where);
  if (!found) throw notFound("Membership");
  await lockCustomer(tx, orgId, found.customerId);
  const [m] = await tx.select().from(memberships).where(where).for("update");
  return m;
}

/** The owner gives up what is still due on one membership. The reason goes in the log. */
export async function writeOffDue(db: Db, input: { orgId: string; staffId: string; membershipId: string; reason: string }, nowMs = Date.now()) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const m = await lockedMembership(tx, input.orgId, input.membershipId);
    const due = billDue(toBill(m));
    if (due === 0) throw new StoreError(409, "Nothing is due on this plan any more");
    await tx.update(memberships).set({ writtenOffPaise: m.writtenOffPaise + due }).where(eq(memberships.id, m.id));
    await logAudit(tx, input.orgId, { staffId: input.staffId, action: "write_off", entity: "membership", entityId: m.id, before: { duePaise: due }, after: { duePaise: 0 }, reason: input.reason }, now);
    return { writtenOffPaise: due };
  });
}

/** Take a write-off back, so the money is due again. */
export async function undoWriteOff(db: Db, input: { orgId: string; staffId: string; membershipId: string; reason: string }, nowMs = Date.now()) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const m = await lockedMembership(tx, input.orgId, input.membershipId);
    if (m.writtenOffPaise === 0) throw new StoreError(409, "Nothing was written off on this plan");
    await tx.update(memberships).set({ writtenOffPaise: 0 }).where(eq(memberships.id, m.id));
    const duePaise = billDue(toBill({ ...m, writtenOffPaise: 0 }));
    await logAudit(tx, input.orgId, { staffId: input.staffId, action: "write_off_undone", entity: "membership", entityId: m.id, before: { duePaise: billDue(toBill(m)) }, after: { duePaise }, reason: input.reason }, now);
    return { duesPaise: duePaise };
  });
}

export interface DueLine {
  membershipId: string;
  planName: string;
  endAt: number;
  duePaise: number;
  /** Day it was or is due. */
  dueDay: number;
}
export interface DuesRow {
  customerId: string;
  name: string;
  phone: string;
  duesPaise: number;
  /** Days since the oldest due date. */
  late: number;
  group: DueGroup;
  lines: DueLine[];
}

/** Everyone who owes money, over current and expired plans, latest first. */
export async function duesList(db: Db, orgId: string, nowMs = Date.now()): Promise<DuesRow[]> {
  const open = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), gt(memberships.totalPaise, sql`${memberships.paidPaise} + ${memberships.writtenOffPaise}`)));
  if (open.length === 0) return [];
  const people = await db.select().from(customers).where(and(eq(customers.orgId, orgId), inArray(customers.id, [...new Set(open.map((m) => m.customerId))])));
  return people
    .map((c) => {
      const lines = open
        .filter((m) => m.customerId === c.id)
        .map((m) => ({ membershipId: m.id, planName: m.planName, endAt: m.endAt.getTime(), duePaise: billDue(toBill(m)), dueDay: billDueDay(toBill(m)) }))
        .sort((a, b) => a.dueDay - b.dueDay);
      const late = daysLate(lines[0].dueDay, nowMs);
      return { customerId: c.id, name: c.name, phone: c.phone, duesPaise: lines.reduce((s, l) => s + l.duePaise, 0), late, group: dueGroup(late), lines };
    })
    .sort((a, b) => b.late - a.late || b.duesPaise - a.duesPaise);
}
