import { describe, expect, it } from "vitest";
import { documentNumber, finYear, splitTax } from "./documents";
import { parseIstDateKey } from "./time";

describe("paper numbers", () => {
  it("follow the financial year from April to March, on the Indian calendar", () => {
    expect(finYear(parseIstDateKey("2027-01-05")!)).toBe("2627");
    expect(finYear(parseIstDateKey("2027-04-01")!)).toBe("2728");
    expect(finYear(parseIstDateKey("2027-04-01")! - 1)).toBe("2627");
    expect(finYear(parseIstDateKey("2099-12-31")!)).toBe("9900");
  });
  it("tell the kinds apart and stay within 16 characters", () => {
    expect(documentNumber("IRON", "receipt", "2627", 123)).toBe("IRON2627-000123");
    expect(documentNumber("IRON", "tax_invoice", "2627", 123)).toBe("IRON2627T-000123");
    expect(documentNumber(null, "credit_note", "2627", 1)).toBe("RV2627C-000001");
    expect(documentNumber("IRON", "tax_invoice", "2627", 999999)).toHaveLength(16);
  });
  it("split GST into two halves that add up", () => {
    expect(splitTax(4500)).toEqual({ cgst: 2250, sgst: 2250 });
    expect(splitTax(7619)).toEqual({ cgst: 3809, sgst: 3810 });
  });
});
