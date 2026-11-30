import { describe, expect, it } from "vitest";
import { attendanceDays, daysSinceLastStamp, describeCard } from "./attendance";
import { DAY_MS, HOUR_MS } from "./time";

const NOW = Date.UTC(2026, 10, 25, 6, 0); // 25 Nov 2026, 11:30 IST

describe("attendance punch card", () => {
  it("has one cell per IST day ending today, oldest first", () => {
    const card = attendanceDays([], NOW, 28);
    expect(card).toHaveLength(28);
    expect(card.at(-1)).toMatchObject({ date: "2026-11-25", isToday: true, visited: false });
    expect(card[0].date).toBe("2026-10-29");
    expect(card.filter((d) => d.isToday)).toHaveLength(1);
  });

  it("stamps a day once however many check-ins it had, using IST days", () => {
    // 19:00 UTC on 24 Nov is 00:30 IST on 25 Nov: that visit belongs to today.
    const lateNight = Date.UTC(2026, 10, 24, 19, 0);
    const card = attendanceDays([NOW - HOUR_MS, NOW - 2 * HOUR_MS, lateNight, NOW - 3 * DAY_MS], NOW, 7);
    expect(card.filter((d) => d.visited).map((d) => d.date)).toEqual(["2026-11-22", "2026-11-25"]);
  });

  it("ignores visits older than the card", () => {
    expect(attendanceDays([NOW - 40 * DAY_MS], NOW, 28).some((d) => d.visited)).toBe(false);
  });

  it("counts days since the last stamp and describes the card", () => {
    const card = attendanceDays([NOW - 9 * DAY_MS, NOW - 12 * DAY_MS], NOW, 28);
    expect(daysSinceLastStamp(card)).toBe(9);
    expect(describeCard(card)).toBe("2 visits in 4 weeks · last visit 9 days ago");
    expect(daysSinceLastStamp(attendanceDays([], NOW))).toBeNull();
    expect(describeCard(attendanceDays([NOW], NOW, 14))).toBe("1 visit in 2 weeks · last visit today");
  });
});
