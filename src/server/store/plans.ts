import { and, asc, eq } from "drizzle-orm";
import { chargesGst, daysForMonths, DEFAULT_GST_BP, splitGst, starterPlans, type GstStatus } from "@/domain";
import type { Db, Tx } from "../db/client";
import { orgs, plans } from "../db/schema";
import { notFound, StoreError } from "./errors";
import { newId } from "./ids";
import type { Org } from "./org";

export type Plan = typeof plans.$inferSelect;

export async function listPlans(db: Db | Tx, orgId: string, includeInactive = false): Promise<Plan[]> {
  const rows = await db.select().from(plans).where(eq(plans.orgId, orgId)).orderBy(asc(plans.durationDays));
  return includeInactive ? rows : rows.filter((p) => p.active);
}

export async function planById(db: Db | Tx, orgId: string, planId: string): Promise<Plan> {
  const [p] = await db.select().from(plans).where(and(eq(plans.orgId, orgId), eq(plans.id, planId)));
  if (!p) throw notFound("Plan");
  return p;
}

/** What the owner types. The length is in months or in days, never both; the price is what the member pays. */
export interface PlanInput {
  id?: string;
  name: string;
  durationMonths: number | null;
  durationDays: number | null;
  finalPricePaise: number;
  gstBp: number;
  /** Joining fee, charged once per person. Left out: none. */
  admissionPaise?: number;
  active: boolean;
}

const MAX_PLAN_DAYS = 730;
const MAX_PLAN_MONTHS = 24;

function planValues(org: GstStatus, input: PlanInput) {
  const { durationMonths: months, durationDays: days } = input;
  if ((months === null) === (days === null)) throw new StoreError(400, "Set the plan length in months or in days");
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > MAX_PLAN_MONTHS)) throw new StoreError(400, `A plan can run for 1 to ${MAX_PLAN_MONTHS} months`);
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_PLAN_DAYS)) throw new StoreError(400, `Duration must be 1-${MAX_PLAN_DAYS} days`);
  if (!Number.isInteger(input.finalPricePaise) || input.finalPricePaise < 100 || input.finalPricePaise > 100_000_00) {
    throw new StoreError(400, "Price must be between ₹1 and ₹1,00,000");
  }
  if (![0, 500, 1200, 1800].includes(input.gstBp)) throw new StoreError(400, "GST must be 0%, 5%, 12% or 18%");
  const admissionPaise = input.admissionPaise ?? 0;
  if (!Number.isInteger(admissionPaise) || admissionPaise < 0 || admissionPaise > 100_000_00) throw new StoreError(400, "The joining fee must be between ₹0 and ₹1,00,000");
  return {
    name: input.name,
    durationMonths: months,
    durationDays: days ?? daysForMonths(months!),
    finalPricePaise: input.finalPricePaise,
    pricePaise: splitGst(input.finalPricePaise, chargesGst(org) ? input.gstBp : 0).base,
    gstBp: input.gstBp,
    admissionPaise,
    active: input.active,
  };
}

export async function savePlan(db: Db, org: Org, input: PlanInput): Promise<Plan> {
  const values = planValues(org, input);
  if (input.id) {
    const [p] = await db.update(plans).set(values).where(and(eq(plans.orgId, org.id), eq(plans.id, input.id))).returning();
    if (!p) throw notFound("Plan");
    return p;
  }
  const [p] = await db.insert(plans).values({ id: newId("pln"), orgId: org.id, ...values }).returning();
  return p;
}

/** Fill an empty price list from the monthly price. Refused once the gym has a plan, so a second tap adds nothing. */
export async function addStarterPlans(db: Db, org: Org, monthlyPaise: number): Promise<Plan[]> {
  const rows = starterPlans(monthlyPaise).map((p) => ({ id: newId("pln"), orgId: org.id, ...planValues(org, { ...p, durationDays: null, gstBp: DEFAULT_GST_BP, active: true }) }));
  return db.transaction(async (tx) => {
    await tx.select({ id: orgs.id }).from(orgs).where(eq(orgs.id, org.id)).for("no key update");
    if ((await listPlans(tx, org.id)).length > 0) throw new StoreError(409, "This gym already has plans. Edit them in the list.");
    return tx.insert(plans).values(rows).returning();
  });
}
