import type { Metadata } from "next";
import { planLengthText, planPrice } from "@/domain";
import { DeskApp } from "@/components/DeskApp";
import { StaffShell } from "@/components/StaffShell";
import { getDb } from "@/server/db/client";
import { requirePageStaff } from "@/server/pages";
import { todayAttendance } from "@/server/store/checkins";
import { memberLink } from "@/server/store/memberships";
import { orgById } from "@/server/store/org";
import { listPlans } from "@/server/store/plans";
import { listLeads, listMembers } from "@/server/store/roster";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Front desk" };

const TABS = ["live", "members", "leads", "new"] as const;

export default async function DeskPage({ searchParams }: PageProps<"/desk">) {
  const tab = (await searchParams).tab;
  const s = await requirePageStaff(["owner", "desk"]);
  const db = await getDb();
  const [org, visits, members, leads, plans] = await Promise.all([orgById(db, s.orgId), todayAttendance(db, s.orgId), listMembers(db, s.orgId), listLeads(db, s.orgId), listPlans(db, s.orgId)]);
  return (
    <StaffShell active="/desk" staff={s} gym={org.name} isDemo={org.isDemo}>
      <DeskApp
        gym={org.name}
        initialTab={typeof tab === "string" && (TABS as readonly string[]).includes(tab) ? tab : "live"}
        visits={visits}
        members={members.map((m) => ({ id: m.id, name: m.name, phone: m.phone, lastVisitAt: m.lastVisitAt, memberUrl: memberLink(m), needsNotice: m.needsNotice, memberCode: m.memberCode, batchLabel: m.batchLabel, notes: m.notes, duesPaise: m.duesPaise, membership: m.membership }))}
        leads={leads}
        plans={plans.map((p) => {
          const { gst, total } = planPrice(org, p);
          return { id: p.id, name: p.name, length: planLengthText(p), totalPaise: total, gstPaise: gst };
        })}
      />
    </StaffShell>
  );
}
