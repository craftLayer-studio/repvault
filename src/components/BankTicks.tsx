"use client";

import { useState } from "react";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { formatDateTimeIST, formatINR, PAYMENT_MODE_LABEL, type PaymentMode } from "@/domain";
import { post } from "@/lib/client";
import type { useAction } from "./useAction";

/** One payment as the money screens list it. */
export type MoneyLineView = { id: string; customerId: string; customerName: string; number: string; amountPaise: number; mode: PaymentMode; paidAt: number; isCancelled: boolean; staffName?: string };

/** UPI, card and bank payments to find in the bank app. A line that is not ticked is listed again tomorrow. */
export function BankTicks({ lines, run }: { lines: MoneyLineView[]; run: ReturnType<typeof useAction>["run"] }) {
  // A ticked line leaves the server's list; it stays here until the page is left, so a wrong tick can be taken back.
  const [ticked, setTicked] = useState<MoneyLineView[]>([]);
  const isTicked = (id: string) => ticked.some((l) => l.id === id);
  const shown = [...lines.filter((l) => !isTicked(l.id)), ...ticked].sort((a, b) => a.paidAt - b.paidAt);

  async function tick(line: MoneyLineView, isMatched: boolean) {
    const saved = await run(() => post(`/api/staff/payment/${line.id}/match`, { isMatched }), isMatched ? `${formatINR(line.amountPaise)} from ${line.customerName} ticked` : `Tick taken back for ${line.customerName}`);
    if (saved) setTicked((now) => (isMatched ? [...now, line] : now.filter((l) => l.id !== line.id)));
  }

  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={2}>UPI, card and bank</Heading>
        <Text color="secondary">Open your bank app and tick each payment you find there. What you do not tick stays on this list tomorrow.</Text>
      </VStack>
      {shown.length === 0 ? (
        <EmptyState title="Nothing to check" description="Every UPI, card and bank payment has been found." isCompact />
      ) : (
        shown.map((l) => (
          <CheckboxInput
            key={l.id}
            label={`${formatINR(l.amountPaise)} by ${PAYMENT_MODE_LABEL[l.mode]} from ${l.customerName}`}
            description={`${formatDateTimeIST(l.paidAt)} · ${l.number}${l.staffName ? ` · ${l.staffName}` : ""}`}
            value={isTicked(l.id)}
            changeAction={(isMatched) => tick(l, isMatched)}
          />
        ))
      )}
    </VStack>
  );
}
