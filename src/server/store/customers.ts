import { and, asc, desc, eq } from "drizzle-orm";
import { hasConsent, NOTICE_VERSION, purposeFor, type ConsentChannel, type ConsentPurpose } from "@/domain";
import type { Db, Tx } from "../db/client";
import { consentRecords, customers } from "../db/schema";
import { messaging } from "../adapters/messaging";
import { notFound, StoreError } from "./errors";
import { newId } from "./ids";
import type { Org } from "./org";

export type Customer = typeof customers.$inferSelect;

export async function customerById(db: Db | Tx, orgId: string, customerId: string): Promise<Customer> {
  const [c] = await db.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId)));
  if (!c) throw notFound("Member");
  return c;
}

/** Everyone on one phone: a family can share it. Members come before walk-ins, then the order they were added. */
export async function customersByPhone(db: Db | Tx, orgId: string, phone: string): Promise<Customer[]> {
  return db.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.phone, phone))).orderBy(desc(customers.kind), asc(customers.familyNo));
}

export async function customerByAccessToken(db: Db | Tx, token: string): Promise<Customer> {
  const [c] = await db.select().from(customers).where(eq(customers.accessToken, token));
  if (!c) throw notFound("Member");
  return c;
}

/** Append one consent record per purpose given. */
export async function recordConsent(
  tx: Db | Tx,
  orgId: string,
  customerId: string,
  choices: Partial<Record<ConsentPurpose, boolean>>,
  channel: ConsentChannel,
  now: Date,
): Promise<void> {
  const rows = (Object.entries(choices) as [ConsentPurpose, boolean | undefined][])
    .filter(([, v]) => v !== undefined)
    .map(([purpose, granted]) => ({
      id: newId("cns"),
      orgId,
      customerId,
      purpose,
      granted: granted!,
      noticeVersion: NOTICE_VERSION,
      channel,
      createdAt: now,
    }));
  if (rows.length) await tx.insert(consentRecords).values(rows);
}

/**
 * Record what a public form says, but only for a purpose with no answer on file. The form cannot prove who
 * typed the phone, so it must not change a choice that the person already made.
 */
export async function recordFirstConsent(tx: Db | Tx, orgId: string, customerId: string, choices: Record<ConsentPurpose, boolean>, channel: ConsentChannel, now: Date): Promise<void> {
  const answered = await tx
    .selectDistinct({ purpose: consentRecords.purpose })
    .from(consentRecords)
    .where(and(eq(consentRecords.orgId, orgId), eq(consentRecords.customerId, customerId)));
  const open = Object.fromEntries(Object.entries(choices).filter(([purpose]) => !answered.some((a) => a.purpose === purpose)));
  await recordConsent(tx, orgId, customerId, open, channel, now);
}

/** Whether the person ever said yes or no to messages. Imported members have not been asked. */
export async function hasAnsweredConsent(db: Db | Tx, orgId: string, customerId: string): Promise<boolean> {
  const [any] = await db.select({ id: consentRecords.id }).from(consentRecords).where(and(eq(consentRecords.orgId, orgId), eq(consentRecords.customerId, customerId))).limit(1);
  return any !== undefined;
}

/** The desk asked a member who had no answer on file. An answer the member already gave can only be changed on their own page. */
export async function askConsentAtDesk(db: Db, orgId: string, customerId: string, choices: Record<ConsentPurpose, boolean>, now = new Date()) {
  return db.transaction(async (tx) => {
    const [customer] = await tx.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId))).for("update");
    if (!customer) throw notFound("Member");
    if (await hasAnsweredConsent(tx, orgId, customer.id)) throw new StoreError(409, `${customer.name} has already answered. They can change it on their own page.`);
    await recordConsent(tx, orgId, customer.id, choices, "desk", now);
    return consentState(tx, orgId, customer.id);
  });
}

export async function consentState(db: Db | Tx, orgId: string, customerId: string): Promise<Record<ConsentPurpose, boolean>> {
  const rows = await db
    .select()
    .from(consentRecords)
    .where(and(eq(consentRecords.orgId, orgId), eq(consentRecords.customerId, customerId)))
    .orderBy(asc(consentRecords.createdAt));
  const recs = rows.map((r) => ({ purpose: r.purpose, granted: r.granted, at: r.createdAt.getTime() }));
  return { service: hasConsent(recs, "service"), marketing: hasConsent(recs, "marketing") };
}

/**
 * Send a WhatsApp to a customer through the messaging adapter, honouring consent:
 * utility messages need "service" consent, marketing needs "marketing" consent.
 * Returns "sent", "skipped" (no consent, logged) or "duplicate".
 */
export async function messageCustomer(
  tx: Db | Tx,
  org: Org,
  customer: Customer,
  msg: { template: string; category: "utility" | "marketing"; body: string; dedupeKey?: string },
  now: Date,
): Promise<"sent" | "skipped" | "duplicate"> {
  const consent = await consentState(tx, org.id, customer.id);
  const allowed = consent[purposeFor(msg.category)];
  const inserted = await messaging().sendWhatsApp(
    tx as Tx,
    { orgId: org.id, customerId: customer.id, to: customer.phone, allowed, ...msg },
    now,
  );
  if (!inserted) return "duplicate";
  return allowed ? "sent" : "skipped";
}
