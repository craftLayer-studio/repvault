import { describe, expect, it } from "vitest";
import { cellsFor, checkImport, DAY_MS, guessColumns, parseImportText } from "@/domain";
import { sampleMemberList } from "./sample-list";

const now = Date.UTC(2027, 0, 5, 6);

describe("sample member list", () => {
  it("shows every outcome: good rows, a shared phone, an old plan and two numbers to fix", () => {
    const { headers, rows } = parseImportText(sampleMemberList(now));
    const { map, ignored } = guessColumns(headers);
    const plans = ["Monthly", "Quarterly", "Half-yearly", "Annual"].map((name, i) => ({ id: name, name, active: true, durationDays: [30, 90, 180, 365][i], durationMonths: null }));
    const check = checkImport(rows.map((r) => ({ rowNo: r.rowNo, cells: cellsFor(r.cells, map) })), { plans, planChoices: {}, existing: [], now });
    expect(ignored).toEqual(["Gender"]);
    expect(check.rows.map((r) => r.status)).toEqual(["ready", "ready", "ready", "ready", "fix", "fix", "fix"]);
    expect(check.unknownPlans).toEqual([{ key: "studentoffer", name: "Student Offer", count: 1 }]);
    expect(check.rows[1].member).toMatchObject({ totalPaise: 440000, paidPaise: 300000 });
    expect(check.rows[2].note).toContain("Nikhil Pillai");
    expect(check.rows[0].member!.endAt).toBeGreaterThan(now + 20 * DAY_MS);
  });
});
