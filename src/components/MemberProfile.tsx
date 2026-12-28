"use client";

import { useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { formatDateIST, formatDateTimeIST, formatINR, formatPhone, PAYMENT_MODE_LABEL, type MembershipStatus, type PaymentMode } from "@/domain";
import { AskConsent } from "./AskConsent";
import { STATUS_BADGE } from "./MemberPage";
import { MoneyPanel, PaperNotice, type FreshPapers, type MoneyTask } from "./MoneyPanel";
import type { DueLineView } from "./PayPanel";
import type { Desk } from "./SellPanel";
import { useAction } from "./useAction";

export type ProfilePerson = {
  id: string;
  name: string;
  phone: string;
  memberUrl: string;
  memberCode: string | null;
  batchLabel: string | null;
  notes: string | null;
  memberSince: number | null;
  lastVisitAt: number | null;
  status: MembershipStatus | null;
  /** Last day covered, a renewal bought early included. */
  endAt: number | null;
};
export type ProfilePlan = {
  id: string;
  planName: string;
  startAt: number;
  endAt: number;
  status: MembershipStatus;
  totalPaise: number;
  paidPaise: number;
  duesPaise: number;
  planPaise: number;
  discountPaise: number;
  discountReason: string | null;
  admissionPaise: number;
  /** Free time in words, such as "2 months free". */
  free: string | null;
  writtenOffPaise: number;
  dueDay: number | null;
  isOpening: boolean;
  soldBy: string | null;
  invoice: { number: string; link: string } | null;
};
export type ProfilePayment = {
  id: string;
  number: string;
  amountPaise: number;
  mode: PaymentMode;
  paidAt: number;
  takenBy: string | null;
  link: string | null;
  isCancelled: boolean;
  cancelReason: string | null;
  refunds: { id: string; amountPaise: number; mode: PaymentMode; reason: string | null; at: number; link: string | null }[];
  /** Whether the person looking may cancel it now. */
  canCancel: boolean;
  /** What the person looking can still give back; 0 for desk staff. */
  refundablePaise: number;
};
export type ProfileChange = { id: string; at: number; label: string; amountPaise: number | null; reason: string | null; staffName: string | null };

/** How the price came about, in one line. */
function dealText(p: ProfilePlan): string {
  if (p.isOpening) return "From your imported list";
  return [
    `Plan ${formatINR(p.planPaise)}`,
    p.discountPaise > 0 && `less ${formatINR(p.discountPaise)} discount${p.discountReason ? ` (${p.discountReason})` : ""}`,
    p.admissionPaise > 0 && `plus ${formatINR(p.admissionPaise)} joining fee`,
    p.free,
    p.soldBy && `sold by ${p.soldBy}`,
  ].filter(Boolean).join(", ");
}

function moneyText(p: ProfilePlan): string {
  return [
    `${formatINR(p.paidPaise)} paid of ${formatINR(p.totalPaise)}`,
    p.duesPaise > 0 && `${formatINR(p.duesPaise)} due${p.dueDay ? ` ${formatDateIST(p.dueDay)}` : ""}`,
    p.writtenOffPaise > 0 && `${formatINR(p.writtenOffPaise)} written off`,
  ].filter(Boolean).join(" · ");
}

export function MemberProfile({
  desk,
  me,
  cashHolders,
  person,
  duesPaise,
  needsConsentAnswer,
  plans,
  payments,
  history,
}: {
  desk: Desk;
  /** Staff id of the person looking. */
  me: string;
  /** People whose drawer a cash refund can come from. */
  cashHolders: { id: string; name: string }[];
  person: ProfilePerson;
  duesPaise: number;
  needsConsentAnswer: boolean;
  plans: ProfilePlan[];
  payments: ProfilePayment[];
  history: ProfileChange[];
}) {
  const { notice, run } = useAction();
  const [task, setTaskState] = useState<MoneyTask | null>(null);
  const [fresh, setFresh] = useState<FreshPapers | null>(null);
  const setTask = (t: MoneyTask) => {
    setTaskState(t);
    setFresh(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const done = (papers: FreshPapers | null) => {
    setTaskState(null);
    setFresh(papers);
  };
  const who = { id: person.id, name: person.name, phone: person.phone };
  const dueLines: DueLineView[] = plans
    .filter((p) => p.duesPaise > 0)
    .map((p) => ({ membershipId: p.id, planName: p.planName, endAt: p.endAt, duePaise: p.duesPaise, dueDay: p.dueDay ?? p.startAt }))
    .sort((a, b) => a.dueDay - b.dueDay);

  return (
    <VStack gap={5}>
      <HStack>
        <Button label="Back to members" variant="ghost" size="sm" href="/desk?tab=members" />
      </HStack>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>{person.name}</Heading>
          <Text color="secondary">{formatPhone(person.phone)}</Text>
        </VStack>
        {person.status && <Badge {...STATUS_BADGE[person.status]} />}
      </HStack>
      {notice && <Banner status={notice.status} title={notice.text} />}
      {fresh && <PaperNotice fresh={fresh} gym={desk.gym} />}
      {task ? (
        <MoneyPanel task={task} desk={desk} run={run} onDone={done} onCancel={() => setTaskState(null)} />
      ) : (
        <HStack gap={2} wrap="wrap">
          {dueLines.length > 0 && <Button label={`Take payment (${formatINR(duesPaise)} due)`} variant="primary" onClick={() => setTask({ kind: "pay", ...who, lines: dueLines })} />}
          <Button label={plans.length > 0 ? "Renew" : "Sell a plan"} variant={dueLines.length > 0 ? "secondary" : "primary"} onClick={() => setTask({ kind: "sell", ...who, prevEndAt: person.endAt })} />
          <Button label="Open their page" variant="ghost" href={person.memberUrl} target="_blank" rel="noopener noreferrer" />
        </HStack>
      )}

      {needsConsentAnswer && !task && <AskConsent customerId={person.id} name={person.name} run={run} />}

      <MetadataList>
        {person.endAt !== null && <MetadataListItem label="Covered till">{formatDateIST(person.endAt)}</MetadataListItem>}
        <MetadataListItem label="Balance due">{formatINR(duesPaise)}</MetadataListItem>
        <MetadataListItem label="Last visit">{person.lastVisitAt ? formatDateIST(person.lastVisitAt) : "No visit yet"}</MetadataListItem>
        {person.memberSince && <MetadataListItem label="Member since">{formatDateIST(person.memberSince)}</MetadataListItem>}
        {person.memberCode && <MetadataListItem label="Member code">{person.memberCode}</MetadataListItem>}
        {person.batchLabel && <MetadataListItem label="Batch">{person.batchLabel}</MetadataListItem>}
        {person.notes && <MetadataListItem label="Notes">{person.notes}</MetadataListItem>}
      </MetadataList>

      <VStack gap={2}>
        <Heading level={2}>Plans</Heading>
        {plans.length === 0 ? (
          <EmptyState title="No plan yet" description="Sell a plan and it shows here with what was agreed." isCompact />
        ) : (
          <List hasDividers density="compact" edge="flush">
            {plans.map((p) => (
              <ListItem
                key={p.id}
                label={`${p.planName}, ${formatDateIST(p.startAt)} to ${formatDateIST(p.endAt)}`}
                description={
                  <Grid columns={{ minWidth: 220, max: 2, repeat: "fit" }} gap={2} align="center">
                    <VStack gap={1}>
                      <Text type="supporting" color="secondary">{dealText(p)}</Text>
                      <Text type="supporting" color={p.duesPaise > 0 ? "accent" : "secondary"} hasTabularNumbers>{moneyText(p)}</Text>
                    </VStack>
                    <HStack gap={1} wrap="wrap">
                      {p.invoice && <Button label="Tax invoice" size="sm" href={p.invoice.link} target="_blank" rel="noopener noreferrer" />}
                      {desk.isOwner && p.duesPaise > 0 && <Button label="Write off" size="sm" variant="ghost" onClick={() => setTask({ kind: "write_off", name: person.name, line: dueLines.find((l) => l.membershipId === p.id)! })} />}
                      {desk.isOwner && p.writtenOffPaise > 0 && <Button label="Take back write-off" size="sm" variant="ghost" onClick={() => setTask({ kind: "undo_write_off", name: person.name, membershipId: p.id, planName: p.planName, amountPaise: p.writtenOffPaise })} />}
                    </HStack>
                  </Grid>
                }
              />
            ))}
          </List>
        )}
      </VStack>

      <VStack gap={2}>
        <Heading level={2}>Payments</Heading>
        {payments.length === 0 ? (
          <EmptyState title="No payment yet" description="Every payment gets a receipt and stays on this list." isCompact />
        ) : (
          <List hasDividers density="compact" edge="flush">
            {payments.map((p) => (
              <ListItem
                key={p.id}
                label={`${formatINR(p.amountPaise)} by ${PAYMENT_MODE_LABEL[p.mode]}`}
                description={
                  <Grid columns={{ minWidth: 220, max: 2, repeat: "fit" }} gap={2} align="center">
                    <VStack gap={1}>
                      <Text type="supporting" color="secondary">{`${formatDateIST(p.paidAt)} · ${p.number}${p.takenBy ? ` · taken by ${p.takenBy}` : ""}`}</Text>
                      {p.isCancelled && <Text type="supporting" color="accent" weight="semibold">{`Cancelled${p.cancelReason ? `: ${p.cancelReason}` : ""}`}</Text>}
                      {p.refunds.map((r) => (
                        <Text key={r.id} type="supporting" color="accent">{`${formatINR(r.amountPaise)} given back by ${PAYMENT_MODE_LABEL[r.mode]} on ${formatDateIST(r.at)}${r.reason ? `: ${r.reason}` : ""}`}</Text>
                      ))}
                    </VStack>
                    <HStack gap={1} wrap="wrap">
                      {p.link && <Button label="Receipt" size="sm" href={p.link} target="_blank" rel="noopener noreferrer" />}
                      {p.refunds.map((r) => r.link && <Button key={r.id} label="Credit note" size="sm" href={r.link} target="_blank" rel="noopener noreferrer" />)}
                      {p.canCancel && <Button label="Cancel" size="sm" variant="ghost" onClick={() => setTask({ kind: "cancel", name: person.name, paymentId: p.id, number: p.number, amountPaise: p.amountPaise, mode: p.mode })} />}
                      {p.refundablePaise > 0 && <Button label="Give back" size="sm" variant="ghost" onClick={() => setTask({ kind: "refund", name: person.name, phone: person.phone, paymentId: p.id, number: p.number, maxPaise: p.refundablePaise, holders: cashHolders, me })} />}
                    </HStack>
                  </Grid>
                }
              />
            ))}
          </List>
        )}
      </VStack>

      {history.length > 0 && (
        <VStack gap={2}>
          <Heading level={2}>What was changed</Heading>
          <List hasDividers density="compact" edge="flush">
            {history.map((h) => (
              <ListItem key={h.id} label={`${h.label}${h.amountPaise === null ? "" : `: ${formatINR(h.amountPaise)}`}`} description={`${formatDateTimeIST(h.at)}${h.staffName ? ` · ${h.staffName}` : ""}${h.reason ? ` · ${h.reason}` : ""}`} />
            ))}
          </List>
        </VStack>
      )}
    </VStack>
  );
}
