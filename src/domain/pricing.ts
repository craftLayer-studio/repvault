import { addGst, type Paise } from "./money";

/** A gym with no GSTIN is not registered for GST and may not charge it. */
export function chargesGst(org: { gstin: string | null }): boolean {
  return !!org.gstin?.trim();
}

/**
 * What a plan costs at this gym. The only place that decides GST: every sale, renewal, screen and
 * message takes its price from here. Without a GSTIN the plan's own rate is ignored.
 */
export function planPrice(org: { gstin: string | null }, plan: { pricePaise: Paise; gstBp: number }): { base: Paise; gst: Paise; total: Paise } {
  return addGst(plan.pricePaise, chargesGst(org) ? plan.gstBp : 0);
}
