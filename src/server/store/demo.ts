import { eq } from "drizzle-orm";
import { CHURN_RULE_LABELS, type AttendanceDay } from "@/domain";
import type { Db } from "../db/client";
import { orgs } from "../db/schema";
import { punchCards } from "./checkins";
import { atRiskMembers, listLeads, listMembers } from "./roster";

export interface DemoCard {
  firstName: string;
  planName: string;
  note: string;
  days: AttendanceDay[];
  path: string;
}

/** Links for the demo hub and landing page: the demo gym's QR targets, member pages worth opening, and two real punch cards. */
export async function demoLinks(db: Db, nowMs = Date.now()) {
  const [org] = await db.select().from(orgs).where(eq(orgs.isDemo, true)).limit(1);
  if (!org) return null;
  const members = await listMembers(db, org.id, nowMs);
  const expiring = members.find((m) => m.membership?.status === "expiring");
  const expired = members.find((m) => m.membership?.status === "expired");
  const risks = await atRiskMembers(db, org.id, nowMs);
  const riskIds = new Set(risks.map((r) => r.id));
  const active = members.find((m) => m.membership?.status === "active" && !riskIds.has(m.id));
  const risk = risks[0];
  const pick = (m: { name: string; phone: string; accessToken: string } | undefined, why: string) =>
    m ? { name: m.name, phone: m.phone, path: `/m/${m.accessToken}`, why } : null;

  // The two cards on the landing page: the most regular healthy member next to the most urgent at-risk one.
  const healthy = members.filter((m) => (m.membership?.status === "active" || m.membership?.status === "expiring") && !riskIds.has(m.id));
  const cards = await punchCards(db, org.id, [...healthy.map((m) => m.id), ...(risk ? [risk.id] : [])], nowMs);
  const regular = healthy
    .map((m) => ({ m, visits: cards.get(m.id)!.filter((d) => d.visited).length }))
    .sort((a, b) => b.visits - a.visits)[0];
  const showcase: DemoCard[] = [];
  if (regular) showcase.push({ firstName: regular.m.name.split(" ")[0], planName: regular.m.membership!.planName, note: "Regular. Nothing to do.", days: cards.get(regular.m.id)!, path: `/m/${regular.m.accessToken}` });
  if (risk) showcase.push({ firstName: risk.name.split(" ")[0], planName: risk.planName, note: `Flagged: ${CHURN_RULE_LABELS[risk.rules[0]].toLowerCase()}`, days: cards.get(risk.id)!, path: `/m/${risk.accessToken}` });

  const leads = await listLeads(db, org.id);
  return {
    gym: org.name,
    city: org.city,
    checkinPath: `/c/${org.checkinToken}`,
    trialPath: `/t/${org.trialToken}`,
    members: [pick(active, "Active member"), pick(expiring, "Expiring this week"), pick(expired, "Expired"), pick(risk, "At risk of churn")].filter((x) => x !== null),
    showcase,
    today: {
      expiring: members.filter((m) => m.membership?.status === "expiring").length,
      atRisk: risks.length,
      openLeads: leads.filter((l) => l.stage !== "lost" && l.stage !== "converted").length,
    },
  };
}
