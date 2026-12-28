import { IMPORT_FIELDS, IMPORT_MAX_CELL, IMPORT_MAX_ROWS, type ImportCells, type ImportRowInput } from "@/domain";
import { BadRequest } from "./http";

/** A full list of 2,000 rows fits well inside this. */
export const IMPORT_BODY_BYTES = 3_000_000;

/** The last line an Excel sheet can have. */
const MAX_ROW_NO = 1_048_576;

const FIELDS = new Set<string>(IMPORT_FIELDS.map((f) => f.key));

function readCells(rowNo: number, value: unknown): ImportCells {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadRequest("Each row must hold its cells");
  const cells = Object.entries(value).filter(([key]) => FIELDS.has(key));
  for (const [, text] of cells) if (typeof text !== "string" || text.length > IMPORT_MAX_CELL) throw new BadRequest(`Row ${rowNo} has a cell longer than ${IMPORT_MAX_CELL} letters. Shorten it and try again.`);
  return Object.fromEntries(cells);
}

/** The rows the import page posts: only cells of columns we use, as text. */
export function importRowsFrom(body: Record<string, unknown>): ImportRowInput[] {
  const rows = body.rows;
  if (!Array.isArray(rows) || rows.length === 0) throw new BadRequest("The list is empty");
  if (rows.length > IMPORT_MAX_ROWS) throw new BadRequest("This list has more than 2,000 rows. Split it and import it in parts.");
  return rows.map((r: unknown) => {
    const row = r as { rowNo?: unknown; cells?: unknown } | null;
    const rowNo = row?.rowNo;
    if (typeof rowNo !== "number" || !Number.isInteger(rowNo) || rowNo < 1 || rowNo > MAX_ROW_NO) throw new BadRequest("Each row needs its line number");
    return { rowNo, cells: readCells(rowNo, row?.cells) };
  });
}

export function planChoicesFrom(body: Record<string, unknown>): Record<string, string> {
  const value = body.planChoices ?? {};
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.values(value).some((v) => typeof v !== "string")) throw new BadRequest("planChoices must map plan names to plans");
  return value as Record<string, string>;
}
