import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type { Db, Tx } from "../db/client";
import { auditLog, customers, memberships, payments, staff } from "../db/schema";
import { newId } from "./ids";

const ACTION_LABEL = {
  discount_over_limit: "Discount over the desk limit",
  joining_fee_waived: "Joining fee waived",
  write_off: "Due written off",
  write_off_undone: "Write-off taken back",
  payment_cancelled: "Payment cancelled",
  refund: "Money given back",
  day_reopened: "Closed day reopened",
} as const;

export type AuditAction = keyof typeof ACTION_LABEL;

export interface AuditEntry {
  staffId?: string;
  action: AuditAction;
  entity: "membership" | "payment" | "day_close";
  entityId: string;
  /** Ids, dates and amounts only: no names or phones, so the log can stay when a person is erased. */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  reason: string;
}

/** Add one line to the log. No function changes or removes a line; erasing a person only clears the typed reasons. */
export async function logAudit(tx: Db | Tx, orgId: string, entry: AuditEntry, now: Date): Promise<void> {
  await tx.insert(auditLog).values({ id: newId("aud"), orgId, createdAt: now, ...entry });
}

/** Staff type reasons freely, so they can name the person. The line itself stays. */
export async function clearReasons(tx: Db | Tx, orgId: string, entityIds: readonly string[]): Promise<void> {
  if (entityIds.length) await tx.update(auditLog).set({ reason: null }).where(and(eq(auditLog.orgId, orgId), inArray(auditLog.entityId, [...entityIds])));
}

type Entry = typeof auditLog.$inferSelect;
type Member = { id: string; name: string };

export interface AuditLine {
  id: string;
  at: number;
  label: string;
  amountPaise: number | null;
  reason: string | null;
  staffName: string | null;
  /** The member it was about. Null for a day close. */
  customer: Member | null;
}

/** The figure each kind of line is about. */
function amountOf(l: Entry): number | null {
  const figure = { discount_over_limit: l.after?.discountPaise, joining_fee_waived: l.after?.waivedPaise, write_off: l.before?.duePaise, write_off_undone: l.after?.duePaise, payment_cancelled: l.before?.amountPaise, refund: l.after?.amountPaise, day_reopened: null }[l.action as AuditAction];
  return typeof figure === "number" ? figure : null;
}

/** Which member each membership or payment belongs to. */
async function membersOf(db: Db, orgId: string, pick: { customerId: string } | { entityIds: string[] }): Promise<Map<string, Member>> {
  const [plans, paid] = await Promise.all([
    db
      .select({ entityId: memberships.id, id: customers.id, name: customers.name })
      .from(memberships)
      .innerJoin(customers, eq(customers.id, memberships.customerId))
      .where(and(eq(memberships.orgId, orgId), "customerId" in pick ? eq(memberships.customerId, pick.customerId) : inArray(memberships.id, pick.entityIds))),
    db
      .select({ entityId: payments.id, id: customers.id, name: customers.name })
      .from(payments)
      .innerJoin(customers, eq(customers.id, payments.customerId))
      .where(and(eq(payments.orgId, orgId), "customerId" in pick ? eq(payments.customerId, pick.customerId) : inArray(payments.id, pick.entityIds))),
  ]);
  return new Map([...plans, ...paid].map((r) => [r.entityId, { id: r.id, name: r.name }]));
}

/** Names are looked up as they are today: the log itself has none. */
async function toLines(db: Db, orgId: string, entries: readonly Entry[], members: Map<string, Member>): Promise<AuditLine[]> {
  const people = await db.select({ id: staff.id, name: staff.name }).from(staff).where(eq(staff.orgId, orgId));
  return entries.map((l) => ({
    id: l.id,
    at: l.createdAt.getTime(),
    label: ACTION_LABEL[l.action as AuditAction] ?? l.action,
    amountPaise: amountOf(l),
    reason: l.reason,
    staffName: people.find((p) => p.id === l.staffId)?.name ?? null,
    customer: members.get(l.entityId) ?? null,
  }));
}

/** The log between two moments, newest first. */
export async function auditBetween(db: Db, orgId: string, from: number, to: number): Promise<AuditLine[]> {
  const entries = await db.select().from(auditLog).where(and(eq(auditLog.orgId, orgId), gte(auditLog.createdAt, new Date(from)), lt(auditLog.createdAt, new Date(to)))).orderBy(desc(auditLog.createdAt));
  if (entries.length === 0) return [];
  return toLines(db, orgId, entries, await membersOf(db, orgId, { entityIds: entries.map((e) => e.entityId) }));
}

/** The log of one member's plans and payments, newest first. */
export async function auditOfMember(db: Db, orgId: string, customerId: string): Promise<AuditLine[]> {
  const members = await membersOf(db, orgId, { customerId });
  if (members.size === 0) return [];
  const entries = await db.select().from(auditLog).where(and(eq(auditLog.orgId, orgId), inArray(auditLog.entityId, [...members.keys()]))).orderBy(desc(auditLog.createdAt));
  return toLines(db, orgId, entries, members);
}
