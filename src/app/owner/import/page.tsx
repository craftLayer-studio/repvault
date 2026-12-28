import type { Metadata } from "next";
import { ImportApp } from "@/components/ImportApp";
import { StaffShell } from "@/components/StaffShell";
import { getDb } from "@/server/db/client";
import { requirePageStaff } from "@/server/pages";
import { listImports } from "@/server/store/imports";
import { orgById } from "@/server/store/org";
import { listPlans } from "@/server/store/plans";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Import members" };

export default async function ImportPage() {
  const s = await requirePageStaff(["owner"]);
  const db = await getDb();
  const [org, plans, imports] = await Promise.all([orgById(db, s.orgId), listPlans(db, s.orgId), listImports(db, s.orgId)]);
  return (
    <StaffShell active="/owner/settings" staff={s} gym={org.name} isDemo={org.isDemo}>
      <ImportApp plans={plans.map((p) => ({ id: p.id, name: p.name }))} imports={imports} isDemo={org.isDemo} />
    </StaffShell>
  );
}
