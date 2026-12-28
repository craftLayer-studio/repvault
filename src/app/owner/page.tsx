import type { Metadata } from "next";
import { OwnerDashboard } from "@/components/OwnerDashboard";
import { SetupChecklist } from "@/components/SetupChecklist";
import { StaffShell } from "@/components/StaffShell";
import { getDb } from "@/server/db/client";
import { requirePageStaff } from "@/server/pages";
import { ownerDashboard } from "@/server/store/dashboard";
import { orgById } from "@/server/store/org";
import { atRiskMembers } from "@/server/store/roster";
import { punchCards } from "@/server/store/checkins";
import { setupSteps } from "@/server/store/setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Owner dashboard" };

export default async function OwnerPage() {
  const s = await requirePageStaff(["owner"]);
  const db = await getDb();
  const [org, d, allRisk] = await Promise.all([orgById(db, s.orgId), ownerDashboard(db, s.orgId), atRiskMembers(db, s.orgId)]);
  const risk = allRisk.slice(0, 50);
  const [cards, steps] = await Promise.all([punchCards(db, s.orgId, risk.map((r) => r.id), undefined, 14), setupSteps(db, org)]);
  return (
    <StaffShell active="/owner" staff={s} gym={org.name} isDemo={org.isDemo}>
      <SetupChecklist steps={steps} />
      <OwnerDashboard
        d={{
          ...d,
          gym: org.name,
          atRisk: risk.map((r) => ({ id: r.id, name: r.name, phone: r.phone, rules: r.rules, daysSinceLastVisit: r.daysSinceLastVisit, planName: r.planName, daysToExpiry: r.daysToExpiry, lastAction: r.lastAction, lastActionAt: r.lastActionAt, card: cards.get(r.id) ?? [] })),
        }}
      />
    </StaffShell>
  );
}
