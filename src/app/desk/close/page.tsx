import type { Metadata } from "next";
import { CloseDay } from "@/components/CloseDay";
import { StaffShell } from "@/components/StaffShell";
import { closeDayFrom } from "@/lib/report-days";
import { getDb } from "@/server/db/client";
import { requirePageStaff } from "@/server/pages";
import { daySheet } from "@/server/store/day-close";
import { orgById } from "@/server/store/org";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Close my day" };

export default async function CloseDayPage({ searchParams }: PageProps<"/desk/close">) {
  const asked = (await searchParams).day;
  const s = await requirePageStaff(["owner", "desk"]);
  const db = await getDb();
  const [org, sheet] = await Promise.all([orgById(db, s.orgId), daySheet(db, s.orgId, s.staffId, closeDayFrom(asked))]);
  return (
    <StaffShell active="/desk/close" staff={s} gym={org.name} isDemo={org.isDemo}>
      <CloseDay sheet={sheet} name={s.name} />
    </StaffShell>
  );
}
