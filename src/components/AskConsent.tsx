"use client";

import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { CONSENT_TEXT } from "@/domain";
import { post } from "@/lib/client";
import type { useAction } from "./useAction";

/** For a member who never said yes or no, such as one from an imported list. Without a yes they get no receipts or reminders. */
export function AskConsent({ customerId, name, run }: { customerId: string; name: string; run: ReturnType<typeof useAction>["run"] }) {
  const [service, setService] = useState(false);
  const [marketing, setMarketing] = useState(false);
  return (
    <Card>
      <VStack gap={3}>
        <Heading level={2}>Ask {name} about WhatsApp messages</Heading>
        <Text color="secondary">{name} has not been asked yet, so no receipt or reminder is prepared for them. Leave a box unticked if they say no.</Text>
        <CheckboxInput label={CONSENT_TEXT.service} value={service} onChange={setService} />
        <CheckboxInput label={CONSENT_TEXT.marketing} value={marketing} onChange={setMarketing} />
        <HStack>
          <Button label="Save their answer" clickAction={async () => void (await run(() => post(`/api/staff/members/${customerId}/consent`, { service, marketing }), "Answer saved. They can change it on their own page."))} />
        </HStack>
      </VStack>
    </Card>
  );
}
