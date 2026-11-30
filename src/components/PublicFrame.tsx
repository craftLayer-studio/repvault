"use client";

// Mobile-first public page frame, from the Astryx `contact-form` template (centered Section).
import type { ReactNode } from "react";
import { Center } from "@astryxdesign/core/Center";
import { Section } from "@astryxdesign/core/Section";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Badge } from "@astryxdesign/core/Badge";
import { Link } from "@astryxdesign/core/Link";
import { Wordmark } from "./Wordmark";

export function PublicFrame({ gym, isDemo, children }: { gym: string; isDemo: boolean; children: ReactNode }) {
  return (
    <Center role="main" axis="horizontal">
      <VStack hAlign="center" width="100%">
        <Section width="100%" maxWidth={520} padding={4} paddingBlock={6} variant="transparent">
          <VStack gap={5}>
            <HStack gap={2} vAlign="center" hAlign="between">
              <Wordmark label={gym} href={null} />
              {isDemo && <Badge label="Demo" variant="warning" />}
            </HStack>
            {children}
            <Text type="supporting" color="secondary" justify="center">
              Powered by <Link href="/" type="supporting">RepVault</Link> · no app needed
            </Text>
          </VStack>
        </Section>
      </VStack>
    </Center>
  );
}
