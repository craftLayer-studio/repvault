"use client";

// Scaffolded from the Astryx `settings` page pattern: grouped Sections with a dense Table.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Selector } from "@astryxdesign/core/Selector";
import { useImperativeAlertDialog } from "@astryxdesign/core/AlertDialog";
import { formatPhone } from "@/domain";
import { post } from "@/lib/client";
import { GymForm, type GymValues } from "./GymForm";
import { PlansPanel, type PlanRow } from "./PlansPanel";
import { SetupChecklist, type SetupStepView } from "./SetupChecklist";
import { useAction } from "./useAction";

export function SettingsApp({
  gym,
  org,
  plans,
  people,
  steps,
}: {
  gym: GymValues;
  org: { isDemo: boolean; hasGst: boolean; checkinUrl: string; trialUrl: string };
  plans: PlanRow[];
  steps: SetupStepView[];
  people: { id: string; name: string; phone: string }[];
}) {
  const router = useRouter();
  const { notice, run } = useAction();
  const alert = useImperativeAlertDialog();
  const [personId, setPersonId] = useState<string | null>(null);
  const person = people.find((p) => p.id === personId);

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={1}>Settings</Heading>
        <Text color="secondary">Your gym, plans, member list, QR codes and data-protection tools.</Text>
      </VStack>
      <SetupChecklist steps={steps} />
      <GymForm gym={gym} isDemo={org.isDemo} />
      <PlansPanel plans={plans} hasGst={org.hasGst} />

      <Grid columns={{ minWidth: 300, max: 2, repeat: "fit" }} gap={4}>
        <Card>
          <VStack gap={3}>
            <Heading level={2}>Member list</Heading>
            <Text color="secondary">Bring your members in from Excel or Google Sheets. Nobody gets a message when you do.</Text>
            <HStack gap={2}>
              <Button label="Import members" variant="primary" href="/owner/import" />
            </HStack>
          </VStack>
        </Card>
        <Card>
          <VStack gap={3}>
            <Heading level={2}>QR codes</Heading>
            <Text color="secondary">Print the sheet and stick it at the entrance: one code for member check-in, one for walk-in trials. The links contain random tokens that cannot be guessed.</Text>
            <Text type="code">{org.checkinUrl}</Text>
            <Text type="code">{org.trialUrl}</Text>
            <HStack gap={2}>
              <Button label="Open printable QR sheet" variant="primary" href="/owner/qr" />
            </HStack>
          </VStack>
        </Card>
      </Grid>

      <VStack gap={3}>
        <Heading level={2}>Data protection (DPDP)</Heading>
        <Text color="secondary">When a member or lead asks, export everything held about them, or erase their personal data. Invoices stay for tax records but lose the name and phone.</Text>
        {notice && <Banner status={notice.status} title={notice.text} />}
        <HStack gap={2} wrap="wrap" vAlign="end">
          <Selector label="Person" options={people.map((p) => ({ value: p.id, label: `${p.name} · ${formatPhone(p.phone)}` }))} value={personId ?? undefined} onChange={setPersonId} hasSearch width={360} placeholder="Search a member or lead" />
          <Button label="Export data" isDisabled={!person} href={person ? `/api/owner/customers/${person.id}/export` : undefined} />
          <Button
            label="Erase personal data"
            variant="destructive"
            isDisabled={!person}
            onClick={() => {
              if (!person) return;
              alert.show({
                title: `Erase ${person.name}?`,
                description: "Name, phone and message text are removed and consents withdrawn. This cannot be undone.",
                actionLabel: "Erase",
                onAction: async () => {
                  await run(() => post(`/api/owner/customers/${person.id}/erase`), `${person.name}'s personal data erased`);
                  setPersonId(null);
                  alert.hide();
                },
              });
            }}
          />
        </HStack>
      </VStack>

      {org.isDemo && (
        <VStack gap={3}>
          <Heading level={2}>Demo</Heading>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button
              label="Reset demo data"
              variant="destructive"
              onClick={() =>
                alert.show({
                  title: "Reset the demo gym?",
                  description: "All demo data is wiped and regenerated. You will be signed out.",
                  actionLabel: "Reset",
                  onAction: async () => {
                    await post("/api/demo/reset");
                    alert.hide();
                    router.push("/demo");
                  },
                })
              }
            />
            <Text type="supporting" color="secondary">Regenerates members, check-ins and leads relative to today.</Text>
          </HStack>
        </VStack>
      )}
      {alert.element}
    </VStack>
  );
}
