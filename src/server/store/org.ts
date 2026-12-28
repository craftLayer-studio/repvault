import { eq } from "drizzle-orm";
import { cleanReceiptPrefix, isValidGstin, isValidVpa } from "@/domain";
import type { Db, Tx } from "../db/client";
import { orgs } from "../db/schema";
import { notFound, StoreError } from "./errors";

export type Org = typeof orgs.$inferSelect;

export async function orgById(db: Db | Tx, orgId: string): Promise<Org> {
  const [org] = await db.select().from(orgs).where(eq(orgs.id, orgId));
  if (!org) throw notFound("Gym");
  return org;
}

export async function orgByCheckinToken(db: Db, token: string): Promise<Org> {
  const [org] = await db.select().from(orgs).where(eq(orgs.checkinToken, token));
  if (!org) throw notFound("Gym");
  return org;
}

export async function orgByTrialToken(db: Db, token: string): Promise<Org> {
  const [org] = await db.select().from(orgs).where(eq(orgs.trialToken, token));
  if (!org) throw notFound("Gym");
  return org;
}

export interface GymDetails {
  name: string;
  city: string;
  address: string;
  upiVpa: string;
  /** E.164. */
  whatsapp: string;
  gstRegistered: boolean;
  gstin: string | null;
  receiptPrefix: string;
}

/** Every visitor shares the demo gym, so nobody may point its name or its payments somewhere else. */
const DEMO_LOCKED = ["name", "city", "address", "upiVpa", "whatsapp"] as const;

export async function updateGym(db: Db, orgId: string, input: GymDetails): Promise<Org> {
  const org = await orgById(db, orgId);
  if (org.isDemo && DEMO_LOCKED.some((k) => input[k] !== org[k])) throw new StoreError(403, "The demo gym keeps its name, address, UPI ID and WhatsApp number, because every visitor shares it. You can change the GST answer and the receipt letters.");
  if (!isValidVpa(input.upiVpa)) throw new StoreError(400, "Enter a UPI ID like yourgym@okbank");
  const gstin = input.gstin?.replace(/\s/g, "").toUpperCase() ?? "";
  if (input.gstRegistered && !isValidGstin(gstin)) throw new StoreError(400, "Enter the 15-character GSTIN from your GST certificate");
  const receiptPrefix = cleanReceiptPrefix(input.receiptPrefix);
  if (receiptPrefix === null) throw new StoreError(400, "The receipt letters can be up to 4 letters, A to Z");
  const [saved] = await db
    .update(orgs)
    .set({
      name: input.name,
      city: input.city,
      address: input.address,
      upiVpa: input.upiVpa,
      whatsapp: input.whatsapp,
      gstRegistered: input.gstRegistered,
      gstin: input.gstRegistered ? gstin : null,
      receiptPrefix: receiptPrefix || null,
    })
    .where(eq(orgs.id, org.id))
    .returning();
  return saved;
}

/** Next GST invoice number for the org, e.g. "RV-2026-000123". Call inside a transaction. */
export async function nextInvoiceNo(tx: Tx, orgId: string, now: Date): Promise<string> {
  const { sql } = await import("drizzle-orm");
  const [row] = await tx
    .update(orgs)
    .set({ invoiceSeq: sql`${orgs.invoiceSeq} + 1` })
    .where(eq(orgs.id, orgId))
    .returning({ seq: orgs.invoiceSeq });
  return `RV-${now.getUTCFullYear()}-${String(row.seq).padStart(6, "0")}`;
}
