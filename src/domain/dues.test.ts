import { describe, expect, it } from "vitest";
import { allocatePayment, daysLate, dueGroup, memberDues } from "./dues";
import { DAY_MS, parseIstDateKey } from "./time";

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
  it("leaves out what the owner wrote off", () => {
    expect(memberDues([{ ...old, writtenOffPaise: 50000 }, current])).toBe(100000);
  });
  it("is late from the day after the due date, in three groups", () => {
    const due = parseIstDateKey("2027-01-05")!;
    expect([-3, 0, 1, 7, 8, 30, 31].map((d) => dueGroup(daysLate(due, due + d * DAY_MS + 1000)))).toEqual(["not_late", "not_late", "to_7", "to_7", "to_30", "to_30", "over_30"]);
  });
});

describe("splitting a payment", () => {
  it("clears the oldest due first and leaves the rest on the newer one", () => {
    expect(allocatePayment([current, settled, old], 120000)).toEqual([
      { id: "old", amount: 50000 },
      { id: "current", amount: 70000 },
    ]);
  });
  it("goes by the due date, not by which plan is older", () => {
    expect(allocatePayment([{ ...old, dueOn: 9000 }, { ...current, dueOn: 3000 }], 100000)).toEqual([{ id: "current", amount: 100000 }]);
  });
  it("can go to the due that staff picked, and to no other", () => {
    expect(allocatePayment([old, current], 60000, "current")).toEqual([{ id: "current", amount: 60000 }]);
    expect(() => allocatePayment([old, current], 60000, "old")).toThrow(/no more than the dues/);
    expect(() => allocatePayment([old, current], 100, "someone-else")).toThrow(/no more than the dues/);
  });
  it("stays on one membership when the oldest due covers it", () => {
    expect(allocatePayment([current, old], 50000)).toEqual([{ id: "old", amount: 50000 }]);
  });
  it("refuses zero, fractions and more than is owed", () => {
    for (const amount of [0, -100, 10.5, 150001]) expect(() => allocatePayment([current, old], amount)).toThrow(/no more than the dues/);
  });
});
