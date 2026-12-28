import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { istDateKey } from "@/domain";
import { createMemoryDb, type Db } from "@/server/db/client";
import { dayCloses, payments } from "@/server/db/schema";
import { resetDb } from "@/server/db/seed";
import { encodeSession, SESSION_COOKIE } from "@/server/session";
import { savePlan } from "@/server/store/plans";
import { sellMembership } from "@/server/store/sales";
import { realGym } from "@/server/store/test-gym";
import { POST as reopen } from "../owner/day/[id]/reopen/route";
import { POST as refund } from "../owner/payment/[id]/refund/route";
import { POST as closeMyDay } from "./day/route";
import { POST as cancel } from "./payment/[id]/cancel/route";
import { POST as match } from "./payment/[id]/match/route";

const browser = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name) } : undefined) }) }));

let db: Db;
let gym: Awaited<ReturnType<typeof realGym>>;
let cashId: string;
let upiId: string;

beforeAll(async () => {
  db = await createMemoryDb();
  (globalThis as { __repvaultDb?: Promise<Db> }).__repvaultDb = Promise.resolve(db);
});
beforeEach(async () => {
  await resetDb(db);
  gym = await realGym(db);
  const plan = await savePlan(db, gym.org, { name: "Quarterly", durationDays: null, durationMonths: 3, gstBp: 500, active: true, finalPricePaise: 300000 });
  await sellMembership(db, { orgId: gym.org.id, staffId: gym.deskId, planId: plan.id, newCustomer: { name: "Asha Rao", phone: "+919876543210", consentService: true, consentMarketing: false }, payments: [{ mode: "cash", amountPaise: 200000 }, { mode: "upi", amountPaise: 100000 }] });
  const list = await db.select().from(payments);
  cashId = list.find((p) => p.mode === "cash")!.id;
  upiId = list.find((p) => p.mode === "upi")!.id;
  signIn("desk");
});

const signIn = (role: "owner" | "desk" | "trainer", g = gym) => browser.jar.set(SESSION_COOKIE, encodeSession({ staffId: role === "owner" ? g.ownerId : g.deskId, orgId: g.org.id, role, name: "Test" }));
const request = (body: unknown = {}) => new Request("http://gym.test/api", { method: "POST", body: JSON.stringify(body) });
const read = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const why = { reason: "Typed twice" };

describe("correction routes", () => {
  it("let the desk cancel its own payment of today, with a reason", async () => {
    expect(await read(await cancel(request({ reason: " " }), at(cashId)))).toMatchObject({ status: 400, body: { error: "Write a reason" } });
    expect(await read(await cancel(request(why), at(cashId)))).toMatchObject({ status: 200, body: { duesPaise: 200000 } });
    expect((await cancel(request(why), at(cashId))).status).toBe(409);
  });

  it("refuse the desk yesterday's payment, a refund and reopening a day", async () => {
    await db.update(payments).set({ paidAt: new Date(Date.now() - 86_400_000) }).where(eq(payments.id, cashId));
    expect((await cancel(request(why), at(cashId))).status).toBe(403);
    expect((await refund(request({ ...why, amountPaise: 100, mode: "cash" }), at(cashId))).status).toBe(403);
    expect((await reopen(request(why), at("day_x"))).status).toBe(403);
  });

  it("let the owner give money back from the desk's drawer", async () => {
    signIn("owner");
    expect((await refund(request({ ...why, amountPaise: 0, mode: "cash" }), at(cashId))).status).toBe(400);
    expect(await read(await refund(request({ ...why, amountPaise: 50000, mode: "cash", paidBy: gym.deskId }), at(cashId)))).toMatchObject({ status: 200, body: { leftPaise: 150000 } });
  });

  it("close the signed-in person's day, and let only the owner open it again", async () => {
    const count = { day: istDateKey(Date.now()), openingPaise: 50000, handedOverPaise: 200000, countedPaise: 40000, shownExpectedPaise: 50000 };
    expect((await closeMyDay(request({ ...count, day: undefined }))).status).toBe(400);
    expect((await closeMyDay(request({ ...count, countedPaise: -1 }))).status).toBe(400);
    const closed = await read(await closeMyDay(request(count)));
    expect(closed).toMatchObject({ status: 200, body: { staffId: gym.deskId, expectedPaise: 50000, differencePaise: -10000 } });
    expect((await cancel(request(why), at(cashId))).status).toBe(409);
    const id = closed.body.id as string;
    const other = await realGym(db, "org_other");
    signIn("owner", other);
    expect((await reopen(request(why), at(id))).status).toBe(404);
    signIn("owner");
    expect((await reopen(request(why), at(id))).status).toBe(200);
    expect((await db.select().from(dayCloses))[0].reopenedAt).not.toBeNull();
  });

  it("tick a UPI payment, and keep trainers out", async () => {
    expect((await match(request({ isMatched: true }), at(upiId))).status).toBe(200);
    expect((await db.select().from(payments).where(eq(payments.id, upiId)))[0].matchedAt).not.toBeNull();
    signIn("trainer");
    for (const res of [await cancel(request(why), at(cashId)), await match(request({ isMatched: true }), at(upiId)), await closeMyDay(request())]) expect(res.status).toBe(403);
  });
});
