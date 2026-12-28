import { describe, expect, it } from "vitest";
import { saleBill } from "./pricing";
import { bonusText, discountNeedsOwner, NO_BONUS, saleDueDay, salePeriod, saleStartDay, saleTotal } from "./sale";
import { DAY_MS, istDateKey, parseIstDateKey } from "./time";

const day = (key: string) => parseIstDateKey(key)!;
const now = day("2026-12-29") + 11 * 3_600_000;

describe("sale total", () => {
  it("takes the discount off the plan and adds the joining fee", () => {
    expect(saleTotal(440000, { discountPaise: 44000, admissionPaise: 50000 })).toBe(446000);
    expect(saleTotal(100000, { discountPaise: 100000, admissionPaise: 0 })).toBe(0);
  });
  it("refuses a discount bigger than the plan, below zero or in fractions of a paisa", () => {
    for (const discountPaise of [100001, -1, 10.5, Number.NaN]) expect(() => saleTotal(100000, { discountPaise, admissionPaise: 50000 })).toThrow(/discount/);
  });
  it("needs the owner only above the desk limit", () => {
    expect(discountNeedsOwner(100000, 10000, 1000)).toBe(false);
    expect(discountNeedsOwner(100000, 10001, 1000)).toBe(true);
    expect(discountNeedsOwner(100000, 0, 0)).toBe(false);
  });
  it("works out GST on what is really charged", () => {
    const plan = { pricePaise: 0, finalPricePaise: 105000, gstBp: 500 };
    const deal = { discountPaise: 10500, admissionPaise: 10500 };
    expect(saleBill({ gstin: "23ABCDE1234F1Z5" }, plan, { ...deal, admissionPaise: 0 })).toEqual({ plan: 105000, total: 94500, base: 90000, gst: 4500, gstBp: 500 });
    expect(saleBill({ gstin: null }, plan, deal)).toMatchObject({ total: 105000, base: 105000, gst: 0, gstBp: 0 });
  });
});

describe("sale dates", () => {
  const year = { durationDays: 365, durationMonths: 12 };
  it("counts 12+2 as 14 months: 1 January 2027 to 29 February 2028", () => {
    const p = salePeriod(year, day("2027-01-01"), { bonusMonths: 2, bonusDays: 0 });
    expect([istDateKey(p.startAt), istDateKey(p.endAt)]).toEqual(["2027-01-01", "2028-02-29"]);
  });
  it("adds free days, and free months after a plan counted in days", () => {
    expect(istDateKey(salePeriod({ durationDays: 30, durationMonths: 1 }, day("2027-01-15"), { bonusMonths: 0, bonusDays: 5 }).endAt)).toBe("2027-02-19");
    expect(istDateKey(salePeriod({ durationDays: 45 }, day("2027-01-01"), { bonusMonths: 1, bonusDays: 0 }).endAt)).toBe("2027-03-14");
    expect(istDateKey(salePeriod({ durationDays: 45 }, day("2027-01-01"), NO_BONUS).endAt)).toBe("2027-02-14");
  });
  it("refuses free time that is negative or too long", () => {
    for (const b of [{ bonusMonths: 13, bonusDays: 0 }, { bonusMonths: 0, bonusDays: 91 }, { bonusMonths: -1, bonusDays: 0 }]) expect(() => salePeriod(year, now, b)).toThrow(/Free/);
  });
  it("names free time in words", () => {
    expect(bonusText({ bonusMonths: 2, bonusDays: 0 })).toBe("2 months free");
    expect(bonusText({ bonusMonths: 1, bonusDays: 1 })).toBe("1 month and 1 day free");
    expect(bonusText(NO_BONUS)).toBeNull();
  });
  it("starts today, or right after the earlier plan", () => {
    expect(istDateKey(saleStartDay(null, now))).toBe("2026-12-29");
    expect(istDateKey(saleStartDay(day("2027-06-10"), now))).toBe("2027-06-11");
    expect(istDateKey(saleStartDay(day("2026-12-01"), now))).toBe("2026-12-29");
  });
  it("can start 7 days back or 30 ahead, and never on a day the member already has", () => {
    expect(istDateKey(saleStartDay(null, now, day("2026-12-22")))).toBe("2026-12-22");
    expect(istDateKey(saleStartDay(null, now, day("2027-01-28")))).toBe("2027-01-28");
    expect(() => saleStartDay(null, now, day("2026-12-21"))).toThrow(/7 days back/);
    expect(() => saleStartDay(null, now, day("2027-01-29"))).toThrow(/30 days/);
    expect(() => saleStartDay(day("2026-12-26"), now, day("2026-12-26"))).toThrow(/runs till 26 Dec 2026/);
    // A renewal bought long before the end may start more than 30 days ahead, as long as it follows on.
    expect(istDateKey(saleStartDay(day("2027-06-10"), now, day("2027-06-11")))).toBe("2027-06-11");
  });
  it("asks for the rest in 7 days, and never after the plan ends", () => {
    expect(istDateKey(saleDueDay(day("2027-03-28"), now))).toBe("2027-01-05");
    expect(istDateKey(saleDueDay(day("2026-12-31"), now))).toBe("2026-12-31");
    expect(istDateKey(saleDueDay(day("2026-12-25"), now))).toBe("2026-12-29");
    expect(saleDueDay(day("2027-03-28"), now, day("2027-02-01"))).toBe(day("2027-02-01"));
    expect(() => saleDueDay(day("2027-03-28"), now, day("2027-03-29"))).toThrow(/after the plan ends/);
    expect(() => saleDueDay(day("2027-03-28"), now, day("2026-12-29") - DAY_MS)).toThrow(/past/);
  });
});
