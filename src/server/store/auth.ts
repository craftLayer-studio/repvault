import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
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

export async function requestOtp(db: Db, phone: string, nowMs = Date.now()) {
  const [member] = await db
    .select({ id: staff.id, isDemo: orgs.isDemo })
    .from(staff)
    .innerJoin(orgs, eq(orgs.id, staff.orgId))
    .where(and(eq(staff.phone, phone), eq(staff.active, true)))
    .limit(1);
  // The demo gym's staff phones are public and shared by every visitor, so a per-phone limit would lock
  // everyone out after three clicks. They stay limited per IP by the route; every other number is limited here.
  const sharedDemoPhone = isDemoMode() && !!member?.isDemo;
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
  // Every live code for the phone is checked, newest first: on the shared demo phones two visitors can
  // request codes a second apart, and the first one's code must still work.
  const live = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.usedAt), gte(otpCodes.expiresAt, new Date(nowMs))))
    .orderBy(desc(otpCodes.createdAt))
    .limit(20);
  if (live.length === 0) throw new StoreError(401, "Code expired. Request a new one.");
  const b = Buffer.from(hash(phone, code), "hex");
  const otp = live.find((o) => {
    const a = Buffer.from(o.codeHash, "hex");
    return o.attempts < OTP_MAX_ATTEMPTS && a.length === b.length && timingSafeEqual(a, b);
  });
  if (!otp) {
    const newest = live[0];
    if (newest.attempts >= OTP_MAX_ATTEMPTS) throw new StoreError(429, "Too many wrong codes. Request a new one.");
    await db.update(otpCodes).set({ attempts: newest.attempts + 1 }).where(eq(otpCodes.id, newest.id));
    throw new StoreError(401, "Wrong code");
  }
  const [s] = await db
    .select({ id: staff.id, orgId: staff.orgId, role: staff.role, name: staff.name })
    .from(staff)
    .innerJoin(orgs, eq(orgs.id, staff.orgId))
    .where(and(eq(staff.phone, phone), eq(staff.active, true)))
    .limit(1);
  if (!s) throw new StoreError(401, "This number is not registered as staff");
  await db.update(otpCodes).set({ usedAt: new Date(nowMs) }).where(eq(otpCodes.id, otp.id));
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
