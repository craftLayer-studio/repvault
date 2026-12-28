import { eq, inArray, sql } from "drizzle-orm";
import { DAY_MS, DEFAULT_DUE_DAYS, documentNumber, finYear, formatDateIST, HOUR_MS, MINUTE_MS, NOTICE_VERSION, periodFor, planPrice, startOfDayIST, type PaymentMode } from "@/domain";
import type { Db, Tx } from "./client";
import * as t from "./schema";
import { newId, newToken } from "../store/ids";

/**
 * One fictional demo gym with realistic Indian data, generated relative to "now" so the
 * dashboard always has members expiring this week, at-risk members, dues and fresh leads.
 * Deterministic (seeded PRNG) apart from ids and tokens.
 */
export const DEMO = {
  orgName: "Kesari Forge Fitness",
  city: "Indore",
  owner: { name: "Vikram Malhotra", phone: "+919811000001" },
  desk: { name: "Pooja Yadav", phone: "+919811000002" },
  trainers: [
    { name: "Arjun Thakur", phone: "+919811000003", ratePaise: 80000, commissionBp: 4000 },
    { name: "Sneha Iyer", phone: "+919811000004", ratePaise: 100000, commissionBp: 4500 },
  ],
} as const;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const FIRST = ["Aarav", "Neha", "Rohan", "Priya", "Karan", "Ananya", "Siddharth", "Ishita", "Aditya", "Kavya", "Rahul", "Meera", "Vivek", "Sakshi", "Nikhil", "Pooja", "Harsh", "Riya", "Manish", "Tanvi", "Amit", "Shreya", "Yash", "Divya", "Gaurav", "Nisha", "Varun", "Aditi", "Kunal", "Simran", "Abhishek", "Pallavi", "Deepak", "Swati", "Rajat", "Komal", "Sahil", "Bhavna", "Mohit", "Jyoti", "Arnav", "Muskan", "Tushar", "Payal"];
const LAST = ["Sharma", "Verma", "Patel", "Joshi", "Kulkarni", "Agarwal", "Chouhan", "Jain", "Mishra", "Rathore", "Dubey", "Tiwari", "Saxena", "Pandey", "Gupta", "Solanki", "Malviya", "Bhatt", "Nair", "Reddy"];

type Pattern = "regular" | "dropped" | "idle" | "new_low" | "new_good" | "casual";

export async function isEmpty(db: Db): Promise<boolean> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(t.orgs);
  return Number(r.n) === 0;
}

export async function seedIfEmpty(db: Db, nowMs = Date.now()): Promise<boolean> {
  if (!(await isEmpty(db))) return false;
  await seedDemo(db, nowMs);
  return true;
}

/** Every table with an `org_id`, children before the rows they point to. */
export const ORG_TABLES = [t.auditLog, t.documents, t.documentCounters, t.paymentAllocations, t.importRows, t.importBatches, t.ptSessions, t.riskActions, t.outbox, t.trialPasses, t.checkIns, t.payments, t.memberships, t.plans, t.consentRecords, t.customers, t.staff] as const;

/** Empty the whole database, every gym in it. For tests only. */
export async function resetDb(db: Db): Promise<void> {
  await db.execute(sql`TRUNCATE ${sql.join([t.otpCodes, ...ORG_TABLES, t.orgs], sql`, `)} CASCADE`);
}

const RESET_LOCK = 814_2027;

/** Wipe the demo gym and fill it again, all or nothing. Other gyms in the same database are not touched. */
export async function resetDemo(db: Db, nowMs = Date.now()): Promise<{ orgId: string }> {
  return db.transaction(async (tx) => {
    // Two visitors can press Reset together; the second waits and still leaves one demo gym.
    await tx.execute(sql`select pg_advisory_xact_lock(${RESET_LOCK})`);
    const demos = (await tx.select({ id: t.orgs.id }).from(t.orgs).where(eq(t.orgs.isDemo, true))).map((o) => o.id);
    if (demos.length) {
      for (const table of ORG_TABLES) await tx.delete(table).where(inArray(table.orgId, demos));
      await tx.delete(t.orgs).where(inArray(t.orgs.id, demos));
    }
    return seedDemo(tx, nowMs);
  });
}

interface SeedPayment {
  customerId: string;
  membershipId: string;
  amountPaise: number;
  mode: PaymentMode;
  paidAt: number;
  staffId: string;
  line: { label: string; detail: string; amountPaise: number };
  balancePaise: number;
}

/** Payments with their receipts, numbered in the order they were taken, as the app does it. */
async function insertPayments(db: Db | Tx, orgId: string, list: readonly SeedPayment[]): Promise<void> {
  const [org] = await db.select().from(t.orgs).where(eq(t.orgs.id, orgId));
  const gym = { name: org.name, address: org.address, city: org.city, whatsapp: org.whatsapp, gstin: null };
  const last = new Map<string, number>();
  const rows = [...list]
    .sort((a, b) => a.paidAt - b.paidAt)
    .map((p) => {
      const year = finYear(p.paidAt);
      last.set(year, (last.get(year) ?? 0) + 1);
      return { ...p, id: newId("pay"), year, number: documentNumber(org.receiptPrefix, "receipt", year, last.get(year)!), at: new Date(p.paidAt) };
    });
  await db.insert(t.payments).values(rows.map((r) => ({ id: r.id, orgId, customerId: r.customerId, membershipId: r.membershipId, amountPaise: r.amountPaise, mode: r.mode, invoiceNo: r.number, paidAt: r.at, recordedBy: r.staffId })));
  await db.insert(t.paymentAllocations).values(rows.map((r) => ({ id: newId("pal"), orgId, paymentId: r.id, membershipId: r.membershipId, amountPaise: r.amountPaise })));
  await db.insert(t.documents).values(
    rows.map((r) => ({
      id: newId("doc"),
      orgId,
      kind: "receipt" as const,
      number: r.number,
      finYear: r.year,
      customerId: r.customerId,
      membershipId: r.membershipId,
      paymentId: r.id,
      totalPaise: r.amountPaise,
      snapshot: { gym, lines: [r.line], gstBp: 0, mode: r.mode, against: [], balancePaise: r.balancePaise },
      publicToken: newToken(),
      issuedAt: r.at,
    })),
  );
  await db.insert(t.documentCounters).values([...last].map(([year, lastNo]) => ({ orgId, kind: "receipt" as const, finYear: year, lastNo })));
}

export async function seedDemo(db: Db | Tx, nowMs = Date.now()): Promise<{ orgId: string }> {
  const rand = rng(20261125);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  const today = startOfDayIST(nowMs);
  const orgId = newId("org");

  await db.insert(t.orgs).values({
    id: orgId,
    name: DEMO.orgName,
    city: DEMO.city,
    address: "2nd floor, 14 Scheme 54, Vijay Nagar, Indore 452010 (fictional)",
    gstin: null,
    gstRegistered: false,
    receiptPrefix: "KFF",
    upiVpa: "kesariforge.demo@okdemo",
    whatsapp: "+919811000001",
    checkinToken: newToken(),
    trialToken: newToken(),
    isDemo: true,
    createdAt: new Date(nowMs - 400 * DAY_MS),
  });

  const ownerId = newId("stf");
  const deskId = newId("stf");
  await db.insert(t.staff).values([
    { id: ownerId, orgId, name: DEMO.owner.name, phone: DEMO.owner.phone, role: "owner" },
    { id: deskId, orgId, name: DEMO.desk.name, phone: DEMO.desk.phone, role: "desk" },
  ]);
  const trainerIds: string[] = [];
  for (const tr of DEMO.trainers) {
    const id = newId("stf");
    trainerIds.push(id);
    await db.insert(t.staff).values({ id, orgId, name: tr.name, phone: tr.phone, role: "trainer", ptRatePaise: tr.ratePaise, commissionBp: tr.commissionBp });
  }

  const planDefs = [
    // The demo gym has no GSTIN, so members pay exactly these prices: ₹1,600 / ₹4,400 / ₹8,000 / ₹14,000.
    // A first Monthly plan also has a ₹500 joining fee; longer plans have none.
    { name: "Monthly", durationDays: 30, pricePaise: 160000, finalPricePaise: 160000, admissionPaise: 50000 },
    { name: "Quarterly", durationDays: 90, pricePaise: 440000, finalPricePaise: 440000 },
    { name: "Half-yearly", durationDays: 180, pricePaise: 800000, finalPricePaise: 800000 },
    { name: "Annual", durationDays: 365, pricePaise: 1400000, finalPricePaise: 1400000 },
  ];
  const plans = planDefs.map((p) => ({ id: newId("pln"), orgId, gstBp: 500, active: true, ...p }));
  await db.insert(t.plans).values(plans);

  // Days to expiry for each member, chosen so the dashboard has a realistic spread.
  const spec: { dte: number; pattern: Pattern; plan: number; partPaid?: boolean }[] = [
    // Expiring within 7 days (renewal reminders T-7 / T-3 / T-0)
    { dte: 0, pattern: "regular", plan: 0 },
    { dte: 1, pattern: "casual", plan: 0 },
    { dte: 3, pattern: "regular", plan: 1 },
    { dte: 5, pattern: "dropped", plan: 0 },
    { dte: 6, pattern: "regular", plan: 2 },
    { dte: 7, pattern: "casual", plan: 0, partPaid: true },
    // Recently expired (T+3 follow-up, T+10 win-back)
    { dte: -3, pattern: "idle", plan: 0 },
    { dte: -5, pattern: "idle", plan: 0 },
    { dte: -12, pattern: "idle", plan: 1, partPaid: true },
    { dte: -18, pattern: "idle", plan: 0 },
    // New members
    { dte: 10, pattern: "new_low", plan: 0 },
    { dte: 12, pattern: "new_low", plan: 0 },
    { dte: 75, pattern: "new_good", plan: 1 },
    { dte: 25, pattern: "new_good", plan: 0, partPaid: true },
  ];
  const patterns: Pattern[] = ["regular", "regular", "regular", "casual", "dropped", "idle", "regular", "casual"];
  while (spec.length < 44) {
    const plan = pick([0, 0, 1, 1, 2, 3]);
    const dur = planDefs[plan].durationDays;
    spec.push({ dte: 8 + Math.floor(rand() * Math.max(1, dur - 30)), pattern: pick(patterns), plan, partPaid: rand() < 0.08 });
  }

  const usedPhones = new Set<string>();
  const phone = () => {
    for (;;) {
      const p = `+91${pick(["98", "97", "99", "88", "70", "62", "93"])}${String(Math.floor(rand() * 1e8)).padStart(8, "0")}`;
      if (!usedPhones.has(p) && !p.startsWith("+9198110000")) {
        usedPhones.add(p);
        return p;
      }
    }
  };

  const members: { id: string; name: string; startAt: number; pattern: Pattern }[] = [];
  const paid: SeedPayment[] = [];
  const nameSet = new Set<string>();
  for (const [i, s] of spec.entries()) {
    let name = "";
    do name = `${FIRST[(i * 7 + Math.floor(rand() * FIRST.length)) % FIRST.length]} ${pick(LAST)}`;
    while (nameSet.has(name));
    nameSet.add(name);
    const plan = plans[s.plan];
    const endAt = today + s.dte * DAY_MS;
    const startAt = endAt - (plan.durationDays - 1) * DAY_MS;
    const isNew = s.pattern === "new_low" || s.pattern === "new_good";
    // Long-standing members joined before this membership; new ones joined with it.
    const memberSince = isNew ? startAt : startAt - Math.floor(60 + rand() * 300) * DAY_MS;
    const id = newId("cus");
    await db.insert(t.customers).values({
      id,
      orgId,
      phone: phone(),
      name,
      kind: "member",
      source: rand() < 0.3 ? "trial_qr" : "import",
      accessToken: newToken(),
      memberSince: new Date(memberSince),
      createdAt: new Date(memberSince),
    });
    const service = rand() < 0.92;
    const marketing = rand() < 0.6;
    await db.insert(t.consentRecords).values([
      { id: newId("cns"), orgId, customerId: id, purpose: "service", granted: service, noticeVersion: NOTICE_VERSION, channel: "desk", createdAt: new Date(memberSince) },
      { id: newId("cns"), orgId, customerId: id, purpose: "marketing", granted: marketing, noticeVersion: NOTICE_VERSION, channel: "desk", createdAt: new Date(memberSince) },
    ]);
    const { total } = planPrice({ gstin: null }, plan);
    const paidPaise = s.partPaid ? Math.round(total / 2 / 100) * 100 : total;
    const memId = newId("mem");
    const period = periodFor(plan.durationDays, startAt);
    await db.insert(t.memberships).values({
      id: memId,
      orgId,
      customerId: id,
      planId: plan.id,
      planName: plan.name,
      startAt: new Date(period.startAt),
      endAt: new Date(period.endAt),
      totalPaise: total,
      paidPaise,
      dueOn: s.partPaid ? new Date(Math.min(period.startAt + DEFAULT_DUE_DAYS * DAY_MS, period.endAt)) : null,
      gstBp: 0,
      taxablePaise: total,
      soldBy: deskId,
      createdAt: new Date(Math.min(startAt, nowMs)),
    });
    const paidAt = Math.min(startAt + 10 * HOUR_MS + Math.floor(rand() * 8) * HOUR_MS, nowMs - HOUR_MS);
    paid.push({
      customerId: id,
      membershipId: memId,
      amountPaise: paidPaise,
      mode: pick(["upi", "upi", "upi", "cash", "card"] as const),
      paidAt,
      staffId: i % 4 === 0 ? ownerId : deskId,
      line: { label: plan.name, detail: `${formatDateIST(period.startAt)} to ${formatDateIST(period.endAt)}`, amountPaise: paidPaise },
      balancePaise: total - paidPaise,
    });
    members.push({ id, name, startAt: Math.max(startAt, memberSince), pattern: s.pattern });
  }
  await insertPayments(db, orgId, paid);

  // Check-ins over the last 35 days.
  const visits: (typeof t.checkIns.$inferInsert)[] = [];
  const slot = () => (rand() < 0.6 ? 6 + Math.floor(rand() * 4) : 17 + Math.floor(rand() * 4)) * HOUR_MS + Math.floor(rand() * 60) * MINUTE_MS;
  for (const m of members) {
    const s = spec[members.indexOf(m)];
    const endAt = today + s.dte * DAY_MS;
    for (let d = 35; d >= 0; d--) {
      const day = today - d * DAY_MS;
      if (day < startOfDayIST(m.startAt) || day > endAt) continue;
      let p = 0;
      switch (m.pattern) {
        case "regular": p = 0.62; break;
        case "casual": p = 0.35; break;
        case "dropped": p = d > 7 ? 0.65 : d === 6 ? 1 : 0; break;
        case "idle": p = d > 11 ? 0.45 : 0; break;
        case "new_low": p = d === 15 || d === 9 ? 1 : 0; break;
        case "new_good": p = 0.6; break;
      }
      const at = day + slot();
      if (rand() < p && at < nowMs) visits.push({ id: newId("chk"), orgId, customerId: m.id, at: new Date(at), method: rand() < 0.8 ? "self_qr" : "desk" });
    }
  }
  for (let i = 0; i < visits.length; i += 200) await db.insert(t.checkIns).values(visits.slice(i, i + 200));

  // Walk-in leads from the trial QR.
  const leadDefs = [
    { name: "Rahul Bhadoria", daysAgo: 0, stage: "new" as const, goal: "Muscle gain", mk: true },
    { name: "Ankita Soni", daysAgo: 1, stage: "visited" as const, goal: "Weight loss", mk: true },
    { name: "Farhan Qureshi", daysAgo: 2, stage: "contacted" as const, goal: "General fitness", mk: false },
    { name: "Tanya Rawat", daysAgo: 4, stage: "visited" as const, goal: "Yoga & flexibility", mk: true },
    { name: "Mehul Shah", daysAgo: 8, stage: "lost" as const, goal: "Sports / strength", mk: false },
  ];
  for (const l of leadDefs) {
    const id = newId("cus");
    const created = today - l.daysAgo * DAY_MS + 9 * HOUR_MS;
    const createdAt = new Date(Math.min(created, nowMs - 30 * MINUTE_MS));
    await db.insert(t.customers).values({ id, orgId, phone: phone(), name: l.name, kind: "lead", leadStage: l.stage, source: "trial_qr", goal: l.goal, accessToken: newToken(), createdAt });
    await db.insert(t.consentRecords).values([
      { id: newId("cns"), orgId, customerId: id, purpose: "service", granted: true, noticeVersion: NOTICE_VERSION, channel: "qr_web", createdAt },
      { id: newId("cns"), orgId, customerId: id, purpose: "marketing", granted: l.mk, noticeVersion: NOTICE_VERSION, channel: "qr_web", createdAt },
    ]);
    const from = startOfDayIST(createdAt.getTime());
    await db.insert(t.trialPasses).values({
      id: newId("trl"),
      orgId,
      customerId: id,
      code: `TRY-${1000 + Math.floor(rand() * 9000)}`,
      validFrom: new Date(from),
      validUntil: new Date(from + DAY_MS),
      usedAt: l.stage === "visited" ? new Date(createdAt.getTime() + 20 * MINUTE_MS) : null,
      createdAt,
    });
    if (l.stage === "visited") await db.insert(t.checkIns).values({ id: newId("chk"), orgId, customerId: id, at: new Date(createdAt.getTime() + 20 * MINUTE_MS), method: "trial" });
  }

  // PT sessions: some done this month, some booked ahead.
  const regulars = members.filter((m) => m.pattern === "regular" || m.pattern === "new_good").slice(0, 6);
  const pts: (typeof t.ptSessions.$inferInsert)[] = [];
  for (const [i, m] of regulars.entries()) {
    const trainer = i % 2;
    const rate = DEMO.trainers[trainer].ratePaise;
    for (const d of [-9, -6, -3]) {
      pts.push({ id: newId("pts"), orgId, trainerId: trainerIds[trainer], customerId: m.id, startsAt: new Date(today + d * DAY_MS + (7 + i) * HOUR_MS), pricePaise: rate, status: d === -6 && i === 0 ? "no_show" : "done", bookedVia: "desk" });
    }
    pts.push({ id: newId("pts"), orgId, trainerId: trainerIds[trainer], customerId: m.id, startsAt: new Date(today + (1 + (i % 3)) * DAY_MS + (7 + i) * HOUR_MS), pricePaise: rate, status: "booked", bookedVia: i % 2 ? "member_page" : "desk" });
  }
  await db.insert(t.ptSessions).values(pts);
  return { orgId };
}
