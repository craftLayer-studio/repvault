import { and, eq } from "drizzle-orm";
import { isValidVpa } from "@/domain";
import type { Db } from "../db/client";
import { customers, payments } from "../db/schema";
import type { Org } from "./org";
import { listPlans } from "./plans";

export type SetupStep = { key: "gym" | "plans" | "members" | "payment"; isDone: boolean };

/** What a new gym still has to do, read from its own data so nobody has to tick anything. */
export async function setupSteps(db: Db, org: Org): Promise<SetupStep[]> {
  const [plans, member, payment] = await Promise.all([
    listPlans(db, org.id),
    db.select({ id: customers.id }).from(customers).where(and(eq(customers.orgId, org.id), eq(customers.kind, "member"))).limit(1),
    db.select({ id: payments.id }).from(payments).where(eq(payments.orgId, org.id)).limit(1),
  ]);
  return [
    { key: "gym", isDone: org.gstRegistered !== null && isValidVpa(org.upiVpa) && org.whatsapp !== "" },
    { key: "plans", isDone: plans.length > 0 },
    { key: "members", isDone: member.length > 0 },
    { key: "payment", isDone: payment.length > 0 },
  ];
}
