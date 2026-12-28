import type { Metadata } from "next";
import { Collections } from "@/components/Collections";
import { StaffShell } from "@/components/StaffShell";
import { reportRange } from "@/lib/report-days";
import { getDb } from "@/server/db/client";
import { requirePageStaff } from "@/server/pages";
import { collections } from "@/server/store/collections";
import { orgById } from "@/server/store/org";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Collections" };

export default async function CollectionsPage({ searchParams }: PageProps<"/owner/collections">) {
  const asked = await searchParams;
  const s = await requirePageStaff(["owner"]);
  const db = await getDb();
  const { from, to, presets } = reportRange(asked);
  const [org, data] = await Promise.all([orgById(db, s.orgId), collections(db, s.orgId, from, to)]);
  return (
    <StaffShell active="/owner/collections" staff={s} gym={org.name} isDemo={org.isDemo}>
      <Collections data={data} from={from} to={to} presets={presets} />
    </StaffShell>
  );
}
