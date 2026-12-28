import { describe, expect, it } from "vitest";
import { HOUR_MS, istDateKey, parseIstDateKey } from "@/domain";
import { closeDayFrom, reportRange } from "./report-days";

const now = parseIstDateKey("2026-12-29")! + 11 * HOUR_MS;

describe("days in the page address", () => {
  it("open today when the day to close is missing, wrong, ahead or too old", () => {
    for (const asked of [undefined, "", "29/12/2026", ["2026-12-28"], "2026-12-30", "2026-10-01"]) expect(istDateKey(closeDayFrom(asked, now))).toBe("2026-12-29");
    expect(istDateKey(closeDayFrom("2026-12-27", now))).toBe("2026-12-27");
  });
  it("make a report range in the right order, up to today and not too long", () => {
    const keys = (asked: { from?: unknown; to?: unknown }) => {
      const r = reportRange(asked, now);
      return [istDateKey(r.from), istDateKey(r.to)];
    };
    expect(keys({})).toEqual(["2026-12-29", "2026-12-29"]);
    expect(keys({ from: "2026-12-20", to: "2026-12-10" })).toEqual(["2026-12-10", "2026-12-20"]);
    expect(keys({ from: "2026-12-20", to: "2027-05-01" })).toEqual(["2026-12-20", "2026-12-29"]);
    expect(keys({ from: "2020-01-01", to: "2026-12-29" })).toEqual(["2026-09-29", "2026-12-29"]);
    expect(istDateKey(reportRange({}, now).presets[3].from)).toBe("2026-12-01");
  });
});
