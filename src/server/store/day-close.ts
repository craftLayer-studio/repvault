import { and, asc, desc, eq, gte, isNull, lt, ne, sum } from "drizzle-orm";
import { carryFrom, CARRY_DAYS, DAY_MS, expectedCash, formatDateIST, formatINR, formatTimeIST, startOfDayIST, type PaymentMode } from "@/domain";
import type { Db, Tx } from "../db/client";
import { customers, dayCloses, payments, refunds, staff } from "../db/schema";
import { logAudit } from "./audit";
import { notFound, StoreError } from "./errors";
import { newId } from "./ids";

export type DayClose = typeof dayCloses.$inferSelect;

const within = (from: number, to: number) => ({ from: new Date(from), to: new Date(to) });

/**
 * Everything that changes one person's cash waits for this lock, so a payment is either in the count
 * or refused after it. Take it after the customer and membership locks, and before a paper number.
 */
export async function lockStaff(tx: Tx, orgId: string, staffId: string): Promise<{ name: string }> {
  const [s] = await tx.select({ name: staff.name }).from(staff).where(and(eq(staff.orgId, orgId), eq(staff.id, staffId))).for("no key update");
  if (!s) throw notFound("Staff member");
  return s;
}

/** The close that counts for a day. A reopened one does not. */
async function standingClose(db: Db | Tx, orgId: string, staffId: string, day: number): Promise<DayClose | null> {
  const [c] = await db
    .select()
    .from(dayCloses)
    .where(and(eq(dayCloses.orgId, orgId), eq(dayCloses.staffId, staffId), eq(dayCloses.day, new Date(day)), isNull(dayCloses.reopenedAt)));
  return c ?? null;
}

/** Refuse a money entry from someone who has already counted their cash today. */
export async function holdOpenDay(tx: Tx, orgId: string, staffId: string | undefined, nowMs: number): Promise<void> {
  if (!staffId) return;
  const { name } = await lockStaff(tx, orgId, staffId);
  const close = await standingClose(tx, orgId, staffId, startOfDayIST(nowMs));
  if (close) throw new StoreError(409, `${name} closed the day at ${formatTimeIST(close.closedAt.getTime())}, so no more money can be entered for today. The owner can reopen the day under Collections.`);
}

/** Cash one person took and gave back on one day. Cancelled payments never came in. */
async function cashOfDay(db: Db | Tx, orgId: string, staffId: string, day: number): Promise<{ takenPaise: number; refundedPaise: number }> {
  const { from, to } = within(day, day + DAY_MS);
  const [taken] = await db
    .select({ total: sum(payments.amountPaise) })
    .from(payments)
    .where(and(eq(payments.orgId, orgId), eq(payments.recordedBy, staffId), eq(payments.mode, "cash"), eq(payments.status, "ok"), gte(payments.paidAt, from), lt(payments.paidAt, to)));
  const [back] = await db
    .select({ total: sum(refunds.amountPaise) })
    .from(refunds)
    .where(and(eq(refunds.orgId, orgId), eq(refunds.paidBy, staffId), eq(refunds.mode, "cash"), gte(refunds.createdAt, from), lt(refunds.createdAt, to)));
  return { takenPaise: Number(taken?.total ?? 0), refundedPaise: Number(back?.total ?? 0) };
}

export interface MoneyLine {
  id: string;
  customerId: string;
  customerName: string;
  number: string;
  amountPaise: number;
  mode: PaymentMode;
  paidAt: number;
  staffId: string | null;
  isCancelled: boolean;
  isMatched: boolean;
}

/** Payments with the member's name, oldest first. */
export async function moneyLines(db: Db, orgId: string, range: { from: number; to: number }, staffId?: string): Promise<MoneyLine[]> {
  const { from, to } = within(range.from, range.to);
  const rows = await db
    .select({ p: payments, name: customers.name })
    .from(payments)
    .innerJoin(customers, eq(customers.id, payments.customerId))
    .where(and(eq(payments.orgId, orgId), gte(payments.paidAt, from), lt(payments.paidAt, to), staffId ? eq(payments.recordedBy, staffId) : undefined))
    .orderBy(asc(payments.paidAt), asc(payments.invoiceNo));
  return rows.map(({ p, name }) => ({
    id: p.id,
    customerId: p.customerId,
    customerName: name,
    number: p.invoiceNo,
    amountPaise: p.amountPaise,
    mode: p.mode,
    paidAt: p.paidAt.getTime(),
    staffId: p.recordedBy,
    isCancelled: p.status === "cancelled",
    isMatched: p.matchedAt !== null,
  }));
}

/** UPI, card and bank lines still to be found in the bank app, up to the end of a day. They stay listed for 31 days. */
export async function unmatchedLines(db: Db, orgId: string, day: number, staffId?: string): Promise<MoneyLine[]> {
  return (await moneyLines(db, orgId, { from: carryFrom(day), to: day + DAY_MS }, staffId)).filter((l) => l.mode !== "cash" && !l.isCancelled && !l.isMatched);
}

export const closeView = (c: DayClose) => ({
  id: c.id,
  staffId: c.staffId,
  day: c.day.getTime(),
  openingPaise: c.openingPaise,
  expectedPaise: c.expectedPaise,
  countedPaise: c.countedPaise,
  handedOverPaise: c.handedOverPaise,
  differencePaise: c.countedPaise - c.expectedPaise,
  note: c.note,
  closedAt: c.closedAt.getTime(),
  reopenedAt: c.reopenedAt?.getTime() ?? null,
});

/** Earlier days are offered for closing this long after they were forgotten. */
const LATE_CLOSE_DAYS = 7;

/** What one person needs to close one day: their cash, the lines to tick, and the close when there is one. */
export async function daySheet(db: Db, orgId: string, staffId: string, day: number, nowMs = Date.now()) {
  const today = startOfDayIST(nowMs);
  const [cash, lines, toMatch, recent, closes] = await Promise.all([
    cashOfDay(db, orgId, staffId, day),
    moneyLines(db, orgId, { from: day, to: day + DAY_MS }, staffId),
    unmatchedLines(db, orgId, day, staffId),
    moneyLines(db, orgId, { from: today - LATE_CLOSE_DAYS * DAY_MS, to: today }, staffId),
    db
      .select()
      .from(dayCloses)
      .where(and(eq(dayCloses.orgId, orgId), eq(dayCloses.staffId, staffId)))
      .orderBy(desc(dayCloses.day), desc(dayCloses.closedAt))
      .limit(CARRY_DAYS * 2),
  ]);
  const standing = closes.filter((c) => !c.reopenedAt);
  const isClosed = (d: number) => standing.some((c) => c.day.getTime() === d);
  // A day that was reopened keeps the opening cash typed the first time; otherwise last night's count is today's opening.
  const before = closes.find((c) => c.day.getTime() === day) ?? null;
  const last = standing.find((c) => c.day.getTime() < day) ?? null;
  const close = standing.find((c) => c.day.getTime() === day) ?? null;
  return {
    day,
    isToday: day === today,
    close: close && closeView(close),
    openingPaise: before?.openingPaise ?? last?.countedPaise ?? 0,
    /** What this person counted at their last close. Starting with another amount needs a note. */
    lastCountPaise: last?.countedPaise ?? null,
    ...cash,
    lines,
    toMatch,
    /** Earlier days with entries that this person did not close, oldest first. */
    forgottenDays: [...new Set(recent.map((l) => startOfDayIST(l.paidAt)))].filter((d) => d !== day && !isClosed(d)),
  };
}

export interface CloseInput {
  orgId: string;
  staffId: string;
  /** IST midnight. */
  day: number;
  openingPaise: number;
  countedPaise: number;
  handedOverPaise: number;
  note?: string;
  /** What the screen said should be in the drawer. If an entry came in since then, the close stops. */
  shownExpectedPaise: number;
}

/** Opening cash that is not the last count can hide a shortage, so it needs a reason, and the owner sees both amounts. */
async function openingNote(tx: Tx, input: CloseInput): Promise<string | null> {
  const [last] = await tx
    .select({ countedPaise: dayCloses.countedPaise })
    .from(dayCloses)
    .where(and(eq(dayCloses.orgId, input.orgId), eq(dayCloses.staffId, input.staffId), lt(dayCloses.day, new Date(input.day)), isNull(dayCloses.reopenedAt)))
    .orderBy(desc(dayCloses.day))
    .limit(1);
  if (!last || last.countedPaise === input.openingPaise) return input.note || null;
  const gap = `Started with ${formatINR(input.openingPaise)}, but the last count was ${formatINR(last.countedPaise)}.`;
  if (!input.note) throw new StoreError(400, `${gap} Write what happened to the difference.`);
  return `${gap} ${input.note}`;
}

/** Save one person's cash count for a day. A difference is saved as it is; nothing evens it out. */
export async function closeDay(db: Db, input: CloseInput, nowMs = Date.now()) {
  const { orgId, staffId, day } = input;
  const today = startOfDayIST(nowMs);
  if (day > today) throw new StoreError(400, "That day has not come yet");
  if (day !== startOfDayIST(day) || day < today - CARRY_DAYS * DAY_MS) throw new StoreError(400, `You can close a day up to ${CARRY_DAYS} days back`);
  return db.transaction(async (tx) => {
    await lockStaff(tx, orgId, staffId);
    if (await standingClose(tx, orgId, staffId, day)) throw new StoreError(409, `${formatDateIST(day)} is already closed. The owner can reopen it under Collections.`);
    const expectedPaise = expectedCash({ ...input, ...(await cashOfDay(tx, orgId, staffId, day)) });
    if (expectedPaise !== input.shownExpectedPaise) throw new StoreError(409, `Another entry was saved in the meantime. There should now be ${formatINR(expectedPaise)} in the drawer. Reload the page and check it again.`);
    const note = await openingNote(tx, input);
    const [row] = await tx
      .insert(dayCloses)
      .values({ id: newId("day"), orgId, staffId, day: new Date(day), openingPaise: input.openingPaise, expectedPaise, countedPaise: input.countedPaise, handedOverPaise: input.handedOverPaise, note, closedAt: new Date(nowMs) })
      .returning();
    return closeView(row);
  });
}

/** The owner opens a closed day again. The first count stays saved, and the reason goes in the log. */
export async function reopenDay(db: Db, input: { orgId: string; staffId: string; closeId: string; reason: string }, nowMs = Date.now()) {
  const now = new Date(nowMs);
  return db.transaction(async (tx) => {
    const where = and(eq(dayCloses.orgId, input.orgId), eq(dayCloses.id, input.closeId));
    const [found] = await tx.select({ staffId: dayCloses.staffId }).from(dayCloses).where(where);
    if (!found) throw notFound("Day close");
    await lockStaff(tx, input.orgId, found.staffId);
    const [c] = await tx.update(dayCloses).set({ reopenedAt: now }).where(and(where, isNull(dayCloses.reopenedAt))).returning();
    if (!c) throw new StoreError(409, "This day is open already");
    const { expectedPaise, countedPaise, handedOverPaise } = c;
    await logAudit(tx, input.orgId, { staffId: input.staffId, action: "day_reopened", entity: "day_close", entityId: c.id, before: { expectedPaise, countedPaise, handedOverPaise }, reason: input.reason }, now);
    return closeView(c);
  });
}

/** Tick a UPI, card or bank payment as found in the bank app, or take the tick back. Staff tick their own; the owner any. */
export async function matchPayment(db: Db, input: { orgId: string; staffId: string; isOwner: boolean; paymentId: string; isMatched: boolean }, nowMs = Date.now()) {
  const [row] = await db
    .update(payments)
    .set({ matchedAt: input.isMatched ? new Date(nowMs) : null })
    .where(and(eq(payments.orgId, input.orgId), eq(payments.id, input.paymentId), ne(payments.mode, "cash"), eq(payments.status, "ok"), input.isOwner ? undefined : eq(payments.recordedBy, input.staffId)))
    .returning({ id: payments.id });
  if (!row) throw notFound("Payment");
  return { isMatched: input.isMatched };
}

/** People who can have cash in hand: a cash refund comes out of one of their drawers. */
export async function cashHolders(db: Db, orgId: string): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: staff.id, name: staff.name })
    .from(staff)
    .where(and(eq(staff.orgId, orgId), eq(staff.active, true), ne(staff.role, "trainer")))
    .orderBy(asc(staff.name));
}
