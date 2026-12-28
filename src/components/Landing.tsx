"use client";

// Landing (Persuade). Frame from the Astryx `centered-hero` template; content and composition replaced.
// The hero proves the product with the demo gym's own data: two members' punch cards, one flagged.
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Theme } from "@astryxdesign/core/theme";
import { Section } from "@astryxdesign/core/Section";
import { Center } from "@astryxdesign/core/Center";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Table } from "@astryxdesign/core/Table";
import { Divider } from "@astryxdesign/core/Divider";
import { rtlStyles } from "@astryxdesign/core/utils";
import { ArrowRightIcon } from "@heroicons/react/20/solid";
import { defaultThemeSlug, themes } from "@/astryx-themes";
import type { DemoCard } from "@/server/store/demo";
import { enterDemo, type DemoRole } from "@/lib/demo";
import { PunchCard } from "./PunchCard";
import { Wordmark } from "./Wordmark";

export type LandingProps = {
  demo: {
    gym: string;
    city: string;
    checkin: { path: string; qr: string };
    trial: { path: string; qr: string };
    showcase: DemoCard[];
    today: { expiring: number; atRisk: number; openLeads: number };
  } | null;
};

const PRICING = [
  { id: "starter", plan: "Starter", members: "Up to 150", price: "₹999/mo ($11) · ₹9,999/yr" },
  { id: "growth", plan: "Growth", members: "Up to 500", price: "₹1,999/mo ($23) · ₹19,999/yr" },
  { id: "pro", plan: "Pro", members: "Unlimited, 2 branches", price: "₹3,499/mo ($40) · ₹34,999/yr" },
];

const arrow = <Icon icon={ArrowRightIcon} size="sm" color="inherit" xstyle={rtlStyles.mirror} />;

export default function Landing({ demo }: LandingProps) {
  const router = useRouter();
  const go = (role: DemoRole) => async () => router.push(await enterDemo(role));

  return (
    <VStack role="main" width="100%">
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <Section variant="section" padding={0} width="100%">
          <Center axis="horizontal">
            <VStack width="100%" maxWidth={1200} paddingInline={4} paddingBlock={4} gap={10}>
              <HStack hAlign="between" vAlign="center" gap={3}>
                <Wordmark />
                <HStack gap={2} vAlign="center">
                  <Button label="Staff sign in" variant="ghost" size="sm" href="/login" />
                  <Button label="Try the demo" variant="primary" size="sm" href="/demo" />
                </HStack>
              </HStack>

              <Grid columns={{ minWidth: 320, max: 2, repeat: "fit" }} gap={10} align="center">
                <VStack gap={6}>
                  <Heading level={1} type="display-1" textWrap="balance">
                    Scan in. Show up. Renew on time.
                  </Heading>
                  <Text type="large" color="secondary" textWrap="pretty">
                    RepVault runs the front door of an Indian gym. Members check in with a QR scan, walk-ins claim a free
                    trial, renewals go out on WhatsApp with a UPI link, and every morning you see who is about to quit.
                  </Text>
                  <HStack gap={3} wrap="wrap">
                    <Button label="Try the demo" variant="primary" size="lg" href="/demo" endContent={arrow} />
                    <Button label="Open the owner dashboard" variant="secondary" size="lg" clickAction={go("owner")} />
                  </HStack>
                  <Text type="supporting" color="secondary">
                    No sign-up. {demo ? `${demo.gym} is a fictional gym in ${demo.city}` : "The demo is a fictional gym"} with sample
                    members; WhatsApp and UPI are simulated.
                  </Text>
                </VStack>

                {demo && demo.showcase.length > 0 && (
                  <Card padding={6}>
                    <VStack gap={5}>
                      <VStack gap={1}>
                        <Heading level={2} accessibilityLevel={2}>
                          Two members, last four weeks
                        </Heading>
                        <Text type="supporting" color="secondary">
                          Every square is a day; orange means they scanned in. Live data from {demo.gym}.
                        </Text>
                      </VStack>
                      <Grid columns={{ minWidth: 130, max: 2, repeat: "fit" }} gap={5}>
                        {demo.showcase.map((c) => (
                          <VStack key={c.path} gap={3}>
                            <VStack gap={0}>
                              <Text type="label">{c.firstName}</Text>
                              <Text type="supporting" color="secondary">
                                {c.planName} plan
                              </Text>
                            </VStack>
                            <PunchCard days={c.days} maxWidth={220} />
                            <Text type="supporting" color={c === demo.showcase[0] ? "secondary" : "accent"} weight="semibold">
                              {c.note}
                            </Text>
                          </VStack>
                        ))}
                      </Grid>
                      <Text type="supporting" color="secondary">
                        RepVault flags the second card the morning the pattern breaks, before the membership lapses.
                      </Text>
                    </VStack>
                  </Card>
                )}
              </Grid>
              <Divider />
            </VStack>
          </Center>
        </Section>
      </Theme>

      <Center axis="horizontal">
        <VStack width="100%" maxWidth={1200} paddingInline={4} paddingBlock={10} gap={10}>
          {demo && (
            <Grid columns={{ minWidth: 300, max: 2, repeat: "fit" }} gap={8} align="center">
              <VStack gap={3}>
                <Heading level={2}>Two QR codes at the door. That is the whole install.</Heading>
                <Text color="secondary" textWrap="pretty">
                  Members scan the left one to check in: one tap, once they have opened their own page on that phone. Walk-ins
                  scan the right one for a free trial pass, and their number lands in your lead list with their WhatsApp
                  consent. No app, no fingerprint scanner, no biometric data.
                </Text>
                <Text type="supporting" color="secondary">
                  These are the demo gym&apos;s real codes. Scan one with your phone camera, or open it here.
                </Text>
              </VStack>
              <Grid columns={2} gap={4}>
                {[
                  { title: "Members", body: "Scan to check in", ...demo.checkin },
                  { title: "Walk-ins", body: "Scan for a free trial", ...demo.trial },
                ].map((q) => (
                  <Card key={q.title} padding={4}>
                    <VStack gap={3} hAlign="center">
                      <Image src={q.qr} alt={`QR code: ${q.title.toLowerCase()}, ${q.body.toLowerCase()}`} width={160} height={160} unoptimized />
                      <VStack gap={0} hAlign="center">
                        <Text type="label">{q.title}</Text>
                        <Text type="supporting" color="secondary" justify="center">
                          {q.body}
                        </Text>
                      </VStack>
                      <Link href={q.path} type="supporting">
                        Open on this device
                      </Link>
                    </VStack>
                  </Card>
                ))}
              </Grid>
            </Grid>
          )}

          <Divider />

          <Grid columns={{ minWidth: 300, max: 2, repeat: "fit" }} gap={8}>
            <VStack gap={3}>
              <Heading level={2}>Your 7 am list</Heading>
              <Text color="secondary" textWrap="pretty">
                The owner dashboard opens on three jobs, not thirty charts: who to renew, who to rescue and which walk-ins to
                call. Reminders to members go once each, only to people who opted in.
              </Text>
              <HStack>
                <Button label="See it with demo data" variant="primary" clickAction={go("owner")} endContent={arrow} />
              </HStack>
            </VStack>
            <List hasDividers density="spacious">
              <ListItem
                label={demo ? `Renew: ${demo.today.expiring} memberships end this week` : "Renew: memberships ending this week"}
                description={<Text type="supporting" color="secondary">WhatsApp reminders at 7, 3 and 0 days before expiry, and after, each with a UPI payment link.</Text>}
              />
              <ListItem
                label={demo ? `Rescue: ${demo.today.atRisk} members going quiet` : "Rescue: members going quiet"}
                description={<Text type="supporting" color="secondary">Seven days absent, visits halved, or a slow first month. Nudge on WhatsApp or call in one tap.</Text>}
              />
              <ListItem
                label={demo ? `Call: ${demo.today.openLeads} walk-ins took a trial` : "Call: walk-ins who took a trial"}
                description={<Text type="supporting" color="secondary">Every trial pass is a lead with a phone number. Sell a plan from the front desk when they come back.</Text>}
              />
              <ListItem label="Book: personal training" description={<Text type="supporting" color="secondary">Members pick a trainer&apos;s free slot from their phone; commission is worked out from sessions done.</Text>} />
            </List>
          </Grid>

          <Divider />

          <VStack gap={4}>
            <Heading level={2}>Flat monthly price, by members</Heading>
            <Table
              data={PRICING}
              idKey="id"
              columns={[
                { key: "plan", header: "Plan" },
                { key: "members", header: "Members" },
                { key: "price", header: "Price" },
              ]}
            />
            <Text type="supporting" color="secondary">
              Planned pricing, excluding 18% GST on the software fee. USD at ₹88. RepVault is in MVP.
            </Text>
          </VStack>

          <Divider />
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <Wordmark />
            <Text type="supporting" color="secondary">
              A <Link href="https://craftlayer.store" type="supporting">CraftLayer</Link> product ·{" "}
              <Link href="mailto:repvault@craftlayer.store" type="supporting">repvault@craftlayer.store</Link> · Licensing:{" "}
              <Link href="mailto:licensing@craftlayer.store" type="supporting">licensing@craftlayer.store</Link>
            </Text>
          </HStack>
        </VStack>
      </Center>
    </VStack>
  );
}
