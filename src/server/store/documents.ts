import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { chargesGst, DOCUMENT_TITLE, documentNumber, finYear, splitTax, type DocumentKind, type DocumentSnapshot, type PaperLink } from "@/domain";
import type { Db, Tx } from "../db/client";
import { appUrl } from "../config";
import { customers, documentCounters, documents, orgs } from "../db/schema";
import { newId, newToken } from "./ids";
import type { Org } from "./org";

const documentLink = (publicToken: string) => `${appUrl()}/r/${publicToken}`;

const toPaper = (d: Pick<typeof documents.$inferSelect, "kind" | "number" | "publicToken">): PaperLink => ({ title: DOCUMENT_TITLE[d.kind], number: d.number, link: documentLink(d.publicToken) });

/** Next number of its kind this financial year. The counter row stays locked until the transaction ends, so numbers follow each other without gaps. */
async function nextNumber(tx: Tx, org: Org, kind: DocumentKind, now: Date): Promise<{ number: string; finYear: string }> {
  const year = finYear(now.getTime());
  const [row] = await tx
    .insert(documentCounters)
    .values({ orgId: org.id, kind, finYear: year, lastNo: 1 })
    .onConflictDoUpdate({ target: [documentCounters.orgId, documentCounters.kind, documentCounters.finYear], set: { lastNo: sql`${documentCounters.lastNo} + 1` } })
    .returning({ lastNo: documentCounters.lastNo });
  return { number: documentNumber(org.receiptPrefix, kind, year, row.lastNo), finYear: year };
}

export interface NewDocument {
  kind: DocumentKind;
  customerId: string;
  membershipId?: string;
  paymentId?: string;
  refundId?: string;
  totalPaise: number;
  /** GST inside the total. Only for tax invoices and credit notes. */
  tax?: { base: number; gst: number };
  snapshot: Omit<DocumentSnapshot, "gym">;
}

/** Make one paper and give it the next number. Call inside the transaction that saves the money. */
export async function issueDocument(tx: Tx, org: Org, d: NewDocument, now: Date): Promise<PaperLink & { id: string }> {
  const { number, finYear: year } = await nextNumber(tx, org, d.kind, now);
  const tax = d.tax && splitTax(d.tax.gst);
  const [row] = await tx
    .insert(documents)
    .values({
      id: newId("doc"),
      orgId: org.id,
      kind: d.kind,
      number,
      finYear: year,
      customerId: d.customerId,
      membershipId: d.membershipId ?? null,
      paymentId: d.paymentId ?? null,
      refundId: d.refundId ?? null,
      taxablePaise: d.tax?.base ?? null,
      cgstPaise: tax?.cgst ?? null,
      sgstPaise: tax?.sgst ?? null,
      totalPaise: d.totalPaise,
      serviceCode: d.tax ? org.serviceCode : null,
      snapshot: { gym: { name: org.name, address: org.address, city: org.city, whatsapp: org.whatsapp, gstin: chargesGst(org) ? org.gstin : null }, ...d.snapshot },
      publicToken: newToken(),
      issuedAt: now,
    })
    .returning();
  return { id: row.id, ...toPaper(row) };
}

/** Numbers of the tax invoices behind some memberships, for the "against" line of a receipt. */
export async function invoiceNumbers(tx: Tx, orgId: string, membershipIds: readonly string[]): Promise<string[]> {
  if (membershipIds.length === 0) return [];
  const rows = await tx
    .select({ number: documents.number })
    .from(documents)
    .where(and(eq(documents.orgId, orgId), eq(documents.kind, "tax_invoice"), inArray(documents.membershipId, [...membershipIds])))
    .orderBy(documents.issuedAt);
  return rows.map((r) => r.number);
}

/** What the public page of one paper shows. The token is the key; there is no login. */
export async function documentPage(db: Db, publicToken: string) {
  const [row] = await db
    .select({ d: documents, customerName: customers.name, isDemo: orgs.isDemo })
    .from(documents)
    .innerJoin(customers, eq(customers.id, documents.customerId))
    .innerJoin(orgs, eq(orgs.id, documents.orgId))
    .where(eq(documents.publicToken, publicToken));
  if (!row) return null;
  const { d } = row;
  return {
    title: DOCUMENT_TITLE[d.kind],
    kind: d.kind,
    number: d.number,
    issuedAt: d.issuedAt.getTime(),
    isCancelled: d.cancelledAt !== null,
    customerName: row.customerName,
    isDemo: row.isDemo,
    totalPaise: d.totalPaise,
    tax: d.taxablePaise === null ? null : { taxablePaise: d.taxablePaise, cgstPaise: d.cgstPaise ?? 0, sgstPaise: d.sgstPaise ?? 0, serviceCode: d.serviceCode },
    ...d.snapshot,
  };
}

/** A person's papers, newest first. */
export async function listPapers(db: Db, orgId: string, customerId: string) {
  const rows = await db.select().from(documents).where(and(eq(documents.orgId, orgId), eq(documents.customerId, customerId))).orderBy(desc(documents.issuedAt), desc(documents.number));
  return rows.map((d) => ({ ...toPaper(d), id: d.id, kind: d.kind, paymentId: d.paymentId, refundId: d.refundId, membershipId: d.membershipId, totalPaise: d.totalPaise, issuedAt: d.issuedAt.getTime(), isCancelled: d.cancelledAt !== null }));
}
