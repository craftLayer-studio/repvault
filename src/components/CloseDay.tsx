"use client";

import { useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useImperativeAlertDialog } from "@astryxdesign/core/AlertDialog";
import { differenceText, expectedCash, formatDateIST, formatINR, formatTimeIST, istDateKey, PAYMENT_MODE_LABEL } from "@/domain";
import { post } from "@/lib/client";
import { BankTicks, type MoneyLineView } from "./BankTicks";
import { useAction } from "./useAction";

export type DaySheetView = {
  /** IST midnight. */
  day: number;
  isToday: boolean;
  close: { openingPaise: number; expectedPaise: number; countedPaise: number; handedOverPaise: number; differencePaise: number; note: string | null; closedAt: number } | null;
  openingPaise: number;
  /** What this person counted at their last close. */
  lastCountPaise: number | null;
  takenPaise: number;
  refundedPaise: number;
  lines: MoneyLineView[];
  toMatch: MoneyLineView[];
  forgottenDays: number[];
};

const closeHref = (day: number) => `/desk/close?day=${istDateKey(day)}`;
const paise = (rupees: number | null) => Math.round((rupees || 0) * 100);

function CashForm({ sheet, run }: { sheet: DaySheetView; run: ReturnType<typeof useAction>["run"] }) {
  const alert = useImperativeAlertDialog();
  const [opening, setOpening] = useState<number | null>(sheet.openingPaise / 100);
  const [handedOver, setHandedOver] = useState<number | null>(0);
  const [counted, setCounted] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const money = { openingPaise: paise(opening), handedOverPaise: paise(handedOver) };
  const expected = expectedCash({ ...money, takenPaise: sheet.takenPaise, refundedPaise: sheet.refundedPaise });
  const hasCount = counted !== null && !Number.isNaN(counted);
  const difference = paise(counted) - expected;
  const isOtherStart = sheet.lastCountPaise !== null && sheet.lastCountPaise !== money.openingPaise;

  const ask = () =>
    alert.show({
      title: `Close ${formatDateIST(sheet.day)} with ${formatINR(paise(counted))} in the drawer?`,
      description: `There should be ${formatINR(expected)}. ${differenceText(difference)}. After this you cannot enter money for this day unless the owner reopens it.`,
      actionLabel: "Close the day",
      actionVariant: "primary",
      onAction: async () => {
        await run(() => post("/api/staff/day", { day: istDateKey(sheet.day), ...money, countedPaise: paise(counted), note, shownExpectedPaise: expected }), `${formatDateIST(sheet.day)} closed. ${differenceText(difference)}.`);
        alert.hide();
      },
    });

  return (
    <Card>
      <VStack gap={4}>
        <Heading level={2}>Your cash</Heading>
        <NumberInput label="Cash you started with" description={sheet.lastCountPaise === null ? "What was in the drawer before the first payment." : `You counted ${formatINR(sheet.lastCountPaise)} at your last close.`} units="₹" value={opening} onChange={setOpening} min={0} />
        <MetadataList>
          <MetadataListItem label="Cash taken">{formatINR(sheet.takenPaise)}</MetadataListItem>
          <MetadataListItem label="Cash given back">{formatINR(sheet.refundedPaise)}</MetadataListItem>
        </MetadataList>
        <NumberInput label="Cash handed to the owner" description="0 if you handed over nothing." units="₹" value={handedOver} onChange={setHandedOver} min={0} />
        <NumberInput label="Cash in the drawer now" description="Count it after you handed over the owner's part." units="₹" value={counted} onChange={setCounted} min={0} isRequired />
        <MetadataList>
          <MetadataListItem label="Should be in the drawer">
            <Text weight="semibold" hasTabularNumbers>{formatINR(expected)}</Text>
          </MetadataListItem>
          {hasCount && (
            <MetadataListItem label="Difference">
              <Text weight="semibold" color={difference === 0 ? "primary" : "accent"} hasTabularNumbers>{differenceText(difference)}</Text>
            </MetadataListItem>
          )}
        </MetadataList>
        {isOtherStart ? (
          <TextInput label="Why did you start with another amount?" description={`The last count was ${formatINR(sheet.lastCountPaise!)}. The owner sees both amounts and your note.`} value={note} onChange={setNote} isRequired />
        ) : (
          hasCount && difference !== 0 && <TextInput label="What happened?" description="The difference is saved as it is. A note helps the owner." value={note} onChange={setNote} isOptional />
        )}
        <HStack>
          <Button label="Close my day" variant="primary" isDisabled={!hasCount || (isOtherStart && !note.trim())} onClick={ask} />
        </HStack>
      </VStack>
      {alert.element}
    </Card>
  );
}

function ClosedDay({ close }: { close: NonNullable<DaySheetView["close"]> }) {
  return (
    <Card>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <Heading level={2}>{`Closed at ${formatTimeIST(close.closedAt)}`}</Heading>
          <Badge label={differenceText(close.differencePaise)} variant={close.differencePaise === 0 ? "success" : "warning"} />
        </HStack>
        <MetadataList>
          <MetadataListItem label="Started with">{formatINR(close.openingPaise)}</MetadataListItem>
          <MetadataListItem label="Handed to the owner">{formatINR(close.handedOverPaise)}</MetadataListItem>
          <MetadataListItem label="Should be in the drawer">{formatINR(close.expectedPaise)}</MetadataListItem>
          <MetadataListItem label="Counted">{formatINR(close.countedPaise)}</MetadataListItem>
          {close.note && <MetadataListItem label="Note">{close.note}</MetadataListItem>}
        </MetadataList>
        <Text color="secondary">Is something wrong? Ask the owner to reopen this day under Collections.</Text>
      </VStack>
    </Card>
  );
}

/** One person's day: count the cash, tick the bank lines, close. */
export function CloseDay({ sheet, name }: { sheet: DaySheetView; name: string }) {
  const { notice, run } = useAction();
  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={1}>{sheet.isToday ? "Close my day" : `Close ${formatDateIST(sheet.day)}`}</Heading>
        <Text color="secondary">{`${name}, ${formatDateIST(sheet.day)}. Only the money you took yourself is counted here.`}</Text>
      </VStack>
      {notice && <Banner status={notice.status} title={notice.text} />}
      {!sheet.isToday && (
        <HStack>
          <Button label="Go to today" size="sm" variant="ghost" href="/desk/close" />
        </HStack>
      )}
      {sheet.isToday && sheet.forgottenDays.length > 0 && (
        <Banner
          status="warning"
          title={`Not closed yet: ${sheet.forgottenDays.map(formatDateIST).join(", ")}`}
          description="Close the earlier day first, so today starts with the right cash."
          endContent={<Button label={`Close ${formatDateIST(sheet.forgottenDays[0])}`} size="sm" href={closeHref(sheet.forgottenDays[0])} />}
        />
      )}
      {sheet.close ? <ClosedDay close={sheet.close} /> : <CashForm key={`${sheet.day}-${sheet.openingPaise}`} sheet={sheet} run={run} />}
      <BankTicks lines={sheet.toMatch} run={run} />
      <VStack gap={2}>
        <Heading level={2}>Your entries</Heading>
        {sheet.lines.length === 0 ? (
          <EmptyState title="No payment on this day" description="Payments you take at the front desk show here." isCompact />
        ) : (
          <>
            <Text color="secondary">{sheet.isToday && !sheet.close ? "Is one of them wrong? Open the member and cancel the payment there. You can do that until midnight." : "Is one of them wrong? The owner can cancel it on the member's page."}</Text>
            <List hasDividers density="compact" edge="flush">
              {sheet.lines.map((l) => (
                <ListItem
                  key={l.id}
                  label={<Link href={`/desk/members/${l.customerId}`}>{l.customerName}</Link>}
                  description={`${formatINR(l.amountPaise)} by ${PAYMENT_MODE_LABEL[l.mode]} · ${formatTimeIST(l.paidAt)} · ${l.number}`}
                  endContent={l.isCancelled ? <Badge label="Cancelled" variant="error" /> : undefined}
                />
              ))}
            </List>
          </>
        )}
      </VStack>
    </VStack>
  );
}
