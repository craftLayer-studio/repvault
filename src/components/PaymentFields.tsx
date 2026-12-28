"use client";

import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import type { PaymentMode } from "@/domain";

/** One amount received and how it was paid. */
export function PaymentFields({ label = "Received now", description, max, amount, setAmount, mode, setMode }: { label?: string; description?: string; max: number; amount: number; setAmount: (n: number) => void; mode: PaymentMode; setMode: (m: PaymentMode) => void }) {
  return (
    <>
      <NumberInput label={label} description={description} units="₹" value={amount} onChange={setAmount} min={0} max={max} step={100} />
      <SegmentedControl label="Paid by" value={mode} onChange={(v) => setMode(v as PaymentMode)}>
        <SegmentedControlItem value="upi" label="UPI" />
        <SegmentedControlItem value="cash" label="Cash" />
        <SegmentedControlItem value="card" label="Card" />
        <SegmentedControlItem value="bank" label="Bank" />
      </SegmentedControl>
    </>
  );
}
