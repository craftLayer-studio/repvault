import type { Paise } from "./money";
import type { PaymentMode } from "./sale";
import { istDateKey } from "./time";

/** Papers a gym gives. A gym without a valid GSTIN only ever gives receipts. */
export type DocumentKind = "receipt" | "tax_invoice" | "credit_note";

export const DOCUMENT_TITLE: Record<DocumentKind, string> = { receipt: "Receipt", tax_invoice: "Tax invoice", credit_note: "Credit note" };
/** Used until the owner picks their own letters. */
export const DEFAULT_RECEIPT_PREFIX = "RV";
/** Service code (SAC) for gym and fitness services; the owner can change it. */
export const DEFAULT_SERVICE_CODE = "999723";

/** Indian financial year, April to March, in four digits: January 2027 is "2627". */
export function finYear(at: number): string {
  const [y, m] = istDateKey(at).split("-").map(Number);
  const first = m >= 4 ? y : y - 1;
  return `${String(first % 100).padStart(2, "0")}${String((first + 1) % 100).padStart(2, "0")}`;
}

const KIND_LETTER: Record<DocumentKind, string> = { receipt: "", tax_invoice: "T", credit_note: "C" };

/** "IRON2627-000123" for a receipt, "IRON2627T-000123" for a tax invoice. At most 16 characters, the most a tax invoice may have. */
export function documentNumber(prefix: string | null, kind: DocumentKind, year: string, seq: number): string {
  return `${prefix || DEFAULT_RECEIPT_PREFIX}${year}${KIND_LETTER[kind]}-${String(seq).padStart(6, "0")}`;
}

/** Central and state tax are half each. An odd paisa goes to the state half, so the two always add up. */
export function splitTax(gst: Paise): { cgst: Paise; sgst: Paise } {
  const cgst = Math.floor(gst / 2);
  return { cgst, sgst: gst - cgst };
}

export interface DocumentLine {
  label: string;
  detail?: string;
  /** Below zero for a discount. */
  amountPaise: Paise;
}

/**
 * What the paper said on the day it was made. Renaming a plan or moving the gym later does not change it.
 * The member's name is not in here: it is read from the member, so erasing a person also clears their papers.
 */
export interface DocumentSnapshot {
  gym: { name: string; address: string; city: string; whatsapp: string; gstin: string | null };
  lines: DocumentLine[];
  gstBp: number;
  mode?: PaymentMode;
  /** Numbers of the tax invoices this paper belongs to. */
  against?: string[];
  /** What the member still had to pay after this payment. */
  balancePaise?: Paise;
}
