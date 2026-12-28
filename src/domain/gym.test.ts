import { describe, expect, it } from "vitest";
import { cleanReceiptPrefix, isValidGstin, starterPlans } from "./gym";

describe("GSTIN", () => {
  it("accepts a 15-character GSTIN and nothing else", () => {
    expect(isValidGstin("23ABCDE1234F1Z5")).toBe(true);
    for (const bad of ["", "  ", "23ABCDE1234F1Z", "23ABCDE1234F1Z55", "AAABCDE1234F1Z5", "23abcde1234f1z5", "23ABCDE1234F1X5"]) expect(isValidGstin(bad)).toBe(false);
  });
});

describe("receipt prefix", () => {
  it("is up to four letters, in capitals", () => {
    expect(cleanReceiptPrefix("iron")).toBe("IRON");
    expect(cleanReceiptPrefix(" kff ")).toBe("KFF");
    expect(cleanReceiptPrefix("")).toBe("");
    for (const bad of ["IRONS", "K1", "K-F", "लोह"]) expect(cleanReceiptPrefix(bad)).toBeNull();
  });
});

describe("starter plans from the monthly price", () => {
  it("fills in 3, 6 and 12 months, rounded to ₹100", () => {
    expect(starterPlans(100000).map((p) => [p.name, p.durationMonths, p.finalPricePaise])).toEqual([
      ["1 month", 1, 100000],
      ["3 months", 3, 280000],
      ["6 months", 6, 540000],
      ["12 months", 12, 900000],
    ]);
    expect(starterPlans(145000)[1].finalPricePaise).toBe(410000);
  });
});
