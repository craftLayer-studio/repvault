import { describe, expect, it } from "vitest";
import { checkInBlock, daysToExpiry, dues, freeze, isCurrent, membershipStatus, periodFor, planLengthText, planPeriod, renewalFirstDay } from "./membership";
import { DAY_MS, istDateKey, parseIstDateKey } from "./time";

const now = Date.UTC(2026, 10, 25, 6, 0); // 25 Nov 2026, 11:30 IST

describe("membership period", () => {
  it("covers whole IST days, end inclusive", () => {
    const p = periodFor(30, now);
    expect(istDateKey(p.startAt)).toBe("2026-11-25");
    expect(istDateKey(p.endAt)).toBe("2026-12-24");
    expect(daysToExpiry(p, now)).toBe(29);
  });

  it("derives status from days to expiry", () => {
    const p = periodFor(30, now);
    expect(membershipStatus(p, now)).toBe("active");
    expect(membershipStatus(p, now + 22 * DAY_MS)).toBe("expiring");
    expect(membershipStatus(p, now + 29 * DAY_MS)).toBe("expiring");
    expect(membershipStatus(p, now + 30 * DAY_MS)).toBe("expired");
    expect(membershipStatus(p, now - DAY_MS)).toBe("upcoming");
    expect(isCurrent(p, now + 29 * DAY_MS)).toBe(true);
    expect(isCurrent(p, now + 30 * DAY_MS)).toBe(false);
  });

  it("renews early from the day after the current end, late from today", () => {
    const p = periodFor(30, now);
    expect(istDateKey(renewalFirstDay(p, now + 25 * DAY_MS))).toBe("2026-12-25");
    expect(istDateKey(renewalFirstDay(p, now + 40 * DAY_MS))).toBe(istDateKey(now + 40 * DAY_MS));
    expect(istDateKey(renewalFirstDay(null, now))).toBe("2026-11-25");
  });

  it("freezes and pushes the end date out", () => {
    const p = periodFor(30, now);
    const f = freeze(p, 10, now + DAY_MS);
    expect(f.endAt - p.endAt).toBe(10 * DAY_MS);
    expect(membershipStatus(f, now + 2 * DAY_MS)).toBe("frozen");
    expect(membershipStatus(f, now + 12 * DAY_MS)).toBe("active");
    expect(() => freeze(f, 5, now + 2 * DAY_MS)).toThrow(/already frozen/);
    expect(() => freeze(p, 0, now)).toThrow();
    expect(() => freeze(p, 5, now + 60 * DAY_MS)).toThrow(/expired/);
  });

  it("lets active and expiring members train, and nobody else", () => {
    expect(checkInBlock("active")).toBeNull();
    expect(checkInBlock("expiring")).toBeNull();
    expect(checkInBlock("frozen")).toBe("frozen");
    expect(checkInBlock("expired")).toBe("expired");
    expect(checkInBlock("upcoming")).toBe("expired");
  });

  it("computes dues and never goes negative", () => {
    expect(dues(250000, 100000)).toBe(150000);
    expect(dues(250000, 300000)).toBe(0);
  });
});

describe("plan length in months", () => {
  const end = (first: string, months: number) => istDateKey(planPeriod({ durationDays: 30, durationMonths: months }, parseIstDateKey(first)!).endAt);

  it("ends the day before the same date", () => {
    expect(end("2027-01-15", 1)).toBe("2027-02-14");
    expect(end("2027-01-01", 12)).toBe("2027-12-31");
    expect(end("2026-12-10", 3)).toBe("2027-03-09");
  });
  it("ends on the last day of a month that has no such date", () => {
    expect(end("2027-01-31", 1)).toBe("2027-02-28");
    expect(end("2028-01-31", 1)).toBe("2028-02-29");
    expect(end("2027-01-31", 3)).toBe("2027-04-30");
  });
  it("still counts days for a plan set in days", () => {
    expect(istDateKey(planPeriod({ durationDays: 30, durationMonths: null }, parseIstDateKey("2027-01-15")!).endAt)).toBe("2027-02-13");
  });
  it("is said in the words of the desk", () => {
    expect(planLengthText({ durationDays: 30, durationMonths: 1 })).toBe("1 month");
    expect(planLengthText({ durationDays: 365, durationMonths: 12 })).toBe("12 months");
    expect(planLengthText({ durationDays: 45, durationMonths: null })).toBe("45 days");
    expect(planLengthText({ durationDays: 1 })).toBe("1 day");
  });
});
