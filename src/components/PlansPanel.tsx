"use client";

import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Table } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { DEFAULT_GST_BP, formatINR, splitGst, starterPlans } from "@/domain";
import { post } from "@/lib/client";
import { useAction } from "./useAction";

export type PlanRow = {
  id: string;
  name: string;
  /** "3 months" or "45 days". */
  length: string;
  durationMonths: number | null;
  durationDays: number;
  /** What the member pays. */
  totalPaise: number;
  /** GST inside the total; 0 when the gym charges none. */
  gstPaise: number;
  gstBp: number;
  /** Joining fee, charged once per person. */
  admissionPaise: number;
  active: boolean;
};

type Run = ReturnType<typeof useAction>["run"];
type Draft = { id?: string; name: string; unit: "months" | "days"; length: number; price: number; gstBp: number; admission: number; active: boolean };

const NEW_PLAN: Draft = { name: "", unit: "months", length: 1, price: 1500, gstBp: DEFAULT_GST_BP, admission: 0, active: true };
const LONGEST = { months: 24, days: 730 };

export function PlansPanel({ plans, hasGst }: { plans: PlanRow[]; hasGst: boolean }) {
  const { notice, run } = useAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  return (
    <VStack gap={3}>
      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
        <Heading level={2}>Membership plans</Heading>
        <Button label="Add plan" onClick={() => setDraft(NEW_PLAN)} />
      </HStack>
      {notice && <Banner status={notice.status} title={notice.text} />}
      {plans.length === 0 && !draft && <StarterPlans run={run} />}
      {draft && <PlanForm key={draft.id ?? "new"} start={draft} hasGst={hasGst} run={run} onDone={() => setDraft(null)} />}
      {plans.length > 0 && (
        <Table
          data={plans}
          idKey="id"
          columns={[
            { key: "name", header: "Plan" },
            { key: "length", header: "Length" },
            { key: "totalPaise", header: "Member pays", renderCell: (p) => `${formatINR(p.totalPaise)}${p.gstPaise > 0 ? ` (GST ${formatINR(p.gstPaise)} inside)` : ""}${p.admissionPaise > 0 ? `, and ${formatINR(p.admissionPaise)} joining fee the first time` : ""}` },
            { key: "active", header: "Status", renderCell: (p) => (p.active ? <Badge label="On sale" variant="success" /> : <Badge label="Hidden" />) },
            {
              key: "id",
              header: "",
              renderCell: (p) => (
                <Button
                  label="Edit"
                  size="sm"
                  onClick={() => setDraft({ id: p.id, name: p.name, unit: p.durationMonths === null ? "days" : "months", length: p.durationMonths ?? p.durationDays, price: p.totalPaise / 100, gstBp: p.gstBp, admission: p.admissionPaise / 100, active: p.active })}
                />
              ),
            },
          ]}
        />
      )}
    </VStack>
  );
}

function PlanForm({ start, hasGst, run, onDone }: { start: Draft; hasGst: boolean; run: Run; onDone: () => void }) {
  const [draft, setDraft] = useState(start);
  const pricePaise = Math.round((draft.price || 0) * 100);
  const gst = hasGst ? splitGst(pricePaise, draft.gstBp) : null;
  return (
    <Card>
      <VStack gap={4}>
        <Heading level={3}>{draft.id ? "Edit plan" : "New plan"}</Heading>
        <Grid columns={{ minWidth: 200, repeat: "fit" }} gap={3}>
          <TextInput label="Name" placeholder="3 months" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
          <NumberInput label="Final price" description="What the member pays." units="₹" value={draft.price} onChange={(v) => setDraft({ ...draft, price: v })} min={1} max={100000} />
          <NumberInput label="Joining fee" description="Once per person, with their first plan. 0 for none." units="₹" value={draft.admission} onChange={(v) => setDraft({ ...draft, admission: v })} min={0} max={100000} />
          <NumberInput label="Length" value={draft.length} onChange={(v) => setDraft({ ...draft, length: v })} min={1} max={LONGEST[draft.unit]} isIntegerOnly />
          <SegmentedControl label="Counted in" value={draft.unit} onChange={(unit) => setDraft({ ...draft, unit: unit as Draft["unit"] })}>
            <SegmentedControlItem value="months" label="Months" />
            <SegmentedControlItem value="days" label="Days" />
          </SegmentedControl>
          {hasGst && <Selector label="GST" options={[{ value: "0", label: "0%" }, { value: "500", label: "5%" }, { value: "1200", label: "12%" }, { value: "1800", label: "18%" }]} value={String(draft.gstBp)} onChange={(v) => v && setDraft({ ...draft, gstBp: Number(v) })} />}
        </Grid>
        <Switch label="On sale" value={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} />
        <Text type="supporting" color="secondary">
          {gst ? `The member pays ${formatINR(gst.total)}. GST of ${formatINR(gst.gst)} is inside it. Check the GST rate with your accountant.` : `The member pays ${formatINR(pricePaise)}. No GST is added.`}
        </Text>
        <Text type="supporting" color="secondary">A new price is for new sales only. Old sales and receipts stay as they are.</Text>
        <HStack gap={2}>
          <Button
            label="Save plan"
            variant="primary"
            isDisabled={!draft.name.trim() || !(draft.price > 0) || !(draft.length > 0)}
            clickAction={async () => {
              const length = draft.unit === "months" ? { durationMonths: draft.length } : { durationDays: draft.length };
              const r = await run(() => post("/api/owner/plans", { id: draft.id, name: draft.name, ...length, finalPricePaise: pricePaise, gstBp: draft.gstBp, admissionPaise: Math.round((draft.admission || 0) * 100), active: draft.active }), "Plan saved");
              if (r) onDone();
            }}
          />
          <Button label="Cancel" variant="ghost" onClick={onDone} />
        </HStack>
      </VStack>
    </Card>
  );
}

/** A gym with no plans gives one number and gets the four plans most gyms sell. */
function StarterPlans({ run }: { run: Run }) {
  const [monthly, setMonthly] = useState(1500);
  const plans = monthly > 0 ? starterPlans(Math.round(monthly * 100)) : [];
  return (
    <Card>
      <VStack gap={3}>
        <Heading level={3}>What is your monthly price?</Heading>
        <NumberInput label="Price for 1 month" description="What the member pays in the end." units="₹" value={monthly} onChange={setMonthly} min={1} max={10000} />
        {plans.length > 0 && <Text color="secondary">We add {plans.map((p) => `${p.name} for ${formatINR(p.finalPricePaise)}`).join(", ")}. You can change every price after that.</Text>}
        <HStack>
          <Button label="Add these plans" variant="primary" isDisabled={plans.length === 0} clickAction={async () => void (await run(() => post("/api/owner/plans/starter", { monthlyPaise: Math.round(monthly * 100) }), "Plans added. Check the prices."))} />
        </HStack>
      </VStack>
    </Card>
  );
}
