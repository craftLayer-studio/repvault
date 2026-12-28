import { and, eq, gte, lt } from "drizzle-orm";
import { DAY_MS, moneyReport, startOfDayIST, type StaffKey } from "@/domain";
import type { Db } from "../db/client";
import { dayCloses, memberships, refunds, staff } from "../db/schema";
import { auditBetween } from "./audit";
import { closeView, moneyLines, unmatchedLines } from "./day-close";

/** The owner's view of the money between two IST days, both included: who took it, how it was paid, and what was changed. */
export async function collections(db: Db, orgId: string, firstDay: number, lastDay: number) {
  const range = { from: startOfDayIST(firstDay), to: startOfDayIST(lastDay) + DAY_MS };
  const from = new Date(range.from);
  const to = new Date(range.to);
  const [people, lines, given, sales, closes, changes, unmatched] = await Promise.all([
    db.select({ id: staff.id, name: staff.name }).from(staff).where(eq(staff.orgId, orgId)),
    moneyLines(db, orgId, range),
    // Counted under the person whose drawer or account the money left.
    db.select({ staffId: refunds.paidBy, mode: refunds.mode, amountPaise: refunds.amountPaise }).from(refunds).where(and(eq(refunds.orgId, orgId), gte(refunds.createdAt, from), lt(refunds.createdAt, to))),
    db.select().from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.isOpening, false), gte(memberships.createdAt, from), lt(memberships.createdAt, to))),
    db.select().from(dayCloses).where(and(eq(dayCloses.orgId, orgId), gte(dayCloses.day, from), lt(dayCloses.day, to))).orderBy(dayCloses.day, dayCloses.closedAt),
    auditBetween(db, orgId, range.from, range.to),
    unmatchedLines(db, orgId, startOfDayIST(lastDay)),
  ]);
  // Money with no staff name came from the member's own page.
  const nameOf = (id: StaffKey) => people.find((p) => p.id === id)?.name ?? "Paid on the member's page";
  const views = closes.map((c) => ({ ...closeView(c), staffName: nameOf(c.staffId) }));
  const report = moneyReport({
    payments: lines,
    refunds: given,
    sales: sales.filter((m) => m.discountPaise > 0 || m.bonusMonths > 0 || m.bonusDays > 0).map((m) => ({ staffId: m.soldBy, discountPaise: m.discountPaise, bonusMonths: m.bonusMonths, bonusDays: m.bonusDays })),
    closes: views.filter((c) => c.reopenedAt === null),
  });
  return {
    total: report.total,
    byMode: report.byMode,
    byStaff: report.byStaff.map((r) => ({ ...r, name: nameOf(r.staffId) })),
    closes: views,
    changes,
    unmatched: unmatched.map((l) => ({ ...l, staffName: nameOf(l.staffId) })),
  };
}
