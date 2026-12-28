import { describe, expect, it } from "vitest";
import { chargesGst, planPrice } from "./pricing";

const plan = { pricePaise: 100000, gstBp: 500 };

describe("plan price", () => {
  it("adds no GST for a gym without a GSTIN, whatever rate the plan carries", () => {
    expect(planPrice({ gstin: null }, plan)).toEqual({ base: 100000, gst: 0, total: 100000 });
    expect(planPrice({ gstin: "  " }, { ...plan, gstBp: 1800 }).total).toBe(100000);
  });
  it("applies the plan's rate for a gym with a GSTIN", () => {
    const org = { gstin: "23ABCDE1234F1Z5" };
    expect(planPrice(org, plan)).toEqual({ base: 100000, gst: 5000, total: 105000 });
    expect(planPrice(org, { ...plan, gstBp: 0 }).total).toBe(100000);
  });
  it("tells screens whether to talk about GST at all", () => {
    expect(chargesGst({ gstin: null })).toBe(false);
    expect(chargesGst({ gstin: "" })).toBe(false);
    expect(chargesGst({ gstin: "23ABCDE1234F1Z5" })).toBe(true);
  });
});
