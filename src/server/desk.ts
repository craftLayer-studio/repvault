import { planLengthText, planPrice, saleBill } from "@/domain";
import type { Desk } from "@/components/SellPanel";
import type { Db } from "./db/client";
import type { Org } from "./store/org";
import { listPlans } from "./store/plans";

/** What the sale and payment panels need: plans at today's prices, and what this person may do. */
export async function deskContext(db: Db, org: Org, role: string): Promise<Desk> {
  const plans = await listPlans(db, org.id);
  return {
    gym: org.name,
    now: Date.now(),
    isOwner: role === "owner",
    deskDiscountBp: org.deskDiscountBp,
    plans: plans.map((p) => ({
      id: p.id,
      name: p.name,
      length: planLengthText(p),
      durationMonths: p.durationMonths,
      durationDays: p.durationDays,
      totalPaise: planPrice(org, p).total,
      gstBp: saleBill(org, p, { discountPaise: 0, admissionPaise: 0 }).gstBp,
      admissionPaise: p.admissionPaise,
    })),
  };
}
