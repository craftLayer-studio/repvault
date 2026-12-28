import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import { attendanceDays, checkInBlock, DAY_MS, daysToExpiry, HOUR_MS, isTrialValid, membershipStatus, startOfDayIST, type AttendanceDay, type MembershipStatus } from "@/domain";
import type { Db } from "../db/client";
import { checkIns, customers, trialPasses } from "../db/schema";
import { customerByAccessToken, customerById, type Customer } from "./customers";
import { newId } from "./ids";
import { currentMembership, customerDues, latestMembership, memberLink, summarize, toPeriod } from "./memberships";
import { orgByCheckinToken, orgById, type Org } from "./org";

/** A second scan within this window does not create another check-in. */
export const CHECKIN_DEDUPE_MS = 3 * HOUR_MS;

export type CheckInResult =
  | { result: "checked_in" | "already"; kind: "member"; firstName: string; status: MembershipStatus; daysToExpiry: number; planName: string; duesPaise: number; memberUrl: string; accessToken: string }
  | { result: "checked_in" | "already"; kind: "trial"; firstName: string; trialCode: string; accessToken: string }
  | { result: "expired"; firstName: string; planName: string | null; endAt: number | null; memberUrl: string; accessToken: string }
  | { result: "frozen"; firstName: string; planName: string; backOn: number; memberUrl: string; accessToken: string }
  | { result: "not_found" };

/**
 * The one answer to a phone number typed on a public page. Anyone can type anyone's number, so it is
 * the same whether or not the gym knows it, and it does nothing but point to the desk.
 */
export const SHOW_AT_DESK = { result: "show_at_desk", message: "Please show this at the desk." } as const;

async function checkIn(db: Db, org: Org, customer: Customer, method: "self_qr" | "desk", nowMs: number): Promise<CheckInResult> {
  const now = new Date(nowMs);
  const firstName = customer.name.split(/\s+/)[0];
  const [recent] = await db
    .select({ at: checkIns.at })
    .from(checkIns)
    .where(and(eq(checkIns.orgId, org.id), eq(checkIns.customerId, customer.id), gte(checkIns.at, new Date(nowMs - CHECKIN_DEDUPE_MS))))
    .limit(1);

  if (customer.kind === "lead") {
    const [pass] = await db
      .select()
      .from(trialPasses)
      .where(and(eq(trialPasses.orgId, org.id), eq(trialPasses.customerId, customer.id)))
      .orderBy(desc(trialPasses.validUntil))
      .limit(1);
    if (!pass || !isTrialValid({ validFrom: pass.validFrom.getTime(), validUntil: pass.validUntil.getTime() }, nowMs)) {
      return { result: "expired", firstName, planName: null, endAt: pass ? pass.validUntil.getTime() : null, memberUrl: memberLink(customer), accessToken: customer.accessToken };
    }
    if (recent) return { result: "already", kind: "trial", firstName, trialCode: pass.code, accessToken: customer.accessToken };
    await db.transaction(async (tx) => {
      await tx.insert(checkIns).values({ id: newId("chk"), orgId: org.id, customerId: customer.id, at: now, method: "trial" });
      await tx.update(trialPasses).set({ usedAt: now }).where(and(eq(trialPasses.id, pass.id), isNull(trialPasses.usedAt)));
      if (customer.leadStage === "new" || customer.leadStage === "contacted") {
        await tx.update(customers).set({ leadStage: "visited" }).where(eq(customers.id, customer.id));
      }
    });
    return { result: "checked_in", kind: "trial", firstName, trialCode: pass.code, accessToken: customer.accessToken };
  }

  const m = await currentMembership(db, org.id, customer.id, nowMs);
  const s = m ? summarize(m, nowMs) : null;
  const block = s ? checkInBlock(s.status) : "expired";
  if (!m || !s || block === "expired") {
    return { result: "expired", firstName, planName: m?.planName ?? null, endAt: s?.endAt ?? null, memberUrl: memberLink(customer), accessToken: customer.accessToken };
  }
  if (block === "frozen") {
    return { result: "frozen", firstName, planName: m.planName, backOn: s.frozenUntil!, memberUrl: memberLink(customer), accessToken: customer.accessToken };
  }
  // Renewed early: the member is covered until the renewal ends, as on their member page.
  const latest = await latestMembership(db, org.id, customer.id);
  const covered = latest && latest.id !== m.id ? { ...toPeriod(m), endAt: latest.endAt.getTime() } : null;
  const base = {
    kind: "member" as const,
    firstName,
    status: covered ? membershipStatus(covered, nowMs) : s.status,
    daysToExpiry: covered ? daysToExpiry(covered, nowMs) : s.daysToExpiry,
    planName: m.planName,
    duesPaise: await customerDues(db, org.id, customer.id),
    memberUrl: memberLink(customer),
    accessToken: customer.accessToken,
  };
  if (recent) return { result: "already", ...base };
  await db.insert(checkIns).values({ id: newId("chk"), orgId: org.id, customerId: customer.id, at: now, method });
  return { result: "checked_in", ...base };
}

/**
 * Entrance QR check-in from a linked phone: one the member opened their own page on, which holds
 * their access token. There is no check-in by phone number here; that is for the desk.
 */
export async function selfCheckIn(db: Db, input: { checkinToken: string; accessToken: string }, nowMs = Date.now()): Promise<CheckInResult> {
  const org = await orgByCheckinToken(db, input.checkinToken);
  const customer = await customerByAccessToken(db, input.accessToken).catch(() => null);
  if (!customer || customer.orgId !== org.id) return { result: "not_found" };
  return checkIn(db, org, customer, "self_qr", nowMs);
}

/** Front-desk tablet mode: staff pick the member. */
export async function deskCheckIn(db: Db, orgId: string, customerId: string, nowMs = Date.now()): Promise<CheckInResult> {
  const org = await orgById(db, orgId);
  const customer = await customerById(db, orgId, customerId);
  return checkIn(db, org, customer, "desk", nowMs);
}

export async function todayAttendance(db: Db, orgId: string, nowMs = Date.now()) {
  const rows = await db
    .select({ id: checkIns.id, at: checkIns.at, method: checkIns.method, customerId: customers.id, name: customers.name, kind: customers.kind })
    .from(checkIns)
    .innerJoin(customers, eq(customers.id, checkIns.customerId))
    .where(and(eq(checkIns.orgId, orgId), gte(checkIns.at, new Date(startOfDayIST(nowMs)))))
    .orderBy(desc(checkIns.at));
  return rows.map((r) => ({ ...r, at: r.at.getTime() }));
}

/** Punch cards (last `days` IST days) for several customers of one org, keyed by customer id. */
export async function punchCards(db: Db, orgId: string, customerIds: readonly string[], nowMs = Date.now(), days = 28): Promise<Map<string, AttendanceDay[]>> {
  const out = new Map<string, AttendanceDay[]>();
  if (customerIds.length === 0) return out;
  const since = new Date(startOfDayIST(nowMs) - (days - 1) * DAY_MS);
  const rows = await db
    .select({ customerId: checkIns.customerId, at: checkIns.at })
    .from(checkIns)
    .where(and(eq(checkIns.orgId, orgId), inArray(checkIns.customerId, [...customerIds]), gte(checkIns.at, since)));
  const times = new Map<string, number[]>();
  for (const r of rows) times.set(r.customerId, [...(times.get(r.customerId) ?? []), r.at.getTime()]);
  for (const id of customerIds) out.set(id, attendanceDays(times.get(id) ?? [], nowMs, days));
  return out;
}
