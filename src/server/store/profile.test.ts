import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "../db/client";
import { resetDb } from "../db/seed";
import { payments } from "../db/schema";
import { recordPayment } from "./payments";
import { savePlan, type Plan } from "./plans";
import { memberProfile } from "./profile";
import { sellMembership } from "./sales";
import { realGym } from "./test-gym";

const NOW = Date.UTC(2026, 11, 29, 6, 0);

let db: Db;
let gym: Awaited<ReturnType<typeof realGym>>;
let plan: Plan;

beforeAll(async () => {
  db = await createMemoryDb();
});
beforeEach(async () => {
  await resetDb(db);
  gym = await realGym(db);
  plan = await savePlan(db, gym.org, { name: "Yearly", durationDays: null, durationMonths: 12, gstBp: 500, active: true, finalPricePaise: 1000000, admissionPaise: 50000 });
});

const sell = () =>
  sellMembership(
    db,
    { orgId: gym.org.id, staffId: gym.deskId, planId: plan.id, newCustomer: { name: "Asha Rao", phone: "+919876543210", consentService: true, consentMarketing: false }, discountPaise: 100000, discountReason: "Student", bonusMonths: 2, payments: [{ mode: "upi", amountPaise: 400000 }] },
    NOW,
  );

const desk = () => ({ staffId: gym.deskId, isOwner: false });

describe("the member profile", () => {
  it("shows the deal that was made, who made it, and each payment with its receipt", async () => {
    const { customerId } = await sell();
    const later = NOW + 3_600_000;
    await recordPayment(db, { orgId: gym.org.id, staffId: gym.ownerId, customerId, amountPaise: 50000, mode: "cash" }, later);
    const p = await memberProfile(db, gym.org.id, customerId, desk(), later);
    expect(p.duesPaise).toBe(500000);
    expect(p.plans).toMatchObject([{ planName: "Yearly", planPaise: 1000000, discountPaise: 100000, discountReason: "Student", admissionPaise: 50000, totalPaise: 950000, free: "2 months free", soldBy: "Dina Desk", invoice: null }]);
    expect(p.payments.map((x) => [x.amountPaise, x.mode, x.takenBy])).toEqual([[50000, "cash", "Ravi Owner"], [400000, "upi", "Dina Desk"]]);
    expect(p.payments.every((x) => x.link?.includes("/r/"))).toBe(true);
  });

  it("shows a payment from before receipts existed, without a link", async () => {
    const { customerId } = await sell();
    await db.insert(payments).values({ id: "pay_old", orgId: gym.org.id, customerId, amountPaise: 100000, mode: "cash", invoiceNo: "IRO-26-0001", paidAt: new Date(NOW - 86_400_000) });
    expect((await memberProfile(db, gym.org.id, customerId, desk(), NOW)).payments.at(-1)).toMatchObject({ number: "IRO-26-0001", link: null, takenBy: null });
  });

  it("does not open for another gym", async () => {
    const { customerId } = await sell();
    const other = await realGym(db, "org_other");
    await expect(memberProfile(db, other.org.id, customerId, { staffId: other.ownerId, isOwner: true }, NOW)).rejects.toMatchObject({ status: 404 });
  });
});
