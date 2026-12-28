"use client";

import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useImperativeAlertDialog } from "@astryxdesign/core/AlertDialog";
import { allocatePayment, formatDateIST, formatINR, PAYMENT_MODE_LABEL, type PaymentMode } from "@/domain";
import { PaymentFields } from "./PaymentFields";

/** One unpaid plan. */
export type DueLineView = { membershipId: string; planName: string; endAt: number; duePaise: number; dueDay: number };

const OLDEST = "oldest";

/** What an amount would clear, using the server's own rule; null when the amount does not fit. */
function split(lines: readonly DueLineView[], amountPaise: number, only: string | undefined) {
  try {
    return allocatePayment(lines.map((l) => ({ id: l.membershipId, startAt: l.dueDay, dueOn: l.dueDay, totalPaise: l.duePaise, paidPaise: 0 })), amountPaise, only);
  } catch {
    return null;
  }
}

export function PayPanel({ name, lines, onSubmit, onCancel }: { name: string; lines: DueLineView[]; onSubmit: (p: { amountPaise: number; mode: PaymentMode; membershipId?: string }) => Promise<unknown>; onCancel: () => void }) {
  const alert = useImperativeAlertDialog();
  const [target, setTarget] = useState(OLDEST);
  const [typed, setTyped] = useState<number | null>(null);
  const [mode, setMode] = useState<PaymentMode>("upi");
  const only = target === OLDEST ? undefined : target;
  const all = lines.reduce((s, l) => s + l.duePaise, 0);
  const open = only ? (lines.find((l) => l.membershipId === only)?.duePaise ?? 0) : all;
  const amountPaise = Math.round((typed ?? open / 100) * 100) || 0;
  const parts = split(lines, amountPaise, only);

  function ask() {
    if (!parts) return;
    const goesTo = parts.map((p) => `${formatINR(p.amount)} for ${lines.find((l) => l.membershipId === p.id)!.planName}`).join(", ");
    alert.show({
      title: `Take ${formatINR(amountPaise)} by ${PAYMENT_MODE_LABEL[mode]} from ${name}?`,
      description: `${goesTo}. ${all - amountPaise > 0 ? `${formatINR(all - amountPaise)} stays due.` : "Nothing stays due."}`,
      actionLabel: "Record payment",
      actionVariant: "primary",
      onAction: async () => {
        await onSubmit({ amountPaise, mode, membershipId: only });
        alert.hide();
      },
    });
  }

  return (
    <Card>
      <VStack gap={4}>
        <Heading level={3}>Take payment from {name}</Heading>
        {lines.length > 1 && (
          <Selector
            label="For"
            options={[{ value: OLDEST, label: `Oldest due first (${formatINR(all)} in all)` }, ...lines.map((l) => ({ value: l.membershipId, label: `${l.planName}, due ${formatDateIST(l.dueDay)}: ${formatINR(l.duePaise)}` }))]}
            value={target}
            onChange={(v) => {
              if (!v) return;
              setTarget(v);
              setTyped(null);
            }}
          />
        )}
        <PaymentFields label="Amount received" description={`Up to ${formatINR(open)}.`} max={open / 100} amount={typed ?? open / 100} setAmount={setTyped} mode={mode} setMode={setMode} />
        {!parts && <Text color="accent" weight="semibold">Enter an amount from ₹1 to {formatINR(open)}.</Text>}
        <HStack gap={2}>
          <Button label="Record payment" variant="primary" isDisabled={!parts} onClick={ask} />
          <Button label="Cancel" variant="ghost" onClick={onCancel} />
        </HStack>
      </VStack>
      {alert.element}
    </Card>
  );
}

/** The owner gives money back: how much, how, from whose cash, and why. Asks once before saving. */
export function RefundPanel({ name, number, maxPaise, holders, me, onSubmit, onCancel }: { name: string; number: string; maxPaise: number; holders: { id: string; name: string }[]; me: string; onSubmit: (r: { amountPaise: number; mode: PaymentMode; reason: string; paidBy?: string }) => Promise<unknown>; onCancel: () => void }) {
  const alert = useImperativeAlertDialog();
  const [amount, setAmount] = useState(maxPaise / 100);
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [paidBy, setPaidBy] = useState(me);
  const [reason, setReason] = useState("");
  const amountPaise = Math.round((amount || 0) * 100);
  const isAmountOk = amountPaise >= 1 && amountPaise <= maxPaise;
  const holder = holders.find((h) => h.id === paidBy);

  function ask() {
    alert.show({
      title: `Give ${formatINR(amountPaise)} back to ${name}?`,
      description: `${mode === "cash" ? `In cash, from ${holder?.name ?? "your"} drawer.` : `By ${PAYMENT_MODE_LABEL[mode]}. Send the money yourself; this only records it.`} The payment ${number} and the dues stay as they are.`,
      actionLabel: "Save the refund",
      actionVariant: "primary",
      onAction: async () => {
        await onSubmit({ amountPaise, mode, reason: reason.trim(), paidBy: mode === "cash" ? paidBy : undefined });
        alert.hide();
      },
    });
  }

  return (
    <Card>
      <VStack gap={4}>
        <Heading level={3}>Give money back to {name}</Heading>
        <PaymentFields label="Amount to give back" description={`Up to ${formatINR(maxPaise)} of payment ${number}.`} max={maxPaise / 100} amount={amount} setAmount={setAmount} mode={mode} setMode={setMode} />
        {mode === "cash" && holders.length > 1 && <Selector label="Cash comes from" description="It is taken off this person's cash when they close the day." options={holders.map((h) => ({ value: h.id, label: h.name }))} value={paidBy} onChange={(v) => v && setPaidBy(v)} />}
        <TextInput label="Reason" placeholder="For example: moved away after one week" value={reason} onChange={setReason} isRequired />
        {!isAmountOk && <Text color="accent" weight="semibold">Enter an amount from ₹1 to {formatINR(maxPaise)}.</Text>}
        <HStack gap={2}>
          <Button label="Give back" variant="primary" isDisabled={!isAmountOk || !reason.trim()} onClick={ask} />
          <Button label="Cancel" variant="ghost" onClick={onCancel} />
        </HStack>
      </VStack>
      {alert.element}
    </Card>
  );
}

/** For actions that need a reason: what will happen, a reason box, and one clear button. */
export function ReasonPanel({ title, text, actionLabel, cancelLabel = "Cancel", placeholder, onSubmit, onCancel }: { title: string; text: string; actionLabel: string; cancelLabel?: string; placeholder: string; onSubmit: (reason: string) => Promise<unknown>; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <Card>
      <VStack gap={4}>
        <Heading level={3}>{title}</Heading>
        <Text color="secondary">{text}</Text>
        <TextInput label="Reason" placeholder={placeholder} value={reason} onChange={setReason} isRequired />
        <HStack gap={2}>
          <Button label={actionLabel} variant="primary" isDisabled={!reason.trim()} clickAction={async () => void (await onSubmit(reason.trim()))} />
          <Button label={cancelLabel} variant="ghost" onClick={onCancel} />
        </HStack>
      </VStack>
    </Card>
  );
}
