import { and, asc, desc, eq } from "drizzle-orm";
import {
  billDue,
  daysToExpiry,
  freeze,
  isFrozen,
  memberDues,
  membershipStatus,
  type MembershipBill,
  type MembershipPeriod,
  type MembershipStatus,
} from "@/domain";
import type { Db, Tx } from "../db/client";
import { customers, memberships } from "../db/schema";
import { payments as paymentAdapter } from "../adapters/payments";
import { appUrl } from "../config";
import type { Customer } from "./customers";
import { checked, notFound } from "./errors";
import type { Org } from "./org";

export type Membership = typeof memberships.$inferSelect;

export const toPeriod = (m: Membership): MembershipPeriod => ({
  startAt: m.startAt.getTime(),
  endAt: m.endAt.getTime(),
  frozenFrom: m.frozenFrom?.getTime() ?? null,
  frozenUntil: m.frozenUntil?.getTime() ?? null,
});

export const toBill = (m: Membership): MembershipBill => ({
  id: m.id,
  startAt: m.startAt.getTime(),
  totalPaise: m.totalPaise,
  paidPaise: m.paidPaise,
  writtenOffPaise: m.writtenOffPaise,
  dueOn: m.dueOn?.getTime() ?? null,
});

/** What a member owes, given all their memberships. Every screen and message takes dues from here. */
export const duesOf = (ms: readonly Membership[]): number => memberDues(ms.map(toBill));

export interface MembershipSummary {
  id: string;
  planId: string;
  planName: string;
  startAt: number;
  endAt: number;
  status: MembershipStatus;
  daysToExpiry: number;
  /** While frozen: the first day the member may train again. */
  frozenUntil: number | null;
  totalPaise: number;
  paidPaise: number;
  /** Due on this membership alone; what the member owes in all is `duesOf`. */
  duesPaise: number;
}

export function summarize(m: Membership, now: number): MembershipSummary {
  const p = toPeriod(m);
  return {
    id: m.id,
    planId: m.planId,
    planName: m.planName,
    startAt: p.startAt,
    endAt: p.endAt,
    status: membershipStatus(p, now),
    daysToExpiry: daysToExpiry(p, now),
    frozenUntil: isFrozen(p, now) ? p.frozenUntil! : null,
    totalPaise: m.totalPaise,
    paidPaise: m.paidPaise,
    duesPaise: billDue(toBill(m)),
  };
}

/** Everything about one person's money waits for this lock, so two taps never work from the same old figures. */
export async function lockCustomer(tx: Tx, orgId: string, customerId: string): Promise<void> {
  await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId))).for("update");
}

/** What one member owes over every membership, current or expired. */
export async function customerDues(db: Db | Tx, orgId: string, customerId: string): Promise<number> {
  return duesOf(await db.select().from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.customerId, customerId))));
}

/** The membership with the latest end date (the one renewals extend from). */
export async function latestMembership(db: Db | Tx, orgId: string, customerId: string): Promise<Membership | null> {
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.customerId, customerId)))
    .orderBy(desc(memberships.endAt))
    .limit(1);
  return m ?? null;
}

/** Membership covering today, if any (a renewal bought early may start later). */
export async function currentMembership(db: Db | Tx, orgId: string, customerId: string, now: number): Promise<Membership | null> {
  const rows = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.customerId, customerId)))
    .orderBy(asc(memberships.startAt));
  const live = rows.find((m) => {
    const s = membershipStatus(toPeriod(m), now);
    return s === "active" || s === "expiring" || s === "frozen";
  });
  return live ?? rows.at(-1) ?? null;
}

export function memberLink(c: Pick<Customer, "accessToken">): string {
  return `${appUrl()}/m/${c.accessToken}`;
}

export function upiLink(org: Org, amount: number, note: string, reference: string): string {
  return paymentAdapter().paymentLink({ vpa: org.upiVpa, payeeName: org.name, amount, note, reference });
}

export async function freezeMembership(db: Db, orgId: string, membershipId: string, days: number, nowMs = Date.now()) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId)));
  if (!m) throw notFound("Membership");
  const next = checked(() => freeze(toPeriod(m), days, nowMs));
  const [row] = await db
    .update(memberships)
    .set({ endAt: new Date(next.endAt), frozenFrom: new Date(next.frozenFrom!), frozenUntil: new Date(next.frozenUntil!) })
    .where(eq(memberships.id, m.id))
    .returning();
  return summarize(row, nowMs);
}
