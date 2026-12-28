"use client";

import { useRouter } from "next/navigation";
import { VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { formatPhone, normalizeIndianPhone } from "@/domain";
import { enterDemo } from "@/lib/demo";

/**
 * The one screen after a phone number is typed on a public page. It repeats what the visitor typed
 * and never says whether the gym knows the number.
 */
export function ShowAtDesk({ message, name, phone, isDemo, deskTab }: { message: string; name?: string; phone: string; isDemo: boolean; deskTab: "members" | "leads" }) {
  const router = useRouter();
  return (
    <VStack gap={4}>
      <Heading level={1}>{message}</Heading>
      <Card padding={5}>
        <VStack gap={1}>
          {name && <Text type="large">{name}</Text>}
          <Text size="2xl" weight="semibold" hasTabularNumbers>
            {formatPhone(normalizeIndianPhone(phone) ?? phone)}
          </Text>
        </VStack>
      </Card>
      <Text color="secondary">The desk finds you by this number and checks you in.</Text>
      {isDemo && (
        <Button label="Demo: open the front desk" variant="primary" size="lg" clickAction={async () => router.push(`${await enterDemo("desk")}?tab=${deskTab}`)} />
      )}
    </VStack>
  );
}
