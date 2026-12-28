"use client";

import { useState } from "react";
import { VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { List, ListItem } from "@astryxdesign/core/List";
import { formatDateIST, formatINR, type AttendanceDay, type MembershipStatus } from "@/domain";
import { PunchCard } from "./PunchCard";
import { post } from "@/lib/client";
import { PublicFrame } from "./PublicFrame";
import { ShowAtDesk } from "./ShowAtDesk";

type Result =
  | { result: "checked_in" | "already"; kind: "member"; firstName: string; status: MembershipStatus; daysToExpiry: number; planName: string; duesPaise: number; memberUrl: string; card: AttendanceDay[] }
  | { result: "checked_in" | "already"; kind: "trial"; firstName: string; trialCode: string; card: AttendanceDay[] }
  | { result: "expired"; firstName: string; planName: string | null; endAt: number | null; memberUrl: string }
  | { result: "frozen"; firstName: string; planName: string; backOn: number }
  | { result: "show_at_desk"; message: string };

const path = (url: string) => new URL(url).pathname;

export function CheckInApp(props: { gym: string; isDemo: boolean; token: string; trialPath: string; linkedName: string | null; demoMembers: { label: string; path: string }[] }) {
  const [phone, setPhone] = useState("");
  const [linkedName, setLinkedName] = useState(props.linkedName);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function checkIn(useDevice: boolean) {
    setError(null);
    try {
      setResult(await post<Result>("/api/public/checkin", useDevice ? { token: props.token, useDevice: true } : { token: props.token, phone }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (result) {
    return (
      <PublicFrame gym={props.gym} isDemo={props.isDemo}>
        {result.result === "show_at_desk" ? <ShowAtDesk message={result.message} phone={phone} isDemo={props.isDemo} deskTab="members" /> : <ResultView r={result} />}
        <Button label="Done" variant="ghost" onClick={() => setResult(null)} />
      </PublicFrame>
    );
  }

  return (
    <PublicFrame gym={props.gym} isDemo={props.isDemo}>
      <VStack gap={2}>
        <Heading level={1}>Check in</Heading>
        <Text color="secondary">Scan, tap, train. Your visit is logged for your streak and the gym&apos;s attendance.</Text>
      </VStack>
      {error && <Banner status="error" title={error} />}
      {linkedName ? (
        <VStack gap={3}>
          <Button label={`Check in as ${linkedName}`} variant="primary" size="lg" width="100%" clickAction={() => checkIn(true)} />
          <Button label="Not you? Use another number" variant="ghost" onClick={() => setLinkedName(null)} />
        </VStack>
      ) : (
        <VStack gap={3}>
          <TextInput label="Mobile number" description="The number you gave at the desk" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={setPhone} onEnter={() => void checkIn(false)} size="lg" />
          <Button label="Continue" variant="primary" size="lg" width="100%" clickAction={() => checkIn(false)} />
          <Text type="supporting" color="secondary">
            Want one-tap check-in? Open your own member page once on this phone. The desk can give you the link.
          </Text>
          {props.demoMembers.length > 0 && (
            <Card padding={3} variant="muted">
              <List density="compact" edge="flush" header={<Text type="label">Demo: open a member&apos;s page to link this phone as theirs</Text>}>
                {props.demoMembers.map((d) => (
                  <ListItem key={d.path} label={d.label} endContent={<Button label="Open page" size="sm" href={d.path} />} />
                ))}
              </List>
            </Card>
          )}
        </VStack>
      )}
      <Button label="New here? Get a free trial pass" variant="secondary" href={props.trialPath} />
    </PublicFrame>
  );
}

function ResultView({ r }: { r: Exclude<Result, { result: "show_at_desk" }> }) {
  if (r.result === "frozen") {
    return (
      <Banner
        status="error"
        title={`Hi ${r.firstName}, your ${r.planName} membership is frozen`}
        description={`You can check in again from ${formatDateIST(r.backOn)}. The frozen days are added to your end date.`}
      />
    );
  }
  if (r.result === "expired") {
    return (
      <VStack gap={3}>
        <Banner
          status="error"
          title={`Hi ${r.firstName}, your ${r.planName ? `${r.planName} membership` : "pass"} has ended`}
          description={r.endAt ? `It ended on ${formatDateIST(r.endAt)}. Renew in a minute by UPI and you are in.` : "Ask at the desk about plans."}
        />
        <Button label="Renew now" variant="primary" size="lg" href={path(r.memberUrl)} />
      </VStack>
    );
  }
  const stamp = (
    <Card padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={1} type="display-2">
            {r.result === "already" ? "Already in" : "Checked in"}
          </Heading>
          <Text type="large">{r.result === "already" ? `You scanned in earlier today, ${r.firstName}. Have a good session.` : `Welcome, ${r.firstName}. Today is stamped.`}</Text>
        </VStack>
        {r.card.length > 0 && <PunchCard days={r.card} maxWidth={260} />}
      </VStack>
    </Card>
  );
  if (r.kind === "trial") {
    return (
      <VStack gap={3}>
        {stamp}
        <Banner status="success" title={`Free trial pass ${r.trialCode}`} description="Enjoy your session and say hi at the desk." />
      </VStack>
    );
  }
  return (
    <VStack gap={3}>
      {stamp}
      <Card>
        <MetadataList>
          <MetadataListItem label="Plan">{r.planName}</MetadataListItem>
          <MetadataListItem label="Valid for">{r.daysToExpiry === 0 ? "Last day today" : `${r.daysToExpiry} more days`}</MetadataListItem>
        </MetadataList>
      </Card>
      {r.daysToExpiry <= 7 && (
        <Banner status="warning" title="Your membership ends soon" description="Renew early and keep your streak. Extra days carry over." endContent={<Button label="Renew" size="sm" href={path(r.memberUrl)} />} />
      )}
      {r.duesPaise > 0 && (
        <Banner status="warning" title={`${formatINR(r.duesPaise)} pending`} description="Clear your balance by UPI." endContent={<Button label="Pay" size="sm" href={path(r.memberUrl)} />} />
      )}
    </VStack>
  );
}
