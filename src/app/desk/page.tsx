import type { Metadata } from "next";
import { DeskApp } from "@/components/DeskApp";
import { StaffShell } from "@/components/StaffShell";
import { getDb } from "@/server/db/client";
import { deskContext } from "@/server/desk";
import { requirePageStaff } from "@/server/pages";
import { todayAttendance } from "@/server/store/checkins";
import { memberLink } from "@/server/store/memberships";
import { orgById } from "@/server/store/org";
import { duesList } from "@/server/store/payments";
import { listLeads, listMembers } from "@/server/store/roster";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Front desk" };

const TABS = ["live", "members", "dues", "leads", "new"] as const;

export default async function DeskPage({ searchParams }: PageProps<"/desk">) {
  const tab = (await searchParams).tab;
  const s = await requirePageStaff(["owner", "desk"]);
  const db = await getDb();
  const [org, visits, members, leads, dues] = await Promise.all([orgById(db, s.orgId), todayAttendance(db, s.orgId), listMembers(db, s.orgId), listLeads(db, s.orgId), duesList(db, s.orgId)]);
  const links = new Map(members.map((m) => [m.id, memberLink(m)]));
  return (
    <StaffShell active="/desk" staff={s} gym={org.name} isDemo={org.isDemo}>
      <DeskApp
        desk={await deskContext(db, org, s.role)}
        initialTab={typeof tab === "string" && (TABS as readonly string[]).includes(tab) ? tab : "live"}
        visits={visits}
        members={members.map((m) => ({ id: m.id, name: m.name, phone: m.phone, lastVisitAt: m.lastVisitAt, memberUrl: links.get(m.id)!, needsNotice: m.needsNotice, memberCode: m.memberCode, batchLabel: m.batchLabel, notes: m.notes, duesPaise: m.duesPaise, membership: m.membership }))}
        dues={dues.map((d) => ({ ...d, memberUrl: links.get(d.customerId) ?? "" }))}
        leads={leads}
      />
    </StaffShell>
  );
}
