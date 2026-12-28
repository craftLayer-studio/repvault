import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { chargesGst, planLengthText, planPrice } from "@/domain";
import { SettingsApp } from "@/components/SettingsApp";
import { StaffShell } from "@/components/StaffShell";
import { appUrl } from "@/server/config";
import { getDb } from "@/server/db/client";
import { customers } from "@/server/db/schema";
import { requirePageStaff } from "@/server/pages";
import { orgById } from "@/server/store/org";
import { listPlans } from "@/server/store/plans";
import { setupSteps } from "@/server/store/setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const s = await requirePageStaff(["owner"]);
  const db = await getDb();
  const [org, plans, people] = await Promise.all([
    orgById(db, s.orgId),
    listPlans(db, s.orgId, true),
    db.select({ id: customers.id, name: customers.name, phone: customers.phone }).from(customers).where(eq(customers.orgId, s.orgId)).orderBy(asc(customers.name)),
  ]);
  const steps = await setupSteps(db, org);
  return (
    <StaffShell active="/owner/settings" staff={s} gym={org.name} isDemo={org.isDemo}>
      <SettingsApp
        gym={{ name: org.name, city: org.city, address: org.address, upiVpa: org.upiVpa, whatsapp: org.whatsapp, gstRegistered: org.gstRegistered, gstin: org.gstin, receiptPrefix: org.receiptPrefix, deskDiscountBp: org.deskDiscountBp, serviceCode: org.serviceCode }}
        org={{ isDemo: org.isDemo, hasGst: chargesGst(org), checkinUrl: `${appUrl()}/c/${org.checkinToken}`, trialUrl: `${appUrl()}/t/${org.trialToken}` }}
        steps={steps}
        plans={plans.map((p) => {
          const { gst, total } = planPrice(org, p);
          return { id: p.id, name: p.name, length: planLengthText(p), durationMonths: p.durationMonths, durationDays: p.durationDays, totalPaise: total, gstPaise: gst, gstBp: p.gstBp, admissionPaise: p.admissionPaise, active: p.active };
        })}
        people={people.filter((p) => !p.phone.startsWith("erased:"))}
      />
    </StaffShell>
  );
}
