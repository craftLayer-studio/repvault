import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryDb, type Db } from "@/server/db/client";
import { resetDb } from "@/server/db/seed";
import { encodeSession, SESSION_COOKIE } from "@/server/session";
import { duesList } from "@/server/store/payments";
import { savePlan, type Plan } from "@/server/store/plans";
import { realGym } from "@/server/store/test-gym";
import { POST as changeDue } from "../owner/dues/[id]/route";
import { POST as pay } from "./payment/route";
import { POST as sell } from "./sell/route";

const browser = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name) } : undefined) }) }));

let db: Db;
let gym: Awaited<ReturnType<typeof realGym>>;
let plan: Plan;

beforeAll(async () => {
  db = await createMemoryDb();
  (globalThis as { __repvaultDb?: Promise<Db> }).__repvaultDb = Promise.resolve(db);
});
beforeEach(async () => {
  await resetDb(db);
  gym = await realGym(db);
  plan = await savePlan(db, gym.org, { name: "Quarterly", durationDays: null, durationMonths: 3, gstBp: 500, active: true, finalPricePaise: 300000 });
  signIn("desk");
});

const signIn = (role: "owner" | "desk" | "trainer", g = gym) => browser.jar.set(SESSION_COOKIE, encodeSession({ staffId: role === "owner" ? g.ownerId : g.deskId, orgId: g.org.id, role, name: "Test" }));
const request = (body: unknown = {}) => new Request("http://gym.test/api", { method: "POST", body: JSON.stringify(body) });
const read = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const sale = (over: Record<string, unknown> = {}) => ({
  newCustomer: { name: "Asha Rao", phone: "98765 43210", consentService: true, consentMarketing: false, sharesPhone: false },
  planId: plan.id,
  waiveAdmission: false,
  discountPaise: 0,
  bonusMonths: 0,
  bonusDays: 0,
  payments: [{ mode: "cash", amountPaise: 200000 }],
  ...over,
});

describe("sale and payment routes", () => {
  it("record a part-paid sale, then a bank payment for the rest", async () => {
    const sold = await read(await sell(request(sale())));
    expect(sold).toMatchObject({ status: 200, body: { membership: { totalPaise: 300000, duesPaise: 100000 }, papers: [{ title: "Receipt", link: expect.stringContaining("/r/") }] } });
    const paid = await read(await pay(request({ customerId: sold.body.customerId, amountPaise: 100000, mode: "bank" })));
    expect(paid).toMatchObject({ status: 200, body: { duesPaise: 0, papers: [{ title: "Receipt" }] } });
    expect(await duesList(db, gym.org.id)).toEqual([]);
  });

  it("refuse 15% off from the desk and allow it from the owner", async () => {
    const deal = sale({ discountPaise: 45000, discountReason: "Old friend", payments: [] });
    expect(await read(await sell(request(deal)))).toMatchObject({ status: 403, body: { error: expect.stringContaining("owner") } });
    signIn("owner");
    expect(await read(await sell(request(deal)))).toMatchObject({ status: 200, body: { membership: { totalPaise: 255000 } } });
  });

  it("refuse bodies that make no sense", async () => {
    for (const bad of [{ payments: "all" }, { payments: [{ mode: "cheque", amountPaise: 100 }] }, { payments: [{ mode: "cash", amountPaise: 0 }] }, { startOn: "01/01/2027" }, { discountPaise: -1 }]) {
      expect((await sell(request(sale(bad)))).status).toBe(400);
    }
  });

  it("are closed to trainers", async () => {
    signIn("trainer");
    expect((await sell(request(sale()))).status).toBe(403);
    expect((await pay(request())).status).toBe(403);
  });
});

describe("the write-off route", () => {
  it("is for the owner of that gym, with a reason", async () => {
    const sold = await read(await sell(request(sale())));
    const id = (sold.body.membership as { id: string }).id;
    const giveUp = (reason = "Moved away", action = "write_off") => changeDue(request({ action, reason }), at(id));
    expect((await giveUp()).status).toBe(403);
    const other = await realGym(db, "org_other");
    signIn("owner", other);
    expect((await giveUp()).status).toBe(404);
    signIn("owner");
    expect((await giveUp("  ")).status).toBe(400);
    expect(await duesList(db, gym.org.id)).toHaveLength(1);
    expect(await read(await giveUp())).toMatchObject({ status: 200, body: { writtenOffPaise: 100000 } });
    expect(await duesList(db, gym.org.id)).toEqual([]);
    expect((await giveUp("Came back", "undo")).status).toBe(200);
    expect(await duesList(db, gym.org.id)).toMatchObject([{ duesPaise: 100000 }]);
  });
});
