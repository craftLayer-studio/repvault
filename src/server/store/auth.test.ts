import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { MINUTE_MS } from "@/domain";
import { createMemoryDb, type Db } from "../db/client";
import { orgs, otpCodes, staff } from "../db/schema";
import { seedDemo } from "../db/seed";
import { clientIp } from "../rate-limit";
import { OTP_MAX_ATTEMPTS, verifyOtp } from "./auth";

const NOW = Date.UTC(2026, 10, 25, 6, 0);
const PHONE = "+919811099999";
let db: Db;

beforeEach(async () => {
  db = await createMemoryDb();
  const { orgId } = await seedDemo(db, NOW);
  const [demo] = await db.select().from(orgs).where(eq(orgs.id, orgId));
  await db.insert(orgs).values({ ...demo, id: "org_real", name: "Real Gym", isDemo: false, checkinToken: "real-c", trialToken: "real-t" });
  await db.insert(staff).values({ id: "stf_real", orgId: "org_real", name: "Real Owner", phone: PHONE, role: "owner" });
});

const addCode = (id: string, code: string, at: number) =>
  db.insert(otpCodes).values({ id, phone: PHONE, codeHash: createHash("sha256").update(`${PHONE}:${code}`).digest("hex"), expiresAt: new Date(at + 5 * MINUTE_MS), createdAt: new Date(at) });

describe("sign-in codes of a real gym", () => {
  it("accepts only the newest code, once", async () => {
    await addCode("otp_1", "111111", NOW);
    await addCode("otp_2", "222222", NOW + 1000);
    await expect(verifyOtp(db, PHONE, "111111", NOW + 2000)).rejects.toThrow(/Wrong code/);
    expect(await verifyOtp(db, PHONE, "222222", NOW + 2000)).toMatchObject({ orgId: "org_real", role: "owner" });
    await expect(verifyOtp(db, PHONE, "222222", NOW + 2000)).rejects.toThrow();
  });

  it("stops after five guesses, also when they arrive together", async () => {
    await addCode("otp_1", "111111", NOW);
    const guesses = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => verifyOtp(db, PHONE, String(900000 + i), NOW)));
    const messages = guesses.map((g) => (g.status === "rejected" ? (g.reason as Error).message : "in"));
    expect(messages.filter((m) => m === "Wrong code")).toHaveLength(OTP_MAX_ATTEMPTS);
    await expect(verifyOtp(db, PHONE, "111111", NOW)).rejects.toThrow(/Too many wrong codes/);
  });
});

describe("caller address for rate limits", () => {
  it("trusts the address Cloudflare sets, not one the caller sends", () => {
    const request = (headers: Record<string, string>) => new Request("https://gym.test", { headers });
    expect(clientIp(request({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }))).toBe("203.0.113.7");
    expect(clientIp(request({ "x-forwarded-for": "10.0.0.1, 10.0.0.2" }))).toBe("10.0.0.1");
    expect(clientIp(request({}))).toBe("local");
  });
});
