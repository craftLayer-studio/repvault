import { isValidGstin } from "./gym";
import { addGst, assertPaise, type Paise } from "./money";
import { saleTotal } from "./sale";

/** What decides whether a gym charges GST. `gstRegistered` is null until the owner answers the question. */
export interface GstStatus {
  gstin: string | null;
  gstRegistered?: boolean | null;
}

/** A gym with no valid GSTIN is not registered for GST and may not charge it. An owner's "no" also wins over a saved GSTIN. */
export function chargesGst(org: GstStatus): boolean {
  return org.gstRegistered !== false && isValidGstin(org.gstin?.trim() ?? "");
}

/** Take the GST out of a final amount. The base is rounded and the GST is the rest, so the two always add up. */
export function splitGst(total: Paise, rateBp: number): { base: Paise; gst: Paise; total: Paise } {
  assertPaise(total, "total");
  const base = Math.round((total * 10_000) / (10_000 + rateBp));
  return { base, gst: total - base, total };
}

/**
 * What a plan costs at this gym. The only place that decides GST: every sale, renewal, screen and
 * message takes its price from here. Without a GSTIN the plan's own rate is ignored.
 * A plan has a final price (what the member pays, GST inside). Plans saved before that have only a
 * price before GST, and GST is added on top.
 */
export function planPrice(org: GstStatus, plan: { pricePaise: Paise; finalPricePaise?: Paise | null; gstBp: number }): { base: Paise; gst: Paise; total: Paise } {
  const rate = chargesGst(org) ? plan.gstBp : 0;
  return plan.finalPricePaise == null ? addGst(plan.pricePaise, rate) : splitGst(plan.finalPricePaise, rate);
}

/**
 * The bill of one sale. GST is worked out on what is really charged, after the discount and with the
 * joining fee, and is inside the total.
 */
export function saleBill(
  org: GstStatus,
  plan: { pricePaise: Paise; finalPricePaise?: Paise | null; gstBp: number },
  deal: { discountPaise: Paise; admissionPaise: Paise },
): { plan: Paise; total: Paise; base: Paise; gst: Paise; gstBp: number } {
  const price = planPrice(org, plan).total;
  const gstBp = chargesGst(org) ? plan.gstBp : 0;
  return { plan: price, gstBp, ...splitGst(saleTotal(price, deal), gstBp) };
}
