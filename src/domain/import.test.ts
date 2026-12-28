import { describe, expect, it } from "vitest";
import { cellsFor, checkImport, guessColumns, IMPORT_FIELDS, IMPORT_MAX_ROWS, parseImportText, parseRupees, readImportPhone, toCsv, type ImportCells, type ImportContext } from "./import";
import { istDateKey } from "./time";

const now = Date.UTC(2026, 11, 29, 6, 0); // 29 Dec 2026, 11:30 IST
const context = (over: Partial<ImportContext> = {}): ImportContext => ({
  plans: [
    { id: "pln_m", name: "Monthly", durationDays: 30, durationMonths: 1, active: true },
    { id: "pln_q", name: "Quarterly", durationDays: 90, durationMonths: 3, active: true },
  ],
  planChoices: {},
  existing: [],
  now,
  ...over,
});
const row = (cells: Partial<ImportCells> = {}): ImportCells => ({ name: "Rahul Sharma", phone: "9876543210", plan: "Monthly", endDate: "05/01/2027", ...cells });
const check = (rows: ImportCells[], over: Partial<ImportContext> = {}) => checkImport(rows.map((cells, i) => ({ rowNo: i + 2, cells })), context(over));
const one = (cells: Partial<ImportCells>, over: Partial<ImportContext> = {}) => check([row(cells)], over).rows[0];

describe("reading a pasted list", () => {
  it("reads cells pasted from Excel or Google Sheets", () => {
    const t = parseImportText("Name\tMobile\tPlan\nRahul Sharma\t98765 43210\tMonthly\n\n\"Neha\nVerma\"\t9876543211\tQuarterly\n");
    expect(t.headers).toEqual(["Name", "Mobile", "Plan"]);
    expect(t.rows).toEqual([
      { rowNo: 2, cells: ["Rahul Sharma", "98765 43210", "Monthly"] },
      { rowNo: 4, cells: ["Neha\nVerma", "9876543211", "Quarterly"] },
    ]);
  });
  it("reads a CSV file with quotes, commas and a byte order mark", () => {
    const t = parseImportText('\uFEFFName,Mobile,Plan Fee (INR)\r\n"Sharma, Rahul ""RJ""",9876543210,"1,500"\r\n');
    expect(t.headers[0]).toBe("Name");
    expect(t.rows[0].cells).toEqual(['Sharma, Rahul "RJ"', "9876543210", "1,500"]);
  });
  it("skips a title above the header row", () => {
    const t = parseImportText("Iron Gym member list\t\t\nMember Name\tPhone Number\tPlan Name\nRahul\t9876543210\tMonthly");
    expect(t.headers).toEqual(["Member Name", "Phone Number", "Plan Name"]);
    expect(t.rows[0].rowNo).toBe(3);
  });
  it("names the columns itself when there is no header row", () => {
    const t = parseImportText("Rahul Sharma\t9876543210\nNeha Verma\t9876543211");
    expect(t.headers).toEqual(["Column 1", "Column 2"]);
    expect(t.rows).toHaveLength(2);
  });
  it("copes with a stray quote", () => {
    expect(parseImportText('Name\tMobile\n"Rahul\t9876543210\nNeha\t9876543211').rows).toHaveLength(2);
  });
  it("explains an Excel file, an empty box and a list that is too long", () => {
    expect(() => parseImportText("PK\u0003\u0004rest")).toThrow(/Excel file/);
    expect(() => parseImportText(" \n ")).toThrow(/empty/i);
    expect(() => parseImportText("Name,Mobile\n" + "A,9876543210\n".repeat(IMPORT_MAX_ROWS + 1))).toThrow(/2,000/);
  });
});

describe("matching columns", () => {
  it("ignores case, spaces and symbols", () => {
    const g = guessColumns(["MEMBER  NAME*", "Phone_Number", "Membership Plan", "Join Date", "Expiry Date (DD-MM-YYYY)", "Plan Fee (INR)", "Paid Amount (INR)", "Pending Due (INR)", "Member Code", "Slot", "Notes"]);
    expect(g.map).toEqual({ name: 0, phone: 1, plan: 2, startDate: 3, endDate: 4, fee: 5, paid: 6, balance: 7, code: 8, batch: 9, notes: 10 });
    expect(g.amountDueColumn).toBeNull();
  });
  it("reads back its own file of rows to fix", () => {
    const g = guessColumns([...IMPORT_FIELDS.map((f) => f.label), "Row", "Problem"]);
    expect(Object.keys(g.map).sort()).toEqual(IMPORT_FIELDS.map((f) => f.key).sort());
    expect(g.ignored).toEqual(["Row", "Problem"]);
  });
  it("asks what Amount Due means unless there is a balance column", () => {
    expect(guessColumns(["Name", "Mobile", "Amount Due", "Amount Paid"])).toMatchObject({ map: { name: 0, phone: 1, paid: 3 }, amountDueColumn: 2 });
    expect(guessColumns(["Name", "Mobile", "Amount Due", "Balance"])).toMatchObject({ map: { fee: 2, balance: 3 }, amountDueColumn: null });
  });
  it("lists the columns it leaves out, and never sends their cells on", () => {
    const g = guessColumns(["Name", "Mobile", "Gender", "Address", "Date of Birth", "Aadhaar No"]);
    expect(g.ignored).toEqual(["Gender", "Address", "Date of Birth", "Aadhaar No"]);
    expect(cellsFor(["Rahul", "9876543210", "M", "12 MG Road", "1/1/1990", "1234"], g.map)).toEqual({ name: "Rahul", phone: "9876543210" });
  });
});

describe("cells", () => {
  it("reads phone numbers as people type them", () => {
    for (const p of ["9876543210", "+91 98765 43210", "919876543210", "09876543210", "98765-43210", "'9876543210", "9876543210.0"]) expect([p, readImportPhone(p)]).toEqual([p, { phone: "+919876543210" }]);
    expect(readImportPhone("9.88E+09")).toEqual({ problem: expect.stringMatching(/Excel shortened/) });
    expect(readImportPhone("9876543210 / 9123456789")).toEqual({ problem: expect.stringMatching(/Two numbers/) });
    expect(readImportPhone("12345")).toEqual({ problem: expect.stringMatching(/10-digit/) });
    expect(readImportPhone("")).toEqual({ problem: expect.stringMatching(/No mobile/) });
  });
  it("reads amounts with commas, ₹ and Rs", () => {
    expect(["₹1,500", "Rs. 1500/-", "1,00,000.50", "0", "INR 200"].map(parseRupees)).toEqual([150000, 150000, 10000050, 0, 20000]);
    expect(["", " - ", "nil"].map(parseRupees)).toEqual([undefined, undefined, undefined]);
    expect(["abc", "-500", "1.234"].map(parseRupees)).toEqual([null, null, null]);
  });
});

describe("checking rows", () => {
  it("reads a full row", () => {
    const r = one({ startDate: "06-12-2026", fee: "₹1,600", paid: "1000", code: "M-12", batch: "7 AM", notes: "Knee pain" });
    expect(r).toMatchObject({ status: "ready", member: { name: "Rahul Sharma", phone: "+919876543210", planId: "pln_m", totalPaise: 160000, paidPaise: 100000, code: "M-12", batch: "7 AM", notes: "Knee pain" } });
    expect(istDateKey(r.member!.endAt)).toBe("2027-01-05");
    expect(istDateKey(r.member!.startAt)).toBe("2026-12-06");
  });
  it("works out the end date from the start date and the plan length", () => {
    const r = one({ endDate: "", startDate: "15/12/2026" });
    expect(istDateKey(r.member!.endAt)).toBe("2027-01-14");
    expect(one({ endDate: "", startDate: "" })).toMatchObject({ status: "fix", problem: expect.stringMatching(/end date/i) });
  });
  it("keeps an old joining date as member since, not as the start of this plan", () => {
    const r = one({ startDate: "01/06/2022", endDate: "05/01/2027" });
    expect(istDateKey(r.member!.startAt)).toBe("2026-12-06");
    expect(istDateKey(r.member!.memberSince!)).toBe("2022-06-01");
  });
  it("lets a member who paid further ahead than one plan train now", () => {
    const start = (cells: Partial<ImportCells>) => istDateKey(one(cells).member!.startAt);
    // 1 month and 2 free ones, from the day in the list.
    expect(start({ startDate: "15/12/2026", endDate: "14/03/2027" })).toBe("2026-12-15");
    expect(start({ startDate: "", endDate: "14/03/2027" })).toBe("2026-12-29");
    expect(start({ startDate: "01/06/2022", endDate: "14/03/2027" })).toBe("2026-12-29");
    expect(start({ startDate: "10/01/2027", endDate: "14/03/2027" })).toBe("2027-01-10");
  });
  it("works nothing out from an old plan of an earlier import", () => {
    const old = { plans: [{ id: "pln_g", name: "Gold", durationDays: 30, durationMonths: null, active: false, isOld: true }] };
    expect(one({ plan: "gold", startDate: "01/06/2026", endDate: "" }, old)).toMatchObject({ status: "fix", problem: expect.stringMatching(/end date/i) });
    const r = one({ plan: "gold", startDate: "01/07/2026", endDate: "30/06/2027" }, old);
    expect(r.member).toMatchObject({ planId: null, oldPlanName: "Gold" });
    expect(istDateKey(r.member!.startAt)).toBe("2026-07-01");
    expect(check([row({ plan: "gold" })], old).unknownPlans).toEqual([]);
  });
  it("names three people on a shared number, not hundreds", () => {
    const c = check(Array.from({ length: 6 }, (_, i) => row({ name: `Member ${"ABCDEF"[i]}` })));
    expect(c.rows[0].note).toBe("Shares this number with Member B, Member C, Member D and 2 more. All are kept.");
  });
  it("works out the third amount, and stops when the three disagree", () => {
    const money = (cells: Partial<ImportCells>) => {
      const r = one(cells);
      return r.member ? [r.member.totalPaise, r.member.paidPaise] : r.problem;
    };
    expect(money({ fee: "1000", balance: "400" })).toEqual([100000, 60000]);
    expect(money({ paid: "600", balance: "400" })).toEqual([100000, 60000]);
    expect(money({ balance: "400" })).toEqual([40000, 0]);
    expect(money({ fee: "1000" })).toEqual([100000, 100000]);
    expect(money({})).toEqual([0, 0]);
    expect(money({ fee: "1000", paid: "600", balance: "300" })).toMatch(/do not add up/);
    expect(money({ fee: "1000", paid: "1200" })).toMatch(/more than the fee/);
    expect(money({ fee: "lots" })).toMatch(/fee/i);
  });
  it("gives each bad row its own reason", () => {
    const problems = check([row({ name: "" }), row({ phone: "98765" }), row({ endDate: "31/02/2027" }), row({ plan: "" }), row({ name: "x".repeat(81) }), row({ startDate: "10/02/2027" })]).rows.map((r) => r.problem);
    expect(problems.map((p) => !!p)).toEqual([true, true, true, true, true, true]);
    expect(new Set(problems).size).toBe(6);
  });
  it("lists an unknown plan once and waits for the owner's answer", () => {
    const rows = [row({ plan: "Gold" }), row({ plan: "gold ", phone: "9876543211", name: "Neha" })];
    const c = check(rows);
    expect(c.unknownPlans).toEqual([{ key: "gold", name: "Gold", count: 2 }]);
    expect(c.rows.map((r) => r.status)).toEqual(["fix", "fix"]);
    expect(check(rows, { planChoices: { gold: "pln_q" } }).rows.map((r) => r.member?.planId)).toEqual(["pln_q", "pln_q"]);
    const old = check(rows, { planChoices: { gold: "old" } });
    expect(old.rows.map((r) => [r.status, r.member?.planId, r.member?.oldPlanName])).toEqual([["ready", null, "Gold"], ["ready", null, "Gold"]]);
    expect(old.unknownPlans).toHaveLength(1);
  });
  it("keeps the row that ends later when one person is in the list twice", () => {
    const c = check([row({ endDate: "05/11/2026" }), row({ endDate: "05/01/2027", name: "rahul  sharma" })]);
    expect(c.rows.map((r) => r.status)).toEqual(["already", "ready"]);
    expect(c.rows[0].problem).toMatch(/row 3/);
  });
  it("does not drop a balance with the older of two rows", () => {
    const c = check([row({ endDate: "05/11/2026", balance: "500" }), row({ endDate: "05/01/2027" })]);
    expect(c.rows[0]).toMatchObject({ status: "fix", problem: expect.stringMatching(/₹500/) });
  });
  it("keeps two names on one phone as a family", () => {
    const c = check([row(), row({ name: "Neha Sharma" })], { existing: [{ phone: "+919876543210", name: "Vikas Sharma", kind: "member" }] });
    expect(c.rows.map((r) => r.status)).toEqual(["ready", "ready"]);
    expect(c.rows[0].note).toMatch(/Vikas Sharma/);
  });
  it("knows who is already here", () => {
    const existing = [{ phone: "+919876543210", name: "RAHUL SHARMA", kind: "member" as const }, { phone: "+919876543211", name: "Neha", kind: "lead" as const }];
    const c = check([row(), row({ phone: "9876543211", name: "Neha" })], { existing });
    expect(c.rows.map((r) => r.status)).toEqual(["already", "already"]);
    expect(c.rows[1].problem).toMatch(/walk-in/);
  });
});

describe("a full-size list", () => {
  it("is checked in one go", () => {
    const started = performance.now();
    const c = check(Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => row({ name: `Member ${i}`, phone: String(7000000000 + i) })));
    expect(c.rows.filter((r) => r.status === "ready")).toHaveLength(IMPORT_MAX_ROWS);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});

describe("the file of rows to fix", () => {
  it("quotes cells and disarms formulas, but leaves phone numbers alone", () => {
    expect(toCsv([["Name", "Mobile"], ['=HYPERLINK("x")', "+919876543210"], ["Sharma, R", "-"]])).toBe('Name,Mobile\r\n"\'=HYPERLINK(""x"")",+919876543210\r\n"Sharma, R",\'-\r\n');
  });
});
