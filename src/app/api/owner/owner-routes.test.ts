import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/server/db/client";
import { customers, orgs, staff } from "@/server/db/schema";
import { resetDb, seedDemo } from "@/server/db/seed";
import { encodeSession, SESSION_COOKIE } from "@/server/session";
import { orgById } from "@/server/store/org";
import { listPlans } from "@/server/store/plans";
import { realGym } from "@/server/store/test-gym";
import { POST as saveGym } from "./gym/route";
import { POST as saveMembers } from "./import/route";
import { POST as preview } from "./import/preview/route";
import { GET as rowsToFix } from "./import/[id]/rows/route";
import { POST as undo } from "./import/[id]/undo/route";
import { POST as savePlanRoute } from "./plans/route";

const browser = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name) } : undefined) }) }));

let db: Db;
let gym: Awaited<ReturnType<typeof realGym>>;
let ip = 0;

beforeAll(async () => {
  db = await createMemoryDb();
  (globalThis as { __repvaultDb?: Promise<Db> }).__repvaultDb = Promise.resolve(db);
});
beforeEach(async () => {
  await resetDb(db);
  gym = await realGym(db);
  signIn("owner");
});

const signIn = (role: "owner" | "desk", g = gym) => browser.jar.set(SESSION_COOKIE, encodeSession({ staffId: role === "owner" ? g.ownerId : g.deskId, orgId: g.org.id, role, name: "Test" }));
const request = (body: unknown = {}) => new Request("http://gym.test/api", { method: "POST", headers: { "cf-connecting-ip": `10.1.0.${ip++}` }, body: JSON.stringify(body) });
const read = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });
const at = (id: string) => ({ params: Promise.resolve({ id }) });

const plan = { name: "Monthly", durationMonths: 1, finalPricePaise: 160000, gstBp: 500 };
const row = (rowNo: number, name: string, phone: string) => ({ rowNo, cells: { name, phone, plan: "Monthly", endDate: "05/01/2027", gender: "F" } });

describe("owner setup routes", () => {
  it("save the gym and a plan at the final price", async () => {
    const details = { name: "Iron Gym", city: "Nagpur", address: "12 Ring Road", upiVpa: "iron@okbank", whatsapp: "98000 00001", gstRegistered: false, receiptPrefix: "iron", deskDiscountBp: 500, serviceCode: "999723" };
    expect((await read(await saveGym(request(details)))).status).toBe(200);
    expect(await orgById(db, gym.org.id)).toMatchObject({ address: "12 Ring Road", gstRegistered: false, receiptPrefix: "IRON", deskDiscountBp: 500 });
    expect((await read(await savePlanRoute(request(plan)))).status).toBe(200);
    expect((await listPlans(db, gym.org.id))[0]).toMatchObject({ durationMonths: 1, finalPricePaise: 160000 });
  });

  it("are closed to the front desk", async () => {
    signIn("desk");
    for (const res of [await saveGym(request()), await savePlanRoute(request(plan)), await preview(request()), await saveMembers(request()), await undo(request(), at("imp_x"))]) expect(res.status).toBe(403);
    expect((await rowsToFix(request(), at("imp_x"))).status).toBe(403);
  });
});

describe("import routes", () => {
  it("preview, save, hand out the rows to fix, and undo", async () => {
    await savePlanRoute(request(plan));
    const rows = [row(2, "Asha Rao", "9876543210"), row(3, "Bad Number", "98765")];
    const checked = await read(await preview(request({ rows })));
    expect(checked.body.rows).toMatchObject([{ rowNo: 2, status: "ready" }, { rowNo: 3, status: "fix" }]);
    expect(await db.select().from(customers)).toHaveLength(0);

    const saved = await read(await saveMembers(request({ rows, agreed: true })));
    expect(saved.body).toMatchObject({ added: 1, toFix: 1 });
    const id = saved.body.batchId as string;
    const csv = await rowsToFix(request(), at(id));
    expect(csv.headers.get("content-type")).toContain("text/csv");
    const text = await csv.text();
    expect(text).toContain("Bad Number");
    // A column we do not use is dropped even when a client sends it.
    expect(text.toLowerCase()).not.toContain("gender");

    const other = await realGym(db, "org_other");
    signIn("owner", other);
    expect((await undo(request(), at(id))).status).toBe(404);
    expect((await rowsToFix(request(), at(id))).status).toBe(404);
    signIn("owner");
    expect((await read(await undo(request(), at(id)))).body).toMatchObject({ removed: 1 });
  });

  it("take a full list of 2,000 rows and refuse more", async () => {
    await savePlanRoute(request(plan));
    const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 2, `Member ${i}`, String(9100000000 + i)));
    expect((await read(await preview(request({ rows: rows(2000) })))).status).toBe(200);
    expect(await read(await preview(request({ rows: rows(2001) })))).toMatchObject({ status: 400, body: { error: expect.stringContaining("2,000") } });
  });

  it("explain a cell that is too long, and refuse rows without cells", async () => {
    const long = { rowNo: 7, cells: { name: "x".repeat(501) } };
    expect((await read(await preview(request({ rows: [long] })))).body.error).toContain("Row 7");
    expect((await preview(request({ rows: [{ rowNo: 2, cells: "Asha" }] }))).status).toBe(400);
    expect((await preview(request({ rows: [{ cells: {} }] }))).status).toBe(400);
    expect((await preview(request({ rows: [] }))).status).toBe(400);
  });

  it("keep one demo list small, because every visitor shares that database", async () => {
    const { orgId } = await seedDemo(db);
    const [demo] = await db.select().from(orgs).where(eq(orgs.id, orgId));
    const [owner] = await db.select().from(staff).where(eq(staff.phone, "+919811000001"));
    signIn("owner", { org: demo, ownerId: owner.id, deskId: "" });
    const rows = Array.from({ length: 301 }, (_, i) => row(i + 2, `Member ${i}`, String(9100000000 + i)));
    expect((await saveMembers(request({ rows }))).status).toBe(400);
  });
});
