import { planPeriod, type PlanLength } from "./membership";
import { formatINR, type Paise } from "./money";
import { normalizeIndianPhone } from "./phone";
import { DAY_MS, parseDayFirst, startOfDayIST } from "./time";

/**
 * Member import: a list pasted from Excel or Google Sheets, or a CSV file. Reading and column matching
 * run in the browser, so columns we do not use never leave it. The server checks every row again.
 */
export const IMPORT_MAX_ROWS = 2000;
/** Longest text kept from one cell. */
export const IMPORT_MAX_CELL = 500;

export type ImportField = "name" | "phone" | "plan" | "startDate" | "endDate" | "fee" | "paid" | "balance" | "code" | "batch" | "notes";

export const IMPORT_FIELDS: readonly { key: ImportField; label: string; isNeeded: boolean }[] = [
  { key: "name", label: "Name", isNeeded: true },
  { key: "phone", label: "Mobile", isNeeded: true },
  { key: "plan", label: "Plan", isNeeded: true },
  { key: "endDate", label: "End date", isNeeded: false },
  { key: "startDate", label: "Start or joining date", isNeeded: false },
  { key: "fee", label: "Fee", isNeeded: false },
  { key: "paid", label: "Paid", isNeeded: false },
  { key: "balance", label: "Balance due", isNeeded: false },
  { key: "code", label: "Member code", isNeeded: false },
  { key: "batch", label: "Batch", isNeeded: false },
  { key: "notes", label: "Notes", isNeeded: false },
];

const HEADERS: Record<ImportField, readonly string[]> = {
  name: ["name", "membername", "fullname", "clientname", "customername", "studentname"],
  phone: ["phonenumber", "mobilenumber", "mobile", "contact", "phone", "phoneno", "mobileno", "contactnumber", "contactno", "whatsapp", "whatsappnumber", "number"],
  plan: ["plan", "planname", "membershipplan", "membership", "package"],
  endDate: ["expirydate", "enddate", "validtill", "expiry", "expireson", "validupto", "planend"],
  startDate: ["startdate", "joindate", "joiningdate", "joineddate", "joined", "dateofjoining", "doj", "planstart", "startorjoiningdate"],
  fee: ["planfee", "fee", "fees", "totalfee", "totalfees", "price", "totalamount"],
  paid: ["paidamount", "amountpaid", "paid", "feepaid", "feespaid"],
  balance: ["pendingdue", "balance", "dues", "due", "pending", "balancedue", "pendingamount", "feesowed", "balanceamount"],
  code: ["memberid", "membercode", "memberno", "code", "regno", "registrationno"],
  batch: ["batch", "slot", "timing", "batchtime"],
  notes: ["notes", "note", "remarks", "remark", "comments"],
};
/** The fee in one gym's file, the balance in another's. */
const AMOUNT_DUE = "amountdue";

/** "Paid Amount (INR)" and "paid_amount" both become "paidamount". */
const headerKey = (header: string) => header.toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");
/** Names and plan names are compared without case, spaces or symbols. */
export const nameKey = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

export type ColumnMap = Partial<Record<ImportField, number>>;
export type ImportCells = Partial<Record<ImportField, string>>;
export interface ImportRowInput {
  /** Line in the person's own sheet, so they can find it again. */
  rowNo: number;
  cells: ImportCells;
}

/** Split text into rows of cells. `quoted` off treats a quote as an ordinary character. */
function splitCells(text: string, delimiter: string, quoted = true): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let inQuotes = false;
  const endCell = () => {
    rows.at(-1)!.push(cell.trim());
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else inQuotes = false;
    } else if (quoted && c === '"' && cell.trim() === "") {
      cell = "";
      inQuotes = true;
    } else if (c === delimiter) endCell();
    else if (c === "\n") {
      endCell();
      rows.push([]);
    } else cell += c;
  }
  // A quote that never closes was not a quote: read the text again without them.
  if (inQuotes) return splitCells(text, delimiter, false);
  endCell();
  return rows;
}

const looksLikePhone = (cell: string) => "phone" in readImportPhone(cell);
const HEADER_SEARCH_ROWS = 5;

/** Read pasted cells or a CSV file into a header row and data rows. Throws an Error in plain words. */
export function parseImportText(input: string): { headers: string[]; rows: { rowNo: number; cells: string[] }[] } {
  if (input.startsWith("PK\u0003\u0004")) throw new Error("This is an Excel file. Open it, select the cells, copy them and paste them here. Or save it as CSV and pick that file.");
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) throw new Error("The box is empty. Copy your list from Excel or Google Sheets and paste it here.");
  const firstLine = text.trimStart().split("\n", 1)[0];
  const delimiter = text.includes("\t") ? "\t" : firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const all = splitCells(text, delimiter)
    .map((cells, i) => ({ rowNo: i + 1, cells }))
    .filter((r) => r.cells.some((c) => c !== ""));

  const titled = all.slice(0, HEADER_SEARCH_ROWS).findIndex((r) => {
    const { map } = guessColumns(r.cells);
    return map.name !== undefined && map.phone !== undefined;
  });
  const hasHeader = titled >= 0 || !all[0].cells.some(looksLikePhone);
  const start = Math.max(titled, 0);
  const rows = hasHeader ? all.slice(start + 1) : all;
  if (rows.length === 0) throw new Error("There are no members under the column names. Copy the rows too.");
  if (rows.length > IMPORT_MAX_ROWS) throw new Error("This list has more than 2,000 rows. Split it and import it in parts.");
  const width = Math.max(...rows.map((r) => r.cells.length), hasHeader ? all[start].cells.length : 0);
  const headers = Array.from({ length: width }, (_, i) => (hasHeader && all[start].cells[i]) || `Column ${i + 1}`);
  return { headers, rows };
}

/** Match column names to our fields. "Amount Due" is only guessed when a balance column shows it must be the fee. */
export function guessColumns(headers: readonly string[]): { map: ColumnMap; amountDueColumn: number | null; ignored: string[] } {
  const keys = headers.map(headerKey);
  const map: ColumnMap = {};
  for (const { key: field } of IMPORT_FIELDS) {
    const at = keys.findIndex((k) => HEADERS[field].includes(k));
    if (at >= 0) map[field] = at;
  }
  const due = keys.indexOf(AMOUNT_DUE);
  if (due >= 0 && map.balance !== undefined && map.fee === undefined) map.fee = due;
  const used = Object.values(map);
  const amountDueColumn = due >= 0 && map.balance === undefined ? due : null;
  return { map, amountDueColumn, ignored: headers.filter((_, i) => !used.includes(i) && i !== amountDueColumn) };
}

/** The mapped cells of one row, and only those. */
export function cellsFor(row: readonly string[], map: ColumnMap): ImportCells {
  return Object.fromEntries(Object.entries(map).flatMap(([field, i]) => (i !== undefined && row[i] ? [[field, row[i]]] : [])));
}

export function readImportPhone(cell: string): { phone: string } | { problem: string } {
  // Excel can leave a leading apostrophe or ".0", and phone books paste invisible direction marks.
  const text = cell.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "").trim().replace(/^'/, "").replace(/^(\d+)\.0+$/, "$1");
  if (!text) return { problem: "No mobile number." };
  if (/^\d(\.\d+)?e\+?\d+$/i.test(text)) return { problem: `Excel shortened this number to ${text}. Set the column to Text in Excel, then copy it again.` };
  const phone = normalizeIndianPhone(text);
  if (phone) return { phone };
  const parts = text.split(/[/,;&]|\bor\b/i).filter((p) => normalizeIndianPhone(p));
  if (parts.length > 1) return { problem: "Two numbers in one cell. Keep one." };
  return { problem: `"${text.slice(0, 20)}" is not a 10-digit Indian mobile number.` };
}

/** Rupees as typed: "₹1,500", "Rs. 1500/-". Undefined when the cell is blank, null when it is not an amount. */
export function parseRupees(cell: string): Paise | null | undefined {
  const text = cell.trim().toLowerCase();
  if (!text || /^(-+|nil|na|n\/a)$/.test(text)) return undefined;
  const digits = text.replace(/^(₹|rs\.?|inr)\s*/, "").replace(/\s*(\/-|₹|rs\.?|inr)$/, "").replace(/[,\s]/g, "");
  return /^\d{1,8}(\.\d{1,2})?$/.test(digits) ? Math.round(Number(digits) * 100) : null;
}

export interface ImportPlan extends PlanLength {
  id: string;
  name: string;
  active: boolean;
  /** Made by an earlier import for a plan the gym no longer sells. Its length and price mean nothing. */
  isOld?: boolean;
}

export interface ImportContext {
  plans: readonly ImportPlan[];
  /** The owner's answer per unknown plan name (`nameKey`): one of our plans, or "old" to keep it without selling it. */
  planChoices: Readonly<Record<string, string>>;
  /** People the gym already has. */
  existing: readonly { phone: string; name: string; kind: "lead" | "member" }[];
  now: number;
}

/** A row that can be saved. Fee and paid are opening balances, never a payment. */
export interface ImportMember {
  name: string;
  phone: string;
  planId: string | null;
  /** Set when the plan is kept as an old plan that cannot be sold. */
  oldPlanName: string | null;
  startAt: number;
  endAt: number;
  memberSince: number | null;
  totalPaise: Paise;
  paidPaise: Paise;
  code: string | null;
  batch: string | null;
  notes: string | null;
}

export type ImportStatus = "ready" | "fix" | "already";
export interface CheckedRow {
  rowNo: number;
  status: ImportStatus;
  cells: ImportCells;
  /** Why the row is not saved. */
  problem?: string;
  /** Something worth knowing about a row that is saved. */
  note?: string;
  member?: ImportMember;
}
export interface ImportCheck {
  rows: CheckedRow[];
  /** Every plan name we do not know, once, also after the owner has answered. */
  unknownPlans: { key: string; name: string; count: number }[];
}

class RowProblem extends Error {}
const MAX_NAME = 80;
const MAX_AMOUNT = 10_00_000_00;

function readDate(cell: string | undefined, label: string): number | null {
  if (!cell?.trim()) return null;
  const day = parseDayFirst(cell);
  if (day === null) throw new RowProblem(`"${cell.trim().slice(0, 20)}" is not a date we can read (${label}). Write it like 05/01/2027, day first.`);
  return day;
}

function readAmount(cell: string | undefined, label: string): Paise | undefined {
  const v = parseRupees(cell ?? "");
  if (v === null || (v ?? 0) > MAX_AMOUNT) throw new RowProblem(`"${cell!.trim().slice(0, 20)}" is not an amount we can read (${label}).`);
  return v;
}

/** Two of fee, paid and balance give the third. A fee alone counts as paid. */
function openingBalance(cells: ImportCells): { totalPaise: Paise; paidPaise: Paise } {
  const fee = readAmount(cells.fee, "fee");
  const paid = readAmount(cells.paid, "paid");
  const balance = readAmount(cells.balance, "balance");
  if (fee === undefined) return { totalPaise: (paid ?? 0) + (balance ?? 0), paidPaise: paid ?? 0 };
  if (paid !== undefined && paid > fee) throw new RowProblem("Paid is more than the fee. Check the two amounts.");
  if (balance !== undefined && balance > fee) throw new RowProblem("The balance is more than the fee. Check the two amounts.");
  const paidPaise = paid ?? fee - (balance ?? 0);
  if (balance !== undefined && fee - paidPaise !== balance) throw new RowProblem(`Fee ${formatINR(fee)}, paid ${formatINR(paidPaise)} and balance ${formatINR(balance)} do not add up.`);
  return { totalPaise: fee, paidPaise };
}

function resolvePlan(cell: string | undefined, ctx: ImportContext): { plan: ImportPlan | null; oldPlanName: string | null } {
  const name = cell?.trim().replace(/\s+/g, " ") ?? "";
  if (!name) throw new RowProblem("No plan name.");
  const plan = findPlan(name, ctx);
  if (plan) return plan.isOld ? { plan: null, oldPlanName: plan.name } : { plan, oldPlanName: null };
  const choice = ctx.planChoices[nameKey(name)];
  if (choice === "old") return { plan: null, oldPlanName: name };
  const chosen = ctx.plans.find((p) => p.id === choice);
  if (!chosen) throw new RowProblem(`Say what the plan "${name.slice(0, 40)}" is, above.`);
  return { plan: chosen, oldPlanName: null };
}

const findPlan = (name: string, ctx: ImportContext) => {
  const same = ctx.plans.filter((p) => nameKey(p.name) === nameKey(name));
  return same.find((p) => p.active) ?? same.find((p) => !p.isOld) ?? same[0];
};

/** First day of the plan that ends on `endAt`, found by walking back from it. */
function firstDayFor(plan: PlanLength, endAt: number): number {
  let day = endAt - (plan.durationDays + 5) * DAY_MS;
  while (day < endAt && planPeriod(plan, day).endAt < endAt) day += DAY_MS;
  return day;
}

function readDates(cells: ImportCells, plan: ImportPlan | null, now: number): Pick<ImportMember, "startAt" | "endAt" | "memberSince"> {
  const start = readDate(cells.startDate, "start date");
  const end = readDate(cells.endDate, "end date");
  if (end === null) {
    if (start === null || !plan) throw new RowProblem("No end date. Add the date the plan ends.");
    return { ...planPeriod(plan, start), memberSince: start };
  }
  if (start !== null && start > end) throw new RowProblem("The start date is after the end date.");
  const today = startOfDayIST(now);
  return { startAt: plan ? planStart(plan, { start, end, today }) : (start ?? Math.min(today, end)), endAt: end, memberSince: start };
}

/** First day of the running plan. A joining date from years ago is not that day, so the plan's own length decides. */
function planStart(plan: ImportPlan, d: { start: number | null; end: number; today: number }): number {
  const byLength = firstDayFor(plan, d.end);
  const day = Math.max(d.start ?? byLength, byLength);
  if (day <= d.today) return day;
  // Paid further ahead than one plan, for example with free months. The member trains now, unless the list says later.
  if (d.start === null) return d.today;
  return d.start >= d.today - plan.durationDays * DAY_MS ? d.start : d.today;
}

const tidy = (cell: string | undefined) => cell?.trim().replace(/\s+/g, " ") || null;

function readMember(cells: ImportCells, ctx: ImportContext): ImportMember {
  const name = tidy(cells.name);
  if (!name) throw new RowProblem("No name.");
  if (name.length > MAX_NAME) throw new RowProblem(`The name is longer than ${MAX_NAME} letters.`);
  const phone = readImportPhone(cells.phone ?? "");
  if ("problem" in phone) throw new RowProblem(phone.problem);
  const { plan, oldPlanName } = resolvePlan(cells.plan, ctx);
  return {
    name,
    phone: phone.phone,
    planId: plan?.id ?? null,
    oldPlanName,
    ...readDates(cells, plan, ctx.now),
    ...openingBalance(cells),
    code: tidy(cells.code),
    batch: tidy(cells.batch),
    notes: tidy(cells.notes),
  };
}

const personKey = (p: { phone: string; name: string }) => `${p.phone}|${nameKey(p.name)}`;

type ReadRow = CheckedRow & { member: ImportMember };

/** People looked up by phone, and by phone and name together. Built once, so 2,000 rows stay quick. */
function index<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) out.set(keyOf(item), [...(out.get(keyOf(item)) ?? []), item]);
  return out;
}

const MAX_NAMES = 3;
/** A list can hold one made-up number for everybody, so not every name is written out. */
const shortList = (names: readonly string[]) => (names.length > MAX_NAMES ? `${names.slice(0, MAX_NAMES).join(", ")} and ${names.length - MAX_NAMES} more` : names.join(", "));

/** Compare every readable row with the people already here and with the rest of the list. */
function settleAll(ready: readonly ReadRow[], existing: ImportContext["existing"]): Map<ReadRow, CheckedRow> {
  const here = new Map(existing.map((p) => [personKey(p), p]));
  const herePhones = index(existing, (p) => p.phone);
  const people = index(ready, (r) => personKey(r.member));
  const phones = index(ready, (r) => r.member.phone);
  const settle = (row: ReadRow): CheckedRow => {
    const m = row.member;
    const key = personKey(m);
    const { member: _drop, ...rest } = row;
    void _drop;
    const known = here.get(key);
    if (known) {
      return { ...rest, status: "already", problem: known.kind === "lead" ? `${known.name} is already here as a walk-in. Sell them a plan at the front desk.` : `${known.name} is already a member here.` };
    }
    const kept = people.get(key)!.reduce((a, b) => (b.member.endAt > a.member.endAt ? b : a));
    if (kept !== row) {
      const due = m.totalPaise - m.paidPaise;
      if (due > 0) return { ...rest, status: "fix", problem: `Same person as row ${kept.rowNo}, and this row still has ${formatINR(due)} to pay. Add it to the balance in row ${kept.rowNo} and delete this row.` };
      return { ...rest, status: "already", problem: `Same person as row ${kept.rowNo}, which ends later.` };
    }
    const others = [...(herePhones.get(m.phone) ?? []), ...phones.get(m.phone)!.map((r) => r.member)].filter((p) => personKey(p) !== key);
    return others.length ? { ...row, note: `Shares this number with ${shortList([...new Set(others.map((p) => p.name))])}. All are kept.` } : row;
  };
  return new Map(ready.map((r) => [r, settle(r)]));
}

/** Decide for every row: ready to save, needs fixing (with the reason), or already here. */
export function checkImport(rows: readonly ImportRowInput[], ctx: ImportContext): ImportCheck {
  const unknown = new Map<string, { key: string; name: string; count: number }>();
  const read = rows.map((r): CheckedRow => {
    const planName = r.cells.plan?.trim().replace(/\s+/g, " ");
    if (planName && !findPlan(planName, ctx)) {
      const key = nameKey(planName);
      unknown.set(key, { key, name: unknown.get(key)?.name ?? planName, count: (unknown.get(key)?.count ?? 0) + 1 });
    }
    try {
      const member = readMember(r.cells, ctx);
      // One spelling per old plan, so "Gold" and "gold" do not become two plans.
      const oldPlanName = member.oldPlanName && (unknown.get(nameKey(member.oldPlanName))?.name ?? member.oldPlanName);
      return { ...r, status: "ready", member: { ...member, oldPlanName } };
    } catch (err) {
      if (!(err instanceof RowProblem)) throw err;
      return { ...r, status: "fix", problem: err.message };
    }
  });
  const settled: ReadonlyMap<CheckedRow, CheckedRow> = settleAll(read.filter((r): r is ReadRow => r.member !== undefined), ctx.existing);
  return { rows: read.map((r) => settled.get(r) ?? r), unknownPlans: [...unknown.values()] };
}

/** CSV text that Excel opens safely: a cell that would run as a formula gets an apostrophe. Phone numbers keep their plus. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  const cell = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) && !/^\+?\d[\d\s-]*$/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((r) => `${r.map(cell).join(",")}\r\n`).join("");
}
