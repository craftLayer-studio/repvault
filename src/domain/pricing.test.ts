import { describe, expect, it } from "vitest";
import { chargesGst, planPrice, splitGst } from "./pricing";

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
  it("follows the owner's GST answer: no wins over a saved GSTIN, yes still needs a valid one", () => {
    const gstin = "23ABCDE1234F1Z5";
    expect(chargesGst({ gstin, gstRegistered: false })).toBe(false);
    expect(chargesGst({ gstin, gstRegistered: true })).toBe(true);
    expect(chargesGst({ gstin, gstRegistered: null })).toBe(true);
    expect(chargesGst({ gstin: null, gstRegistered: true })).toBe(false);
    expect(chargesGst({ gstin: "23ABC", gstRegistered: true })).toBe(false);
  });
});

describe("a plan saved with its final price", () => {
  const org = { gstin: "23ABCDE1234F1Z5", gstRegistered: true };
  const final = { pricePaise: 152381, finalPricePaise: 160000, gstBp: 500 };

  it("costs exactly that, with the GST inside it", () => {
    expect(planPrice(org, final)).toEqual({ base: 152381, gst: 7619, total: 160000 });
    expect(planPrice({ gstin: null }, final)).toEqual({ base: 160000, gst: 0, total: 160000 });
  });
  it("splits a final amount into base and GST without losing a paisa", () => {
    expect(splitGst(105000, 500)).toEqual({ base: 100000, gst: 5000, total: 105000 });
    for (const total of [1, 99, 100001, 123457]) {
      const s = splitGst(total, 1800);
      expect(s.base + s.gst).toBe(total);
    }
    expect(splitGst(100000, 0)).toEqual({ base: 100000, gst: 0, total: 100000 });
  });
});
