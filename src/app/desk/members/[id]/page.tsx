import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MemberProfile } from "@/components/MemberProfile";
import { StaffShell } from "@/components/StaffShell";
import { getDb } from "@/server/db/client";
import { deskContext } from "@/server/desk";
import { requirePageStaff } from "@/server/pages";
import { cashHolders } from "@/server/store/day-close";
import { StoreError } from "@/server/store/errors";
import { memberLink } from "@/server/store/memberships";
import { orgById } from "@/server/store/org";
import { memberProfile } from "@/server/store/profile";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Member" };

export default async function MemberProfilePage({ params }: PageProps<"/desk/members/[id]">) {
  const { id } = await params;
  const s = await requirePageStaff(["owner", "desk"]);
  const db = await getDb();
  const [org, profile] = await Promise.all([
    orgById(db, s.orgId),
    memberProfile(db, s.orgId, id, { staffId: s.staffId, isOwner: s.role === "owner" }).catch((err) => {
      if (err instanceof StoreError && err.status === 404) return null;
      throw err;
    }),
  ]);
  if (!profile) notFound();
  const { person, ...money } = profile;
  return (
    <StaffShell active="/desk" staff={s} gym={org.name} isDemo={org.isDemo}>
      <MemberProfile
        desk={await deskContext(db, org, s.role)}
        me={s.staffId}
        cashHolders={s.role === "owner" ? await cashHolders(db, s.orgId) : []}
        person={{ id: person.id, name: person.name, phone: person.phone, memberUrl: memberLink(person), memberCode: person.memberCode, batchLabel: person.batchLabel, notes: person.notes, memberSince: person.memberSince, lastVisitAt: person.lastVisitAt, status: person.membership?.status ?? null, endAt: person.membership?.endAt ?? null }}
        {...money}
      />
    </StaffShell>
  );
}
