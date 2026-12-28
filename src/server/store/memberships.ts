import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  allocatePayment,
  daysToExpiry,
  dues,
  freeze,
  isFrozen,
  memberDues,
  membershipStatus,
  nameKey,
  planPeriod,
  planPrice,
  receiptText,
  renewalFirstDay,
  welcomeText,
  type MembershipBill,
  type MembershipPeriod,
  type MembershipStatus,
} from "@/domain";
import type { Db, Tx } from "../db/client";
import { customers, memberships, payments } from "../db/schema";
import { payments as paymentAdapter } from "../adapters/payments";
import { appUrl } from "../config";
import { customerById, customersByPhone, messageCustomer, recordConsent, type Customer } from "./customers";
import { notFound, StoreError } from "./errors";
import { newId, newToken } from "./ids";
import { nextInvoiceNo, orgById, type Org } from "./org";
import { planById } from "./plans";

export type Membership = typeof memberships.$inferSelect;
export type PaymentMode = "upi" | "cash" | "card";

export const toPeriod = (m: Membership): MembershipPeriod => ({
  startAt: m.startAt.getTime(),
  endAt: m.endAt.getTime(),
  frozenFrom: m.frozenFrom?.getTime() ?? null,
  frozenUntil: m.frozenUntil?.getTime() ?? null,
});

const toBill = (m: Membership): MembershipBill => ({ id: m.id, startAt: m.startAt.getTime(), totalPaise: m.totalPaise, paidPaise: m.paidPaise });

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
    duesPaise: dues(m.totalPaise, m.paidPaise),
  };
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

async function insertPayment(
  tx: Tx,
  org: Org,
  p: { customerId: string; membershipId?: string; ptSessionId?: string; amount: number; mode: PaymentMode; staffId?: string },
  now: Date,
): Promise<string> {
  const invoiceNo = await nextInvoiceNo(tx, org.id, now);
  await tx.insert(payments).values({
    id: newId("pay"),
    orgId: org.id,
    customerId: p.customerId,
    membershipId: p.membershipId ?? null,
    ptSessionId: p.ptSessionId ?? null,
    amountPaise: p.amount,
    mode: p.mode,
    invoiceNo,
    paidAt: now,
    recordedBy: p.staffId ?? null,
  });
  return invoiceNo;
}

export interface NewCustomer {
  name: string;
  phone: string;
  consentService: boolean;
  consentMarketing: boolean;
  /** Staff confirmed that someone else in the family already uses this number. */
  sharesPhone?: boolean;
}

/**
 * The person typed at the desk. The same name on the same number is the person we have. Another name on
 * a known number is asked about first, so a plan never lands on the wrong member of a family.
 */
async function findOrAddCustomer(tx: Tx, org: Org, input: NewCustomer, now: Date): Promise<Customer> {
  // Someone else can take the same number between the read and the write; then look again.
  for (let attempt = 0; attempt < 5; attempt++) {
    const onPhone = await customersByPhone(tx, org.id, input.phone);
    const same = onPhone.find((c) => nameKey(c.name) === nameKey(input.name));
    if (same) return same;
    if (onPhone.length > 0 && !input.sharesPhone) {
      throw new StoreError(409, `${onPhone.map((c) => c.name).join(" and ")} already uses this number. Find them under Members, or tick "Someone else in the family uses this number" to add ${input.name}.`);
    }
    const [added] = await tx
      .insert(customers)
      .values({
        id: newId("cus"),
        orgId: org.id,
        phone: input.phone,
        familyNo: Math.max(-1, ...onPhone.map((c) => c.familyNo)) + 1,
        name: input.name,
        kind: "member",
        source: "desk",
        accessToken: newToken(),
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (!added) continue;
    await recordConsent(tx, org.id, added.id, { service: input.consentService, marketing: input.consentMarketing }, "desk", now);
    return added;
  }
  throw new StoreError(409, "This number is being added on another screen. Try again.");
}

export interface SellInput {
  orgId: string;
  staffId?: string;
  /** Existing customer (lead or member) ... */
  customerId?: string;
  /** ... or a new walk-in registered at the desk. */
  newCustomer?: NewCustomer;
  planId: string;
  paidPaise: number;
  mode: PaymentMode;
  consentChannel?: "desk" | "member_page";
}

/** The same plan sold twice to one member within this time is a second tap, not a second sale. */
const DOUBLE_TAP_MS = 30_000;

/**
 * Sell a new membership or a renewal. The price comes from the plan (`planPrice`), never the client.
 * Renewals start the day after the current one ends, so early renewers lose nothing.
 */
export async function sellMembership(db: Db, input: SellInput, nowMs = Date.now()) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const org = await orgById(tx, input.orgId);
    const plan = await planById(tx, org.id, input.planId);
    if (!plan.active) throw new StoreError(400, "That plan is no longer on sale");

    let customer: Customer;
    if (input.customerId) {
      customer = await customerById(tx, org.id, input.customerId);
    } else if (input.newCustomer) {
      customer = await findOrAddCustomer(tx, org, input.newCustomer, now);
    } else {
      throw new StoreError(400, "Pick a member or enter a new one");
    }

    // Two sales to one member wait for each other, so the second sees the first one's dates.
    await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.orgId, org.id), eq(customers.id, customer.id))).for("update");
    const { total } = planPrice(org, plan);
    if (!Number.isInteger(input.paidPaise) || input.paidPaise < 0 || input.paidPaise > total) {
      throw new StoreError(400, `Amount paid must be between ₹0 and the plan total`);
    }
    const prev = await latestMembership(tx, org.id, customer.id);
    if (prev && prev.planId === plan.id && Math.abs(nowMs - prev.createdAt.getTime()) < DOUBLE_TAP_MS) {
      throw new StoreError(409, `${plan.name} was sold to ${customer.name} a moment ago. Open the member's page before you sell it again.`);
    }
    const isRenewal = prev !== null;
    const period = planPeriod(plan, renewalFirstDay(prev ? toPeriod(prev) : null, nowMs));
    const [m] = await tx
      .insert(memberships)
      .values({
        id: newId("mem"),
        orgId: org.id,
        customerId: customer.id,
        planId: plan.id,
        planName: plan.name,
        startAt: new Date(period.startAt),
        endAt: new Date(period.endAt),
        totalPaise: total,
        paidPaise: input.paidPaise,
        createdAt: now,
      })
      .returning();
    await tx
      .update(customers)
      .set({
        kind: "member",
        leadStage: customer.kind === "lead" ? "converted" : customer.leadStage,
        memberSince: customer.memberSince ?? new Date(period.startAt),
      })
      .where(eq(customers.id, customer.id));

    let invoiceNo: string | null = null;
    if (input.paidPaise > 0) {
      invoiceNo = await insertPayment(tx, org, { customerId: customer.id, membershipId: m.id, amount: input.paidPaise, mode: input.mode, staffId: input.staffId }, now);
    }
    if (isRenewal && invoiceNo) {
      await messageCustomer(tx, org, customer, { template: "payment_receipt", category: "utility", body: receiptText({ name: customer.name, gym: org.name, amount: input.paidPaise, invoiceNos: [invoiceNo], endAt: period.endAt }) }, now);
    } else if (!isRenewal) {
      await messageCustomer(tx, org, customer, { template: "welcome", category: "utility", body: welcomeText({ name: customer.name, gym: org.name, plan: plan.name, endAt: period.endAt, link: memberLink(customer) }) }, now);
    }
    return { membership: summarize(m, nowMs), customerId: customer.id, invoiceNo, isRenewal };
  });
}

/**
 * Record a payment against everything a member owes, oldest due first. A payment that spans several
 * memberships becomes one numbered payment row per membership, all or nothing.
 */
export async function recordPayment(
  db: Db,
  input: { orgId: string; customerId: string; amountPaise: number; mode: PaymentMode; staffId?: string },
  nowMs = Date.now(),
) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const org = await orgById(tx, input.orgId);
    const customer = await customerById(tx, org.id, input.customerId);
    // Locked, so two payments taken at the same moment cannot both clear the same due.
    const ms = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, org.id), eq(memberships.customerId, customer.id)))
      .orderBy(asc(memberships.startAt))
      .for("update");
    const owed = duesOf(ms);
    if (owed === 0) throw new StoreError(409, "Nothing is due from this member");
    let parts: ReturnType<typeof allocatePayment>;
    try {
      parts = allocatePayment(ms.map(toBill), input.amountPaise);
    } catch (err) {
      throw new StoreError(400, (err as Error).message);
    }
    const invoiceNos: string[] = [];
    for (const part of parts) {
      await tx
        .update(memberships)
        .set({ paidPaise: sql`${memberships.paidPaise} + ${part.amount}` })
        .where(and(eq(memberships.orgId, org.id), eq(memberships.id, part.id)));
      invoiceNos.push(await insertPayment(tx, org, { customerId: customer.id, membershipId: part.id, amount: part.amount, mode: input.mode, staffId: input.staffId }, now));
    }
    const lastDay = Math.max(...ms.map((m) => m.endAt.getTime()));
    const endAt = daysToExpiry({ endAt: lastDay }, nowMs) < 0 ? null : lastDay;
    await messageCustomer(tx, org, customer, { template: "payment_receipt", category: "utility", body: receiptText({ name: customer.name, gym: org.name, amount: input.amountPaise, invoiceNos, endAt }) }, now);
    return { invoiceNos, duesPaise: owed - input.amountPaise };
  });
}

export async function freezeMembership(db: Db, orgId: string, membershipId: string, days: number, nowMs = Date.now()) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId)));
  if (!m) throw notFound("Membership");
  let next: MembershipPeriod;
  try {
    next = freeze(toPeriod(m), days, nowMs);
  } catch (err) {
    throw new StoreError(400, (err as Error).message);
  }
  const [row] = await db
    .update(memberships)
    .set({ endAt: new Date(next.endAt), frozenFrom: new Date(next.frozenFrom!), frozenUntil: new Date(next.frozenUntil!) })
    .where(eq(memberships.id, m.id))
    .returning();
  return summarize(row, nowMs);
}

/**
 * Demo stand-in for a payment-gateway webhook: the member tapped the UPI link and "paid".
 * Renews with the chosen plan (or clears dues when planId is omitted), paid in full by UPI.
 */
export async function simulateMemberPayment(db: Db, accessToken: string, planId: string | null, nowMs = Date.now()) {
  const [c] = await db.select().from(customers).where(eq(customers.accessToken, accessToken));
  if (!c) throw notFound("Member");
  if (planId) {
    const plan = await planById(db, c.orgId, planId);
    const { total } = planPrice(await orgById(db, c.orgId), plan);
    return sellMembership(db, { orgId: c.orgId, customerId: c.id, planId, paidPaise: total, mode: "upi" }, nowMs);
  }
  return recordPayment(db, { orgId: c.orgId, customerId: c.id, amountPaise: await customerDues(db, c.orgId, c.id), mode: "upi" }, nowMs);
}
