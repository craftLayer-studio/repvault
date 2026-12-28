import { and, desc, eq, inArray } from "drizzle-orm";
import { billDue, billDueDay, bonusText, cancelBlock } from "@/domain";
import type { Db } from "../db/client";
import { memberships, payments, refunds, staff } from "../db/schema";
import { auditOfMember } from "./audit";
import { hasAnsweredConsent } from "./customers";
import { listPapers } from "./documents";
import { duesOf, summarize, toBill } from "./memberships";
import { listMembers } from "./roster";
import { notFound } from "./errors";

/** Who is looking: it decides which payments they may cancel. */
export interface Viewer {
  staffId: string;
  isOwner: boolean;
}

/** Everything staff see about one member: plans with the deal that was made, payments, papers and what was changed. */
export async function memberProfile(db: Db, orgId: string, customerId: string, viewer: Viewer, nowMs = Date.now()) {
  const person = (await listMembers(db, orgId, nowMs)).find((m) => m.id === customerId);
  if (!person) throw notFound("Member");
  const mine = and(eq(memberships.orgId, orgId), eq(memberships.customerId, customerId));
  const [plans, paid, papers, people, history, isAsked] = await Promise.all([
    db.select().from(memberships).where(mine).orderBy(desc(memberships.startAt)),
    db.select().from(payments).where(and(eq(payments.orgId, orgId), eq(payments.customerId, customerId))).orderBy(desc(payments.paidAt), desc(payments.invoiceNo)),
    listPapers(db, orgId, customerId),
    db.select({ id: staff.id, name: staff.name }).from(staff).where(eq(staff.orgId, orgId)),
    auditOfMember(db, orgId, customerId),
    hasAnsweredConsent(db, orgId, customerId),
  ]);
  const back = paid.length ? await db.select().from(refunds).where(and(eq(refunds.orgId, orgId), inArray(refunds.paymentId, paid.map((p) => p.id)))).orderBy(refunds.createdAt) : [];
  const staffName = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  return {
    person,
    duesPaise: duesOf(plans),
    /** They never said yes or no to messages, so the desk can ask. */
    needsConsentAnswer: !isAsked,
    plans: plans.map((m) => ({
      ...summarize(m, nowMs),
      planPaise: m.totalPaise + m.discountPaise - m.admissionPaise,
      discountPaise: m.discountPaise,
      discountReason: m.discountReason,
      admissionPaise: m.admissionPaise,
      free: bonusText(m),
      writtenOffPaise: m.writtenOffPaise,
      dueDay: billDue(toBill(m)) > 0 ? billDueDay(toBill(m)) : null,
      isOpening: m.isOpening,
      soldBy: staffName(m.soldBy),
      invoice: papers.find((p) => p.kind === "tax_invoice" && p.membershipId === m.id) ?? null,
    })),
    history,
    payments: paid.map((p) => {
      const given = back.filter((r) => r.paymentId === p.id);
      const refundedPaise = given.reduce((s, r) => s + r.amountPaise, 0);
      const isCancelled = p.status === "cancelled";
      return {
        id: p.id,
        number: p.invoiceNo,
        amountPaise: p.amountPaise,
        mode: p.mode,
        paidAt: p.paidAt.getTime(),
        takenBy: staffName(p.recordedBy),
        // Payments from before receipts existed have a number and no page.
        link: papers.find((d) => d.kind === "receipt" && d.paymentId === p.id)?.link ?? null,
        isCancelled,
        cancelReason: p.cancelReason,
        refunds: given.map((r) => ({ id: r.id, amountPaise: r.amountPaise, mode: r.mode, reason: r.reason, at: r.createdAt.getTime(), link: papers.find((d) => d.refundId === r.id)?.link ?? null })),
        canCancel: !isCancelled && refundedPaise === 0 && cancelBlock({ isOwner: viewer.isOwner, isOwn: p.recordedBy === viewer.staffId, paidAt: p.paidAt.getTime(), now: nowMs }) === null,
        /** What the owner can still give back. */
        refundablePaise: viewer.isOwner && !isCancelled ? p.amountPaise - refundedPaise : 0,
      };
    }),
  };
}
