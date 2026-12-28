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
  /** Most the front desk may take off a plan, in basis points. */
  deskDiscountBp: number;
  /** Service code (SAC) on tax invoices. */
  serviceCode: string;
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
  if (!Number.isInteger(input.deskDiscountBp) || input.deskDiscountBp < 0 || input.deskDiscountBp > 10_000) throw new StoreError(400, "The front desk's discount limit must be from 0% to 100%");
  if (!/^\d{4,8}$/.test(input.serviceCode)) throw new StoreError(400, "The service code is 4 to 8 digits, for example 999723");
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
      deskDiscountBp: input.deskDiscountBp,
      serviceCode: input.serviceCode,
    })
    .where(eq(orgs.id, org.id))
    .returning();
  return saved;
}
