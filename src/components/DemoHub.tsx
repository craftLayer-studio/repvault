"use client";

// Demo hub: pick a role and land on a working screen in one tap. Frame from the Astryx `contact-form`
// template (centered Section); content replaced with a role list over dense tables.
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Center } from "@astryxdesign/core/Center";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Table } from "@astryxdesign/core/Table";
import { formatPhone } from "@/domain";
import { enterDemo, type DemoRole } from "@/lib/demo";
import { Wordmark } from "./Wordmark";

export type DemoHubProps = {
  gym: string;
  city: string;
  checkin: { path: string; qr: string };
  trial: { path: string; qr: string };
  members: { name: string; phone: string; path: string; why: string }[];
  staff: { role: string; name: string; phone: string }[];
};

const supporting = (t: string) => (
  <Text type="supporting" color="secondary">
    {t}
  </Text>
);

export function DemoHub({ gym, city, checkin, trial, members, staff }: DemoHubProps) {
  const router = useRouter();
  const enter = (role: DemoRole) => async () => router.push(await enterDemo(role));
  const firstMember = members[0];
  return (
    <Center role="main" axis="horizontal">
      <VStack width="100%" maxWidth={1040} paddingInline={4} paddingBlock={4} gap={8}>
        <HStack hAlign="between" vAlign="center" gap={3}>
          <Wordmark />
          <Badge label="Demo" variant="warning" />
        </HStack>

        <VStack gap={2}>
          <Heading level={1}>Try RepVault as…</Heading>
          <Text color="secondary" textWrap="pretty">
            {gym} is a fictional gym in {city} with about 45 members, walk-in leads and five weeks of check-ins. Pick a role;
            each one opens a working screen. WhatsApp messages are prepared in an outbox and never sent; UPI payments are simulated.
          </Text>
        </VStack>

        <Card padding={2}>
          <List hasDividers density="spacious">
            <ListItem
              label="The owner"
              description={supporting("Dashboard: renewals due, members going quiet, revenue, reminders, plans, customer data export and erase.")}
              endContent={<Button label="Enter as owner" variant="primary" clickAction={enter("owner")} />}
            />
            <ListItem
              label="The front desk"
              description={supporting("Live attendance, check members in, walk-in leads, sell a plan, take a part-payment, freeze.")}
              endContent={<Button label="Enter as desk" variant="primary" clickAction={enter("desk")} />}
            />
            <ListItem
              label="A trainer"
              description={supporting("Today's PT sessions, mark done or no-show, this month's commission.")}
              endContent={<Button label="Enter as trainer" clickAction={enter("trainer")} />}
            />
            <ListItem
              label="A member at the door"
              description={supporting("Open a member's own page: that links this phone to them. The entrance QR then checks them in with one tap.")}
              endContent={<Button label={firstMember ? `Open ${firstMember.name.split(" ")[0]}'s page` : "Go to the entrance"} href={firstMember?.path ?? checkin.path} />}
            />
            <ListItem
              label="A walk-in"
              description={supporting("Scan the trial QR and ask for a free pass with any 10-digit mobile number. Consent boxes start unticked. The desk then finds the lead and checks them in.")}
              endContent={<Button label="Get a trial pass" href={trial.path} />}
            />
          </List>
        </Card>

        <VStack gap={3}>
          <Heading level={2}>Member pages</Heading>
          <Text color="secondary">Each member has a private page: renew by UPI, book PT, switch messages on or off. Opening it links the phone for one-tap check-in.</Text>
          <Table
            data={members}
            idKey="path"
            columns={[
              { key: "name", header: "Member", renderCell: (m) => <VStack gap={0}><Text type="label">{m.name}</Text><Text type="supporting" color="secondary">{m.why}</Text></VStack> },
              { key: "phone", header: "Phone", renderCell: (m) => <Text hasTabularNumbers>{formatPhone(m.phone)}</Text> },
              { key: "path", header: "", renderCell: (m) => <Button label="Open page" size="sm" href={m.path} /> },
            ]}
          />
        </VStack>

        <Grid columns={{ minWidth: 300, max: 2, repeat: "fit" }} gap={6}>
          <VStack gap={3}>
            <Heading level={2}>Staff sign-in with OTP</Heading>
            <Text color="secondary">The buttons above skip the code. To try the real sign-in, use a number below: the one-time code shows on screen in the demo instead of arriving by SMS.</Text>
            <Table
              data={staff}
              idKey="phone"
              density="compact"
              columns={[
                { key: "role", header: "Role" },
                { key: "name", header: "Name" },
                { key: "phone", header: "Phone", renderCell: (s) => <Text hasTabularNumbers>{formatPhone(s.phone)}</Text> },
              ]}
            />
            <HStack>
              <Button label="Go to staff sign-in" href="/login" />
            </HStack>
          </VStack>
          <VStack gap={3}>
            <Heading level={2}>Scan from your phone</Heading>
            <Grid columns={2} gap={4}>
              {[
                { title: "Entrance: check in", ...checkin },
                { title: "Walk-in: free trial", ...trial },
              ].map((q) => (
                <Card key={q.title} padding={3}>
                  <VStack gap={2} hAlign="center">
                    <Image src={q.qr} alt={`QR code for ${q.title}`} width={140} height={140} unoptimized />
                    <Text type="supporting" justify="center">
                      {q.title}
                    </Text>
                  </VStack>
                </Card>
              ))}
            </Grid>
          </VStack>
        </Grid>
        <Link href="/" type="supporting">
          Back to the RepVault home page
        </Link>
      </VStack>
    </Center>
  );
}
