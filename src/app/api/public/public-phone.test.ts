import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { DAY_MS } from "@/domain";
import { createMemoryDb, type Db } from "@/server/db/client";
import { checkIns, customers, orgs, outbox, staff, trialPasses } from "@/server/db/schema";
import { DEMO, resetDb, seedDemo } from "@/server/db/seed";
import { claimTrial } from "@/server/store/trials";
import { listMembers, type MemberRow } from "@/server/store/roster";
import { freezeMembership } from "@/server/store/memberships";
import { POST as otp } from "../auth/otp/route";
import { POST as checkin } from "./checkin/route";
import { POST as link } from "./member/[token]/link/route";
import { POST as trial } from "./trial/route";

/** The browser's cookie jar, and every cookie name a route touched. */
const browser = vi.hoisted(() => ({ jar: new Map<string, string>(), touched: [] as string[] }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name) } : undefined),
    set: (name: string, value: string) => (browser.touched.push(name), browser.jar.set(name, value)),
    delete: (name: string) => (browser.touched.push(name), browser.jar.delete(name)),
  }),
}));

let db: Db;
let org: typeof orgs.$inferSelect;
let ip = 0;

beforeAll(async () => {
  db = await createMemoryDb();
  (globalThis as { __repvaultDb?: Promise<Db> }).__repvaultDb = Promise.resolve(db);
});

beforeEach(async () => {
  await resetDb(db);
  const { orgId } = await seedDemo(db);
  [org] = await db.select().from(orgs).where(eq(orgs.id, orgId));
  await db.delete(checkIns);
  browser.jar.clear();
  browser.touched.length = 0;
});

/** Each call comes from its own address, so the rate limiter stays out of the way. */
const request = (body: unknown) => new Request("http://gym.test/api", { method: "POST", headers: { "x-forwarded-for": `10.0.0.${ip++}` }, body: JSON.stringify(body) });
const reply = async (res: Response) => ({ status: res.status, body: await res.text() });
const typePhone = async (phone: string) => reply(await checkin(request({ token: org.checkinToken, phone })));
const askTrial = async (phone: string, name = "Some Visitor") =>
  reply(await trial(request({ token: org.trialToken, name, phone, consentService: true, consentMarketing: false })));
const openPage = async (token: string) => reply(await link(request({}), { params: Promise.resolve({ token }) }));
const tap = async () => {
  const r = await reply(await checkin(request({ token: org.checkinToken, useDevice: true })));
  return { status: r.status, body: JSON.parse(r.body) as Record<string, unknown> };
};
const byStatus = async (status: string): Promise<MemberRow> => (await listMembers(db, org.id)).find((m) => m.membership?.status === status)!;
const UNKNOWN = "+919999999999";

describe("a phone number typed at the entrance QR", () => {
  it("gets one answer for known, unknown, expired, frozen and trial numbers", async () => {
    const active = await byStatus("active");
    const expired = await byStatus("expired");
    const frozen = await byStatus("expiring");
    await freezeMembership(db, org.id, frozen.membership!.id, 5);
    const [lead] = await db.select().from(customers).where(eq(customers.kind, "lead")).limit(1);
    const unknown = await typePhone(UNKNOWN);
    expect(unknown).toEqual({ status: 200, body: JSON.stringify({ result: "show_at_desk", message: "Please show this at the desk." }) });
    for (const p of [active, expired, frozen, lead]) expect(await typePhone(p.phone)).toEqual(unknown);
  });

  it("checks nobody in and leaves no cookie", async () => {
    await typePhone((await byStatus("active")).phone);
    expect(await db.select().from(checkIns)).toHaveLength(0);
    expect(browser.touched).toEqual([]);
  });

  it("answers the same on a linked phone, and still checks nobody in", async () => {
    await openPage((await byStatus("active")).accessToken);
    const other = (await byStatus("expiring")).phone;
    expect(JSON.parse((await typePhone(other)).body).result).toBe("show_at_desk");
    const both = await reply(await checkin(request({ token: org.checkinToken, phone: other, useDevice: true })));
    expect(JSON.parse(both.body).result).toBe("show_at_desk");
    expect(await db.select().from(checkIns)).toHaveLength(0);
  });

  it("still explains a mistyped number and refuses an unknown gym", async () => {
    expect((await typePhone("12345")).status).toBe(400);
    expect((await typePhone("")).status).toBe(400);
    expect((await reply(await checkin(request({ token: "nope", phone: UNKNOWN })))).status).toBe(404);
  });
});

describe("a phone number typed at the trial QR", () => {
  it("gets one answer for a new visitor, a repeat, a used trial and a member", async () => {
    const fresh = await askTrial("+919000011111");
    expect(fresh).toEqual({ status: 200, body: JSON.stringify({ result: "show_at_desk", message: "Please show this at the desk." }) });
    expect(await askTrial("+919000011111", "Another Name")).toEqual(fresh);
    await claimTrial(db, { trialToken: org.trialToken, name: "Old Trial", phone: "+919000022222", consentService: true, consentMarketing: false }, Date.now() - 5 * DAY_MS);
    expect(await askTrial("+919000022222")).toEqual(fresh);
    expect(await askTrial((await byStatus("active")).phone)).toEqual(fresh);
    expect(await askTrial((await byStatus("expired")).phone)).toEqual(fresh);
  });

  it("stores the pass for the desk without linking the phone", async () => {
    await askTrial("+919000011111", "Rohit Kumar");
    expect(browser.touched).toEqual([]);
    const [lead] = await db.select().from(customers).where(and(eq(customers.orgId, org.id), eq(customers.phone, "+919000011111")));
    expect(lead).toMatchObject({ name: "Rohit Kumar", kind: "lead" });
    expect(await db.select().from(trialPasses).where(eq(trialPasses.customerId, lead.id))).toHaveLength(1);
  });

  it("changes nothing for a number that already belongs to a member", async () => {
    const m = await byStatus("active");
    await askTrial(m.phone, "Stranger");
    const [c] = await db.select().from(customers).where(eq(customers.id, m.id));
    expect(c).toMatchObject({ name: m.name, kind: "member" });
    expect(await db.select().from(outbox)).toHaveLength(0);
  });
});

describe("a linked phone", () => {
  it("is linked by opening the member's own page, then checks in with one tap", async () => {
    const m = await byStatus("active");
    expect((await openPage(m.accessToken)).status).toBe(200);
    expect((await tap()).body).toMatchObject({ result: "checked_in", firstName: m.name.split(" ")[0] });
    expect((await tap()).body.result).toBe("already");
    expect(await db.select().from(checkIns)).toHaveLength(1);
  });

  it("is not linked by a wrong page link", async () => {
    expect((await openPage("not-a-token")).status).toBe(404);
    expect(browser.touched).toEqual([]);
  });

  it("ignores the old cookie that typing a number used to set", async () => {
    browser.jar.set("rv_member", (await byStatus("active")).accessToken);
    expect((await tap()).body.result).toBe("show_at_desk");
    expect(await db.select().from(checkIns)).toHaveLength(0);
  });

  it("cannot check in at another gym", async () => {
    await openPage((await byStatus("active")).accessToken);
    await db.update(customers).set({ orgId: (await db.insert(orgs).values({ ...org, id: "org_other", checkinToken: "o-c", trialToken: "o-t" }).returning())[0].id }).where(eq(customers.accessToken, [...browser.jar.values()][0]));
    expect((await tap()).body.result).toBe("show_at_desk");
  });

  it("is told plainly when the membership is frozen", async () => {
    const m = await byStatus("active");
    await freezeMembership(db, org.id, m.membership!.id, 5);
    await openPage(m.accessToken);
    expect((await tap()).body).toMatchObject({ result: "frozen", backOn: expect.any(Number) });
    expect(await db.select().from(checkIns)).toHaveLength(0);
  });
});

describe("a phone number typed at staff sign-in", () => {
  const ask = async (phone: string) => reply(await otp(request({ phone })));

  it("shows a code only for the demo gym's public staff numbers", async () => {
    expect(JSON.parse((await ask(DEMO.owner.phone)).body).demoOtp).toMatch(/^\d{6}$/);
    await db.insert(orgs).values({ ...org, id: "org_real", isDemo: false, checkinToken: "r-c", trialToken: "r-t" });
    await db.insert(staff).values({ id: "stf_real", orgId: "org_real", name: "Real Owner", phone: "+919811099999", role: "owner" });
    expect(await ask("+919811099999")).toEqual(await ask(UNKNOWN));
  });
});
