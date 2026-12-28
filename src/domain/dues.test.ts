import { describe, expect, it } from "vitest";
import { allocatePayment, memberDues } from "./dues";

const old = { id: "old", startAt: 1000, totalPaise: 160000, paidPaise: 110000 };
const current = { id: "current", startAt: 2000, totalPaise: 160000, paidPaise: 60000 };
const settled = { id: "settled", startAt: 500, totalPaise: 160000, paidPaise: 160000 };

describe("member dues", () => {
  it("adds up every membership, whatever its dates", () => {
    expect(memberDues([current, old, settled])).toBe(150000);
    expect(memberDues([settled])).toBe(0);
    expect(memberDues([])).toBe(0);
  });
  it("does not let an overpaid membership hide another one's due", () => {
    expect(memberDues([{ ...settled, paidPaise: 200000 }, old])).toBe(50000);
  });
});

describe("splitting a payment", () => {
  it("clears the oldest due first and leaves the rest on the newer one", () => {
    expect(allocatePayment([current, settled, old], 120000)).toEqual([
      { id: "old", amount: 50000 },
      { id: "current", amount: 70000 },
    ]);
  });
  it("stays on one membership when the oldest due covers it", () => {
    expect(allocatePayment([current, old], 50000)).toEqual([{ id: "old", amount: 50000 }]);
  });
  it("refuses zero, fractions and more than is owed", () => {
    for (const amount of [0, -100, 10.5, 150001]) expect(() => allocatePayment([current, old], amount)).toThrow(/no more than the dues/);
  });
});
