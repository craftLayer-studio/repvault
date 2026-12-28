import { and, eq, gte, inArray, sql, sum } from "drizzle-orm";
import { billDue, cancelBlock, formatINR, refundParts, splitGst, startOfDayIST, type PaperLink, type PaymentMode } from "@/domain";
import type { Db, Tx } from "../db/client";
import { documents, memberships, paymentAllocations, payments, refunds } from "../db/schema";
import { logAudit } from "./audit";
import { holdOpenDay, lockStaff } from "./day-close";
import { issueDocument } from "./documents";
import { checked, notFound, StoreError } from "./errors";
import { newId } from "./ids";
import { customerDues, lockCustomer, toBill } from "./memberships";
import { orgById, type Org } from "./org";
import { membershipLine } from "./payments";

export type Payment = typeof payments.$inferSelect;

/** The same refund entered twice within this time is a second tap, not a second refund. */
const REPEAT_MS = 30_000;

/** Lock one payment, after its owner's money. */
async function lockedPayment(tx: Tx, orgId: string, paymentId: string): Promise<Payment> {
  const where = and(eq(payments.orgId, orgId), eq(payments.id, paymentId));
  const [found] = await tx.select({ customerId: payments.customerId }).from(payments).where(where);
  if (!found) throw notFound("Payment");
  await lockCustomer(tx, orgId, found.customerId);
  const [p] = await tx.select().from(payments).where(where).for("update");
  return p;
}

/** Which plans a payment cleared, oldest due first. A payment from before allocations names its one plan itself. */
async function partsOf(tx: Tx, p: Payment): Promise<{ id: string; amount: number }[]> {
  const rows = await tx
    .select({ id: paymentAllocations.membershipId, amount: paymentAllocations.amountPaise, startAt: memberships.startAt })
    .from(paymentAllocations)
    .innerJoin(memberships, eq(memberships.id, paymentAllocations.membershipId))
    .where(and(eq(paymentAllocations.orgId, p.orgId), eq(paymentAllocations.paymentId, p.id)))
    .orderBy(memberships.startAt);
  if (rows.length > 0) return rows.map(({ id, amount }) => ({ id, amount }));
  if (!p.membershipId) throw new StoreError(409, "This old payment does not say which plan it was for, so it cannot be changed here");
  return [{ id: p.membershipId, amount: p.amountPaise }];
}

async function refundedSoFar(tx: Tx, p: Payment): Promise<number> {
  const [r] = await tx.select({ total: sum(refunds.amountPaise) }).from(refunds).where(and(eq(refunds.orgId, p.orgId), eq(refunds.paymentId, p.id)));
  return Number(r?.total ?? 0);
}

/**
 * Cancel a payment that was entered by mistake. The row, its number and its receipt stay, marked
 * "Cancelled", and the plans it cleared are due again by the same amount.
 */
export async function cancelPayment(db: Db, input: { orgId: string; staffId: string; isOwner: boolean; paymentId: string; reason: string }, nowMs = Date.now()) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const { orgId } = input;
    const p = await lockedPayment(tx, orgId, input.paymentId);
    if (p.status === "cancelled") throw new StoreError(409, "This payment is cancelled already");
    const block = cancelBlock({ isOwner: input.isOwner, isOwn: p.recordedBy === input.staffId, paidAt: p.paidAt.getTime(), now: nowMs });
    if (block) throw new StoreError(403, block);
    if ((await refundedSoFar(tx, p)) > 0) throw new StoreError(409, "Part of this payment was given back, so it did come in. It cannot be cancelled.");

    const parts = await partsOf(tx, p);
    const ms = await tx.select().from(memberships).where(and(eq(memberships.orgId, orgId), inArray(memberships.id, parts.map((x) => x.id)))).for("update");
    for (const part of parts) {
      const m = ms.find((x) => x.id === part.id)!;
      await tx
        .update(memberships)
        // A plan that was paid in full had no due date; the money is due from today.
        .set({ paidPaise: sql`${memberships.paidPaise} - ${part.amount}`, dueOn: m.dueOn ?? (billDue(toBill(m)) === 0 ? new Date(startOfDayIST(nowMs)) : null) })
        .where(eq(memberships.id, m.id));
    }
    // The person who took it may be counting their cash right now. The owner may correct a closed day: the saved count stays as it is.
    if (!input.isOwner) await holdOpenDay(tx, orgId, input.staffId, nowMs);
    else if (p.recordedBy) await lockStaff(tx, orgId, p.recordedBy);
    await tx.update(payments).set({ status: "cancelled", cancelledBy: input.staffId, cancelledAt: now, cancelReason: input.reason }).where(eq(payments.id, p.id));
    await tx.update(documents).set({ cancelledAt: now }).where(and(eq(documents.orgId, orgId), eq(documents.paymentId, p.id), eq(documents.kind, "receipt")));
    await logAudit(tx, orgId, { staffId: input.staffId, action: "payment_cancelled", entity: "payment", entityId: p.id, before: { amountPaise: p.amountPaise, mode: p.mode, number: p.invoiceNo }, after: { status: "cancelled" }, reason: input.reason }, now);
    return { amountPaise: p.amountPaise, duesPaise: await customerDues(tx, orgId, p.customerId) };
  });
}

/** A refund of money that is on a tax invoice needs a credit note against that invoice. */
async function issueCreditNote(tx: Tx, org: Org, p: Payment, refund: { id: string; mode: PaymentMode; parts: { id: string; amount: number }[] }, now: Date): Promise<PaperLink[]> {
  const ids = refund.parts.map((x) => x.id);
  const invoices = await tx.select({ membershipId: documents.membershipId, number: documents.number }).from(documents).where(and(eq(documents.orgId, org.id), eq(documents.kind, "tax_invoice"), inArray(documents.membershipId, ids)));
  const taxed = refund.parts.filter((x) => invoices.some((i) => i.membershipId === x.id));
  if (taxed.length === 0) return [];
  const ms = await tx.select().from(memberships).where(and(eq(memberships.orgId, org.id), inArray(memberships.id, taxed.map((x) => x.id))));
  const lines = taxed.map((x) => {
    const m = ms.find((y) => y.id === x.id)!;
    return { line: membershipLine(m, x.amount), gstBp: m.gstBp ?? 0, ...splitGst(x.amount, m.gstBp ?? 0) };
  });
  const total = taxed.reduce((s, x) => s + x.amount, 0);
  const gst = lines.reduce((s, l) => s + l.gst, 0);
  const rates = new Set(lines.map((l) => l.gstBp));
  const paper = await issueDocument(
    tx,
    org,
    {
      kind: "credit_note",
      customerId: p.customerId,
      membershipId: taxed.length === 1 ? taxed[0].id : undefined,
      paymentId: p.id,
      refundId: refund.id,
      totalPaise: total,
      tax: { base: total - gst, gst },
      // One rate is printed only when there is one.
      snapshot: { lines: lines.map((l) => l.line), gstBp: rates.size === 1 ? lines[0].gstBp : 0, mode: refund.mode, against: invoices.map((i) => i.number) },
    },
    now,
  );
  return [paper];
}

export interface RefundInput {
  orgId: string;
  /** The owner. The route lets nobody else in. */
  staffId: string;
  paymentId: string;
  amountPaise: number;
  mode: PaymentMode;
  reason: string;
  /** For cash: whose drawer it came from. Left out: the owner's own. */
  paidBy?: string;
}

/** Give back all or part of a payment. The payment and the dues stay as they are; the money leaves the collections. */
export async function refundPayment(db: Db, input: RefundInput, nowMs = Date.now()) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const org = await orgById(tx, input.orgId);
    const p = await lockedPayment(tx, org.id, input.paymentId);
    if (p.status === "cancelled") throw new StoreError(409, "This payment was cancelled, so there is nothing to give back");
    const [last] = await tx
      .select({ id: refunds.id })
      .from(refunds)
      .where(and(eq(refunds.orgId, org.id), eq(refunds.paymentId, p.id), eq(refunds.amountPaise, input.amountPaise), gte(refunds.createdAt, new Date(nowMs - REPEAT_MS))))
      .limit(1);
    if (last) throw new StoreError(409, `${formatINR(input.amountPaise)} was given back from this payment a moment ago. If you gave it back twice, wait 30 seconds and save it again.`);
    const already = await refundedSoFar(tx, p);
    const paid = await partsOf(tx, p);
    const parts = checked(() => refundParts(paid, already, input.amountPaise));
    const paidBy = input.mode === "cash" && input.paidBy ? input.paidBy : input.staffId;
    if (input.mode === "cash") await holdOpenDay(tx, org.id, paidBy, nowMs);

    const id = newId("ref");
    await tx.insert(refunds).values({ id, orgId: org.id, paymentId: p.id, amountPaise: input.amountPaise, mode: input.mode, reason: input.reason, staffId: input.staffId, paidBy, createdAt: now });
    const papers = await issueCreditNote(tx, org, p, { id, mode: input.mode, parts }, now);
    await logAudit(tx, org.id, { staffId: input.staffId, action: "refund", entity: "payment", entityId: p.id, before: { refundedPaise: already }, after: { refundedPaise: already + input.amountPaise, amountPaise: input.amountPaise, mode: input.mode }, reason: input.reason }, now);
    return { papers, leftPaise: p.amountPaise - already - input.amountPaise };
  });
}
