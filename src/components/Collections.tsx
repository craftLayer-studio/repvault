"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Table } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { bonusText, differenceText, formatDateIST, formatDateTimeIST, formatINR, istDateKey, PAYMENT_MODE_LABEL, PAYMENT_MODES, type MoneyRow, type PaymentMode, type StaffMoneyRow } from "@/domain";
import { post } from "@/lib/client";
import { BankTicks, type MoneyLineView } from "./BankTicks";
import { DayInput } from "./DayInput";
import { ReasonPanel } from "./PayPanel";
import { useAction } from "./useAction";

type CloseLine = { id: string; staffName: string; day: number; openingPaise: number; expectedPaise: number; countedPaise: number; handedOverPaise: number; differencePaise: number; note: string | null; closedAt: number; reopenedAt: number | null };
type ChangeLine = { id: string; at: number; label: string; amountPaise: number | null; reason: string | null; staffName: string | null; customer: { id: string; name: string } | null };

export type CollectionsData = {
  total: MoneyRow;
  byMode: (MoneyRow & { mode: PaymentMode })[];
  byStaff: (StaffMoneyRow & { name: string })[];
  closes: CloseLine[];
  changes: ChangeLine[];
  unmatched: MoneyLineView[];
};

const href = (from: number, to: number) => `/owner/collections?from=${istDateKey(from)}&to=${istDateKey(to)}`;

/** What one person took and gave away, in short lines. */
function staffDetails(s: StaffMoneyRow): string[] {
  const free = bonusText(s);
  return [
    PAYMENT_MODES.filter((m) => s.byMode[m] > 0).map((m) => `${PAYMENT_MODE_LABEL[m]} ${formatINR(s.byMode[m])}`).join(" · "),
    [
      s.refundedPaise > 0 && `Given back ${formatINR(s.refundedPaise)}`,
      s.cancelledPaise > 0 && `Cancelled ${formatINR(s.cancelledPaise)}`,
      s.discountPaise > 0 && `Discounts ${formatINR(s.discountPaise)}`,
      free,
    ].filter(Boolean).join(" · "),
  ].filter(Boolean);
}

/** The owner's money report: who took what, whether the cash matched, and what was changed. */
export function Collections({ data, from, to, presets }: { data: CollectionsData; from: number; to: number; presets: { label: string; from: number; to: number }[] }) {
  const router = useRouter();
  const { notice, run } = useAction();
  const [reopening, setReopening] = useState<CloseLine | null>(null);
  const { total } = data;
  const isOneDay = from === to;

  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={1}>Collections</Heading>
        <Text color="secondary">{isOneDay ? formatDateIST(from) : `${formatDateIST(from)} to ${formatDateIST(to)}`}</Text>
      </VStack>
      <HStack gap={2} wrap="wrap">
        {presets.map((p) => (
          <Button key={p.label} label={p.label} size="sm" variant={p.from === from && p.to === to ? "primary" : "secondary"} href={href(p.from, p.to)} />
        ))}
      </HStack>
      <Grid columns={{ minWidth: 160, max: 2, repeat: "fit" }} gap={3}>
        <DayInput label="From" value={from} onChange={(k) => k && router.push(`/owner/collections?from=${k}&to=${istDateKey(to)}`)} />
        <DayInput label="To" value={to} onChange={(k) => k && router.push(`/owner/collections?from=${istDateKey(from)}&to=${k}`)} />
      </Grid>
      {notice && <Banner status={notice.status} title={notice.text} />}

      <Card>
        <MetadataList>
          <MetadataListItem label="Collected">{formatINR(total.collectedPaise)}</MetadataListItem>
          <MetadataListItem label="Given back">{formatINR(total.refundedPaise)}</MetadataListItem>
          <MetadataListItem label="Left after refunds">
            <Text weight="semibold" hasTabularNumbers>{formatINR(total.collectedPaise - total.refundedPaise)}</Text>
          </MetadataListItem>
          <MetadataListItem label="Cancelled, not counted">{formatINR(total.cancelledPaise)}</MetadataListItem>
        </MetadataList>
      </Card>

      <VStack gap={2}>
        <Heading level={2}>By person</Heading>
        {data.byStaff.length === 0 ? (
          <EmptyState title="No money taken" description="Payments your staff record on these days show here." isCompact />
        ) : (
          <List hasDividers density="compact" edge="flush">
            {data.byStaff.map((s) => (
              <ListItem
                key={s.staffId ?? "none"}
                label={s.name}
                description={
                  <VStack gap={1}>
                    {staffDetails(s).map((line) => <Text key={line} type="supporting" color="secondary" hasTabularNumbers>{line}</Text>)}
                    {s.differencePaise !== 0 && <Text type="supporting" color="accent" weight="semibold" hasTabularNumbers>{`Cash ${differenceText(s.differencePaise)}`}</Text>}
                  </VStack>
                }
                endContent={<Text weight="semibold" hasTabularNumbers>{formatINR(s.collectedPaise)}</Text>}
              />
            ))}
          </List>
        )}
      </VStack>

      <VStack gap={2}>
        <Heading level={2}>By way of paying</Heading>
        <Table
          data={data.byMode}
          idKey="mode"
          density="compact"
          columns={[
            { key: "mode", header: "Paid by", renderCell: (m) => PAYMENT_MODE_LABEL[m.mode] },
            { key: "collectedPaise", header: "Collected", renderCell: (m) => formatINR(m.collectedPaise) },
            { key: "refundedPaise", header: "Given back", renderCell: (m) => formatINR(m.refundedPaise) },
          ]}
        />
      </VStack>

      <VStack gap={2}>
        <Heading level={2}>Cash counts</Heading>
        {reopening && (
          <ReasonPanel
            key={reopening.id}
            title={`Reopen ${formatDateIST(reopening.day)} for ${reopening.staffName}?`}
            text={`The count of ${formatINR(reopening.countedPaise)} stays saved. ${reopening.staffName} can enter money for that day again and has to close it once more.`}
            actionLabel="Reopen the day"
            placeholder="For example: one cash sale was missing"
            onCancel={() => setReopening(null)}
            onSubmit={async (reason) => (await run(() => post(`/api/owner/day/${reopening.id}/reopen`, { reason }), `${formatDateIST(reopening.day)} is open again for ${reopening.staffName}`)) && setReopening(null)}
          />
        )}
        {data.closes.length === 0 ? (
          <EmptyState title="Nobody closed these days" description="Ask your desk staff to tap Close day before they go home. Then you see here if the cash matched." isCompact />
        ) : (
          <List hasDividers density="compact" edge="flush">
            {data.closes.map((c) => (
              <ListItem
                key={c.id}
                label={`${c.staffName}, ${formatDateIST(c.day)}`}
                description={
                  <VStack gap={1}>
                    <Text type="supporting" color="secondary" hasTabularNumbers>{`Started with ${formatINR(c.openingPaise)}, handed over ${formatINR(c.handedOverPaise)}. Should be ${formatINR(c.expectedPaise)}, counted ${formatINR(c.countedPaise)}.`}</Text>
                    {c.note && <Text type="supporting" color="secondary">{`Note: ${c.note}`}</Text>}
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Badge label={differenceText(c.differencePaise)} variant={c.differencePaise === 0 ? "success" : "warning"} />
                      {c.reopenedAt === null ? <Button label="Reopen" size="sm" variant="ghost" onClick={() => setReopening(c)} /> : <Text type="supporting" color="secondary">{`Reopened ${formatDateTimeIST(c.reopenedAt)}`}</Text>}
                    </HStack>
                  </VStack>
                }
              />
            ))}
          </List>
        )}
      </VStack>

      <BankTicks lines={data.unmatched} run={run} />

      <VStack gap={2}>
        <Heading level={2}>What was changed</Heading>
        {data.changes.length === 0 ? (
          <EmptyState title="Nothing was changed" description="Cancelled payments, refunds, write-offs, big discounts and reopened days are listed here, with who did it and why." isCompact />
        ) : (
          <List hasDividers density="compact" edge="flush">
            {data.changes.map((c) => (
              <ListItem
                key={c.id}
                label={`${c.label}${c.amountPaise === null ? "" : `: ${formatINR(c.amountPaise)}`}`}
                description={`${formatDateTimeIST(c.at)}${c.staffName ? ` · ${c.staffName}` : ""}${c.reason ? ` · ${c.reason}` : ""}`}
                endContent={c.customer ? <Link href={`/desk/members/${c.customer.id}`}>{c.customer.name}</Link> : undefined}
              />
            ))}
          </List>
        )}
      </VStack>
    </VStack>
  );
}
