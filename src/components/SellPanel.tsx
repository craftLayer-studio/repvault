"use client";

import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Button } from "@astryxdesign/core/Button";
import { useImperativeAlertDialog } from "@astryxdesign/core/AlertDialog";
import { bonusText, formatDateIST, formatINR, istDateKey, MAX_BONUS_DAYS, MAX_BONUS_MONTHS, parseIstDateKey } from "@/domain";
import { newDraft, paymentsText, quoteDraft, saleQuestion, type PlanOption, type SaleDraft } from "@/lib/sale-draft";
import { DayInput } from "./DayInput";
import { PaymentFields } from "./PaymentFields";

/** What the desk screens need to know about the gym and the person at the desk. */
export type Desk = { gym: string; now: number; isOwner: boolean; deskDiscountBp: number; plans: PlanOption[] };

/** The sale as the server takes it. It has no price: the server works that out, and stops if it is not `shownTotalPaise`. */
export type SaleBody = {
  planId: string;
  startOn?: string;
  waiveAdmission: boolean;
  discountPaise: number;
  discountReason: string;
  bonusMonths: number;
  bonusDays: number;
  payments: { mode: string; amountPaise: number }[];
  dueOn?: string;
  shownTotalPaise: number;
};

/** Pick a plan, make the deal and take payment, with the total shown live. Asks once before saving. */
export function SellPanel({
  title,
  who,
  prevEndAt,
  desk,
  blocked,
  onSubmit,
  onCancel,
}: {
  title: string;
  who: string;
  /** Last day the member already has. Null for a first plan, which can carry a joining fee. */
  prevEndAt: number | null;
  desk: Desk;
  /** Something outside this panel that must be filled in first. */
  blocked?: string | null;
  onSubmit: (sale: SaleBody) => Promise<unknown>;
  onCancel: () => void;
}) {
  const alert = useImperativeAlertDialog();
  const [draft, setDraft] = useState<SaleDraft>(newDraft(desk.plans[0]?.id ?? ""));
  const set = (part: Partial<SaleDraft>) => setDraft({ ...draft, ...part });
  const plan = desk.plans.find((p) => p.id === draft.planId);
  if (!plan) {
    return (
      <Card>
        <EmptyState title="No plans yet" description={desk.isOwner ? "Add your plans in Settings first." : "Ask the owner to add the plans in Settings."} isCompact />
      </Card>
    );
  }
  const quote = quoteDraft(draft, plan, { now: desk.now, prevEndAt, isOwner: desk.isOwner, deskDiscountBp: desk.deskDiscountBp });
  const q = "problem" in quote ? null : quote;
  const problem = blocked ?? ("problem" in quote ? quote.problem : null);
  const isFirstPlan = prevEndAt === null;
  const suggested = q ? (q.totalPaise - (draft.second?.amount || 0) * 100) / 100 : 0;

  function ask() {
    if (!q || !plan) return;
    alert.show({
      title: `Save this sale for ${who}?`,
      description: saleQuestion(plan.name, q),
      actionLabel: "Save sale",
      actionVariant: "primary",
      onAction: async () => {
        await onSubmit({
          planId: plan.id,
          startOn: draft.startOn,
          waiveAdmission: !draft.chargeAdmission,
          discountPaise: q.discountPaise,
          discountReason: draft.discountReason,
          bonusMonths: draft.bonusMonths || 0,
          bonusDays: draft.bonusDays || 0,
          payments: q.payments,
          dueOn: q.dueDay === null ? undefined : istDateKey(q.dueDay),
          shownTotalPaise: q.totalPaise,
        });
        alert.hide();
      },
    });
  }

  return (
    <Card>
      <VStack gap={4}>
        <Heading level={3}>{title}</Heading>
        <Selector label="Plan" options={desk.plans.map((p) => ({ value: p.id, label: `${p.name} · ${p.length} · ${formatINR(p.totalPaise)}` }))} value={plan.id} onChange={(v) => v && set({ planId: v, received: null })} />
        {isFirstPlan && plan.admissionPaise > 0 && <CheckboxInput label={`Joining fee ${formatINR(plan.admissionPaise)}`} description="Charged once, with the first plan. Untick to leave it out." value={draft.chargeAdmission} onChange={(chargeAdmission) => set({ chargeAdmission })} />}
        <Collapsible trigger="Discount, free time or another start date" defaultIsOpen={false}>
          <VStack gap={3}>
            <Grid columns={{ minWidth: 160, repeat: "fit" }} gap={3}>
              <NumberInput label="Discount" units={draft.discountIn === "percent" ? "%" : "₹"} value={draft.discount} onChange={(discount) => set({ discount })} min={0} />
              <SegmentedControl label="Discount in" value={draft.discountIn} onChange={(v) => set({ discountIn: v as SaleDraft["discountIn"] })}>
                <SegmentedControlItem value="rupees" label="Rupees" />
                <SegmentedControlItem value="percent" label="Percent" />
              </SegmentedControl>
              <NumberInput label="Free months" value={draft.bonusMonths} onChange={(bonusMonths) => set({ bonusMonths })} min={0} max={MAX_BONUS_MONTHS} isIntegerOnly />
              <NumberInput label="Free days" value={draft.bonusDays} onChange={(bonusDays) => set({ bonusDays })} min={0} max={MAX_BONUS_DAYS} isIntegerOnly />
              <DayInput label="Starts on" description={isFirstPlan ? "Today unless you change it." : "After the earlier plan unless you change it."} value={draft.startOn ? (parseIstDateKey(draft.startOn) ?? undefined) : q?.startAt} onChange={(startOn) => set({ startOn })} />
            </Grid>
            {draft.discount > 0 && <TextInput label="Why the discount?" value={draft.discountReason} onChange={(discountReason) => set({ discountReason })} />}
          </VStack>
        </Collapsible>
        <PaymentFields max={q ? q.totalPaise / 100 : 0} amount={draft.received ?? suggested} setAmount={(received) => set({ received })} mode={draft.mode} setMode={(mode) => set({ mode })} />
        {draft.second ? (
          <>
            <PaymentFields label="Second part" max={q ? q.totalPaise / 100 : 0} amount={draft.second.amount} setAmount={(amount) => set({ second: { ...draft.second!, amount } })} mode={draft.second.mode} setMode={(mode) => set({ second: { ...draft.second!, mode } })} />
            <HStack>
              <Button label="Remove the second part" size="sm" variant="ghost" onClick={() => set({ second: null })} />
            </HStack>
          </>
        ) : (
          <HStack>
            <Button label="Paid in two parts" size="sm" variant="ghost" onClick={() => set({ second: { amount: 0, mode: draft.mode === "cash" ? "upi" : "cash" } })} />
          </HStack>
        )}
        {q && q.dueDay !== null && <DayInput label={`${formatINR(q.leftPaise)} is due by`} value={q.dueDay} onChange={(dueOn) => set({ dueOn })} isRequired />}
        {q && (
          <MetadataList>
            <MetadataListItem label="Plan">{formatINR(plan.totalPaise)}</MetadataListItem>
            {q.discountPaise > 0 && <MetadataListItem label="Discount">{formatINR(-q.discountPaise)}</MetadataListItem>}
            {q.admissionPaise > 0 && <MetadataListItem label="Joining fee">{formatINR(q.admissionPaise)}</MetadataListItem>}
            <MetadataListItem label="Total">
              <Text weight="semibold" hasTabularNumbers>
                {formatINR(q.totalPaise)}
                {q.gstPaise > 0 ? ` (GST ${formatINR(q.gstPaise)} inside)` : ""}
              </Text>
            </MetadataListItem>
            <MetadataListItem label="Received now">{paymentsText(q.payments)}</MetadataListItem>
            {q.dueDay !== null && <MetadataListItem label="Left to pay">{`${formatINR(q.leftPaise)} by ${formatDateIST(q.dueDay)}`}</MetadataListItem>}
            <MetadataListItem label="Runs">{`${formatDateIST(q.startAt)} to ${formatDateIST(q.endAt)}${bonusText(draft) ? `, ${bonusText(draft)}` : ""}`}</MetadataListItem>
          </MetadataList>
        )}
        {problem && <Text color="accent" weight="semibold">{problem}</Text>}
        <HStack gap={2}>
          <Button label="Save sale" variant="primary" isDisabled={!q || problem !== null} onClick={ask} />
          <Button label="Cancel" variant="ghost" onClick={onCancel} />
        </HStack>
      </VStack>
      {alert.element}
    </Card>
  );
}
