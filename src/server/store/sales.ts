import { eq } from "drizzle-orm";
import {
  discountNeedsOwner,
  formatINR,
  MAX_PAYMENT_LINES,
  nameKey,
  receiptText,
  saleBill,
  saleDueDay,
  salePeriod,
  saleStartDay,
  welcomeText,
  type DocumentLine,
  type PaperLink,
  type PaymentMode,
} from "@/domain";
import type { Db, Tx } from "../db/client";
import { customers, memberships } from "../db/schema";
import { logAudit } from "./audit";
import { customerById, customersByPhone, messageCustomer, recordConsent, type Customer } from "./customers";
import { holdOpenDay } from "./day-close";
import { issueDocument } from "./documents";
import { checked, notFound, StoreError } from "./errors";
import { newId, newToken } from "./ids";
import { customerDues, latestMembership, lockCustomer, memberLink, summarize, type Membership } from "./memberships";
import { orgById, type Org } from "./org";
import { insertPayment, membershipLine, recordPayment } from "./payments";
import { planById, type Plan } from "./plans";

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

export interface PaymentLine {
  mode: PaymentMode;
  amountPaise: number;
}

export interface SellInput {
  orgId: string;
  staffId?: string;
  /** The owner may give more discount than desk staff. */
  isOwner?: boolean;
  /** Existing customer (lead or member) ... */
  customerId?: string;
  /** ... or a new walk-in registered at the desk. */
  newCustomer?: NewCustomer;
  planId: string;
  /** First day, IST midnight. Left out: today, or right after the earlier plan. */
  startOn?: number;
  /** Do not charge the plan's joining fee. */
  waiveAdmission?: boolean;
  discountPaise?: number;
  discountReason?: string;
  bonusMonths?: number;
  bonusDays?: number;
  /** What was received now, in one or two parts. Empty when nothing was paid. */
  payments: readonly PaymentLine[];
  /** Day the rest is due, IST midnight. Left out: in 7 days. */
  dueOn?: number;
  /** The total staff saw. If the price changed since then, the sale stops instead of leaving a surprise due. */
  shownTotalPaise?: number;
}

/** The same plan sold twice to one member within this time is a second tap, not a second sale. */
const DOUBLE_TAP_MS = 30_000;

/** The joining fee belongs to a person's first plan, imported plans included. */
const admissionFor = (plan: Plan, prev: Membership | null, isWaived = false): number => (prev || isWaived ? 0 : plan.admissionPaise);

function checkPayments(lines: readonly PaymentLine[], total: number): number {
  if (lines.length > MAX_PAYMENT_LINES) throw new StoreError(400, `A sale can be paid in up to ${MAX_PAYMENT_LINES} parts`);
  if (lines.some((l) => !Number.isInteger(l.amountPaise) || l.amountPaise < 1)) throw new StoreError(400, "Each payment must be more than ₹0");
  const paid = lines.reduce((s, l) => s + l.amountPaise, 0);
  if (paid > total) throw new StoreError(400, `The payments add up to ${formatINR(paid)}, which is more than the total of ${formatINR(total)}`);
  return paid;
}

/** A gym registered for GST gives one tax invoice per sale, for the full value, whatever was paid. */
async function issueInvoice(tx: Tx, org: Org, m: Membership, bill: ReturnType<typeof saleBill>, now: Date): Promise<PaperLink> {
  const lines: DocumentLine[] = [membershipLine(m, bill.plan)];
  if (m.discountPaise > 0) lines.push({ label: "Discount", amountPaise: -m.discountPaise });
  if (m.admissionPaise > 0) lines.push({ label: "Joining fee", amountPaise: m.admissionPaise });
  return issueDocument(tx, org, { kind: "tax_invoice", customerId: m.customerId, membershipId: m.id, totalPaise: bill.total, tax: { base: bill.base, gst: bill.gst }, snapshot: { lines, gstBp: bill.gstBp } }, now);
}

/**
 * Sell a new membership or a renewal. Every amount is worked out here from the plan (`saleBill`), never
 * taken from the client. Renewals start the day after the current one ends, so early renewers lose nothing.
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
    await lockCustomer(tx, org.id, customer.id);
    const prev = await latestMembership(tx, org.id, customer.id);
    if (prev && prev.planId === plan.id && Math.abs(nowMs - prev.createdAt.getTime()) < DOUBLE_TAP_MS) {
      throw new StoreError(409, `${plan.name} was sold to ${customer.name} a moment ago. Open the member's page before you sell it again.`);
    }

    const discountPaise = input.discountPaise ?? 0;
    const bill = checked(() => saleBill(org, plan, { discountPaise, admissionPaise: admissionFor(plan, prev, input.waiveAdmission) }));
    if (input.shownTotalPaise !== undefined && input.shownTotalPaise !== bill.total) {
      throw new StoreError(409, `The total is now ${formatINR(bill.total)}, not ${formatINR(input.shownTotalPaise)}. Reload the page and check the sale again.`);
    }
    const isOverLimit = discountNeedsOwner(bill.plan, discountPaise, org.deskDiscountBp);
    if (isOverLimit && !input.isOwner) throw new StoreError(403, `The front desk can take off up to ${org.deskDiscountBp / 100}%. Ask the owner to give more.`);
    if (isOverLimit && !input.discountReason) throw new StoreError(400, `Write why the discount is more than ${org.deskDiscountBp / 100}%`);

    const bonus = { bonusMonths: input.bonusMonths ?? 0, bonusDays: input.bonusDays ?? 0 };
    const period = checked(() => salePeriod(plan, saleStartDay(prev?.endAt.getTime() ?? null, nowMs, input.startOn), bonus));
    const paidPaise = checkPayments(input.payments, bill.total);
    const dueOn = paidPaise < bill.total ? new Date(checked(() => saleDueDay(period.endAt, nowMs, input.dueOn))) : null;
    // A sale without a payment changes nobody's cash count.
    if (paidPaise > 0) await holdOpenDay(tx, org.id, input.staffId, nowMs);
    const isRenewal = prev !== null;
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
        totalPaise: bill.total,
        paidPaise,
        admissionPaise: admissionFor(plan, prev, input.waiveAdmission),
        discountPaise,
        discountReason: discountPaise > 0 ? (input.discountReason ?? null) : null,
        ...bonus,
        dueOn,
        gstBp: bill.gstBp,
        taxablePaise: bill.base,
        soldBy: input.staffId ?? null,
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
    if (isOverLimit) {
      await logAudit(tx, org.id, { staffId: input.staffId, action: "discount_over_limit", entity: "membership", entityId: m.id, before: { planPaise: bill.plan }, after: { discountPaise, totalPaise: bill.total }, reason: input.discountReason! }, now);
    }

    const waivedPaise = input.waiveAdmission ? admissionFor(plan, prev) : 0;
    if (waivedPaise > 0) {
      await logAudit(tx, org.id, { staffId: input.staffId, action: "joining_fee_waived", entity: "membership", entityId: m.id, after: { waivedPaise }, reason: "Joining fee not charged" }, now);
    }

    const papers: PaperLink[] = bill.gstBp > 0 ? [await issueInvoice(tx, org, m, bill, now)] : [];
    let left = (await customerDues(tx, org.id, customer.id)) + paidPaise;
    for (const line of input.payments) {
      left -= line.amountPaise;
      papers.push(await insertPayment(tx, org, { customerId: customer.id, parts: [{ membership: m, amount: line.amountPaise }], mode: line.mode, staffId: input.staffId, balancePaise: left }, now));
    }

    const paid = paidPaise > 0 ? { amount: paidPaise, papers } : undefined;
    if (isRenewal && paid) {
      await messageCustomer(tx, org, customer, { template: "payment_receipt", category: "utility", body: receiptText({ name: customer.name, gym: org.name, ...paid, endAt: period.endAt }) }, now);
    } else if (!isRenewal) {
      await messageCustomer(tx, org, customer, { template: "welcome", category: "utility", body: welcomeText({ name: customer.name, gym: org.name, plan: plan.name, endAt: period.endAt, link: memberLink(customer), paid }) }, now);
    }
    return { membership: summarize(m, nowMs), customerId: customer.id, papers, isRenewal };
  });
}

/** What a person would pay for a plan today without a discount: their first plan includes the joining fee. */
export const quotePlan = (org: Org, plan: Plan, latest: Membership | null) => saleBill(org, plan, { discountPaise: 0, admissionPaise: admissionFor(plan, latest) });

/**
 * Demo stand-in for a payment-gateway webhook: the member tapped the UPI link and "paid".
 * Renews with the chosen plan (or clears dues when planId is omitted), paid in full by UPI.
 */
export async function simulateMemberPayment(db: Db, accessToken: string, planId: string | null, nowMs = Date.now()) {
  const [c] = await db.select().from(customers).where(eq(customers.accessToken, accessToken));
  if (!c) throw notFound("Member");
  if (planId) {
    const plan = await planById(db, c.orgId, planId);
    const { total } = quotePlan(await orgById(db, c.orgId), plan, await latestMembership(db, c.orgId, c.id));
    return sellMembership(db, { orgId: c.orgId, customerId: c.id, planId, payments: [{ mode: "upi", amountPaise: total }] }, nowMs);
  }
  return recordPayment(db, { orgId: c.orgId, customerId: c.id, amountPaise: await customerDues(db, c.orgId, c.id), mode: "upi" }, nowMs);
}
