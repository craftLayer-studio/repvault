import { describe, expect, it } from "vitest";
import { cancelBlock, differenceText, expectedCash, moneyReport, refundParts } from "./day-close";
import { DAY_MS, HOUR_MS, parseIstDateKey } from "./time";

const day = parseIstDateKey("2026-12-29")!;

describe("day close", () => {
  it("₹500 opening, ₹4,000 taken, ₹300 given back and ₹2,000 handed over leave ₹2,200", () => {
    expect(expectedCash({ openingPaise: 50000, takenPaise: 400000, refundedPaise: 30000, handedOverPaise: 200000 })).toBe(220000);
  });
  it("names the difference", () => {
    expect([-10000, 5000, 0].map(differenceText)).toEqual(["₹100 short", "₹50 extra", "Cash matches"]);
  });
});

describe("cancelling a payment", () => {
  const p = { isOwner: false, isOwn: true, paidAt: day + 9 * HOUR_MS, now: day + 23 * HOUR_MS };
  it("is open to the person who took it, until midnight in India", () => {
    expect(cancelBlock(p)).toBeNull();
    expect(cancelBlock({ ...p, now: day + DAY_MS })).toContain("owner");
    expect(cancelBlock({ ...p, isOwn: false })).toContain("Another person");
  });
  it("is always open to the owner", () => {
    expect(cancelBlock({ isOwner: true, isOwn: false, paidAt: day - 90 * DAY_MS, now: day })).toBeNull();
  });
});

describe("the part of a payment a refund gives back", () => {
  const parts = [{ id: "old", amount: 50000 }, { id: "new", amount: 70000 }];
  it("is the last part first", () => {
    expect(refundParts(parts, 0, 30000)).toEqual([{ id: "new", amount: 30000 }]);
    expect(refundParts(parts, 0, 100000)).toEqual([{ id: "new", amount: 70000 }, { id: "old", amount: 30000 }]);
  });
  it("goes on where the earlier refund stopped, and adds up", () => {
    expect(refundParts(parts, 30000, 60000)).toEqual([{ id: "new", amount: 40000 }, { id: "old", amount: 20000 }]);
    expect(refundParts(parts, 90000, 30000)).toEqual([{ id: "old", amount: 30000 }]);
  });
  it("is never more than what is left", () => {
    expect(() => refundParts(parts, 100000, 30000)).toThrow("Only ₹200");
    expect(() => refundParts(parts, 120000, 1)).toThrow("already");
    expect(() => refundParts(parts, 0, 0)).toThrow("Enter");
    expect(() => refundParts(parts, 0, 10.5)).toThrow("Enter");
  });
});

describe("the money report", () => {
  const report = moneyReport({
    payments: [
      { staffId: "dina", mode: "cash", amountPaise: 100000, isCancelled: false },
      { staffId: "dina", mode: "upi", amountPaise: 50000, isCancelled: false },
      { staffId: "dina", mode: "cash", amountPaise: 90000, isCancelled: true },
      { staffId: "ravi", mode: "upi", amountPaise: 400000, isCancelled: false },
      { staffId: null, mode: "upi", amountPaise: 20000, isCancelled: false },
    ],
    refunds: [{ staffId: "dina", mode: "cash", amountPaise: 30000 }],
    sales: [{ staffId: "dina", discountPaise: 5000, bonusMonths: 2, bonusDays: 3 }, { staffId: "dina", discountPaise: 1000, bonusMonths: 0, bonusDays: 0 }],
    closes: [{ staffId: "dina", differencePaise: -10000 }],
  });
  it("has one row per person, the biggest first", () => {
    expect(report.byStaff.map((r) => [r.staffId, r.collectedPaise])).toEqual([["ravi", 400000], ["dina", 150000], [null, 20000]]);
    expect(report.byStaff[1]).toMatchObject({ byMode: { cash: 100000, upi: 50000, card: 0, bank: 0 }, cancelledPaise: 90000, refundedPaise: 30000, discountPaise: 6000, bonusMonths: 2, bonusDays: 3, differencePaise: -10000 });
  });
  it("adds up to the same total by person and by way of paying", () => {
    for (const key of ["collectedPaise", "cancelledPaise", "refundedPaise"] as const) {
      const sum = (rows: readonly Record<typeof key, number>[]) => rows.reduce((s, r) => s + r[key], 0);
      expect(sum(report.byStaff)).toBe(report.total[key]);
      expect(sum(report.byMode)).toBe(report.total[key]);
    }
    expect(report.total).toEqual({ collectedPaise: 570000, cancelledPaise: 90000, refundedPaise: 30000 });
  });
});
