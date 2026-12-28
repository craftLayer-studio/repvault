"use client";

import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { List, ListItem } from "@astryxdesign/core/List";

export type SetupStepView = { key: "gym" | "plans" | "members" | "payment"; isDone: boolean };

const STEPS: Record<SetupStepView["key"], { title: string; text: string; href: string; action: string }> = {
  gym: { title: "Your gym", text: "Name, UPI ID, WhatsApp number, and whether you charge GST.", href: "/owner/settings", action: "Fill in" },
  plans: { title: "Your plans", text: "Give your monthly price and we fill in the rest.", href: "/owner/settings", action: "Add plans" },
  members: { title: "Your members", text: "Copy the list from Excel or Google Sheets and paste it.", href: "/owner/import", action: "Import members" },
  payment: { title: "Your first payment", text: "Sell a plan or take a due at the front desk.", href: "/desk", action: "Open front desk" },
};

/** What a new gym still has to do. Hidden once everything is done. */
export function SetupChecklist({ steps }: { steps: SetupStepView[] }) {
  const left = steps.filter((s) => !s.isDone).length;
  if (left === 0) return null;
  return (
    <Card>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <Heading level={2}>Set up your gym</Heading>
          <Text type="supporting" color="secondary">{steps.length - left} of {steps.length} done</Text>
        </HStack>
        <List hasDividers>
          {steps.map((s) => {
            const step = STEPS[s.key];
            return <ListItem key={s.key} label={step.title} description={step.text} endContent={s.isDone ? <Badge label="Done" variant="success" /> : <Button label={step.action} size="sm" href={step.href} />} />;
          })}
        </List>
      </VStack>
    </Card>
  );
}
