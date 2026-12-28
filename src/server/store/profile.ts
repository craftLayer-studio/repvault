import { and, desc, eq } from "drizzle-orm";
import { billDue, billDueDay, bonusText } from "@/domain";
import type { Db } from "../db/client";
import { memberships, payments, staff } from "../db/schema";
import { listPapers } from "./documents";
import { duesOf, summarize, toBill } from "./memberships";
import { listMembers } from "./roster";
import { notFound } from "./errors";

/** Everything staff see about one member: plans with the deal that was made, payments and papers. */
export async function memberProfile(db: Db, orgId: string, customerId: string, nowMs = Date.now()) {
  const person = (await listMembers(db, orgId, nowMs)).find((m) => m.id === customerId);
  if (!person) throw notFound("Member");
  const mine = and(eq(memberships.orgId, orgId), eq(memberships.customerId, customerId));
  const [plans, paid, papers, people] = await Promise.all([
    db.select().from(memberships).where(mine).orderBy(desc(memberships.startAt)),
    db.select().from(payments).where(and(eq(payments.orgId, orgId), eq(payments.customerId, customerId))).orderBy(desc(payments.paidAt), desc(payments.invoiceNo)),
    listPapers(db, orgId, customerId),
    db.select({ id: staff.id, name: staff.name }).from(staff).where(eq(staff.orgId, orgId)),
  ]);
  const staffName = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  return {
    person,
    duesPaise: duesOf(plans),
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
    payments: paid.map((p) => ({
      id: p.id,
      number: p.invoiceNo,
      amountPaise: p.amountPaise,
      mode: p.mode,
      paidAt: p.paidAt.getTime(),
      takenBy: staffName(p.recordedBy),
      // Payments from before receipts existed have a number and no page.
      link: papers.find((d) => d.paymentId === p.id)?.link ?? null,
    })),
  };
}
