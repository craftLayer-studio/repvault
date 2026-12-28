import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { MINUTE_MS } from "@/domain";
import type { Db } from "../db/client";
import { orgs, otpCodes, staff } from "../db/schema";
import { StoreError } from "./errors";
import { newId } from "./ids";

export const OTP_TTL_MS = 5 * MINUTE_MS;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_PER_10_MIN = 3;

const hash = (phone: string, code: string) => createHash("sha256").update(`${phone}:${code}`).digest("hex");

/** Demo mode shows the OTP on screen for the demo gym's staff. Real SMS needs an SMS adapter (not built). */
export const isDemoMode = () => process.env.DEMO_MODE !== "off";

/** A demo gym staff phone while demo mode is on: public, shared by every visitor, its code is shown on screen. */
async function isSharedDemoPhone(db: Db, phone: string): Promise<boolean> {
  if (!isDemoMode()) return false;
  const [member] = await db
    .select({ isDemo: orgs.isDemo })
    .from(staff)
    .innerJoin(orgs, eq(orgs.id, staff.orgId))
    .where(and(eq(staff.phone, phone), eq(staff.active, true)))
    .limit(1);
  return !!member?.isDemo;
}

export async function requestOtp(db: Db, phone: string, nowMs = Date.now()) {
  // A per-phone limit on a shared demo phone would lock everyone out after three clicks.
  // Those stay limited per IP by the route; every other number is limited here.
  const sharedDemoPhone = await isSharedDemoPhone(db, phone);
  if (!sharedDemoPhone) {
    // Same response whether or not the number is staff, so the endpoint does not reveal staff phones.
    const recent = await db.select().from(otpCodes).where(and(eq(otpCodes.phone, phone), gte(otpCodes.createdAt, new Date(nowMs - 10 * MINUTE_MS))));
    if (recent.length >= OTP_MAX_PER_10_MIN) throw new StoreError(429, "Too many codes requested. Try again in 10 minutes.");
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.insert(otpCodes).values({ id: newId("otp"), phone, codeHash: hash(phone, code), expiresAt: new Date(nowMs + OTP_TTL_MS), createdAt: new Date(nowMs) });
  // Only the demo gym's public staff numbers show their code. For any other number the reply must not
  // tell whether it belongs to staff, let alone hand over the code.
  const demoOtp = sharedDemoPhone ? code : undefined;
  return { sent: true, demoOtp, demoCode: demoOtp };
}

export interface StaffSession {
  staffId: string;
  orgId: string;
  role: "owner" | "desk" | "trainer";
  name: string;
}

export async function verifyOtp(db: Db, phone: string, code: string, nowMs = Date.now()): Promise<StaffSession> {
  // Only the newest code works, so asking for more codes never buys more guesses at an older one.
  // On a shared demo phone every live code works: two visitors can request codes a second apart.
  const sharedDemoPhone = await isSharedDemoPhone(db, phone);
  const live = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.usedAt), gte(otpCodes.expiresAt, new Date(nowMs))))
    .orderBy(desc(otpCodes.createdAt))
    .limit(sharedDemoPhone ? 20 : 1);
  if (live.length === 0) throw new StoreError(401, "Code expired. Request a new one.");
  if (!sharedDemoPhone) {
    // The guess is counted before the code is compared, in one statement, so parallel guesses cannot pass the limit.
    const counted = await db
      .update(otpCodes)
      .set({ attempts: sql`${otpCodes.attempts} + 1` })
      .where(and(eq(otpCodes.id, live[0].id), lt(otpCodes.attempts, OTP_MAX_ATTEMPTS)))
      .returning({ id: otpCodes.id });
    if (counted.length === 0) throw new StoreError(429, "Too many wrong codes. Request a new one.");
  }
  const given = Buffer.from(hash(phone, code), "hex");
  const otp = live.find((o) => {
    const expected = Buffer.from(o.codeHash, "hex");
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
  if (!otp) throw new StoreError(401, "Wrong code");
  const [s] = await db
    .select({ id: staff.id, orgId: staff.orgId, role: staff.role, name: staff.name })
    .from(staff)
    .innerJoin(orgs, eq(orgs.id, staff.orgId))
    .where(and(eq(staff.phone, phone), eq(staff.active, true)))
    .limit(1);
  if (!s) throw new StoreError(401, "This number is not registered as staff");
  const used = await db.update(otpCodes).set({ usedAt: new Date(nowMs) }).where(and(eq(otpCodes.id, otp.id), isNull(otpCodes.usedAt))).returning({ id: otpCodes.id });
  if (used.length === 0) throw new StoreError(401, "Code expired. Request a new one.");
  return { staffId: s.id, orgId: s.orgId, role: s.role, name: s.name };
}

/** Demo only: sign straight in as the demo gym's first active staff member with this role (no OTP). */
export async function demoStaffSession(db: Db, role: StaffSession["role"]): Promise<StaffSession> {
  if (!isDemoMode()) throw new StoreError(403, "Demo sign-in is off");
  const [s] = await db
    .select({ id: staff.id, orgId: staff.orgId, role: staff.role, name: staff.name })
    .from(staff)
    .innerJoin(orgs, eq(orgs.id, staff.orgId))
    .where(and(eq(orgs.isDemo, true), eq(staff.role, role), eq(staff.active, true)))
    .orderBy(staff.phone)
    .limit(1);
  if (!s) throw new StoreError(404, "No demo staff for this role. Reset the demo.");
  return { staffId: s.id, orgId: s.orgId, role: s.role, name: s.name };
}

export async function staffStillActive(db: Db, staffId: string, orgId: string): Promise<boolean> {
  const [s] = await db.select({ id: staff.id }).from(staff).where(and(eq(staff.id, staffId), eq(staff.orgId, orgId), eq(staff.active, true)));
  return !!s;
}
