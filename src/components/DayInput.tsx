"use client";

import type { ISODateString } from "@astryxdesign/core/Calendar";
import { DateInput } from "@astryxdesign/core/DateInput";
import { istDateKey } from "@/domain";

/** A date box that works in our days: IST midnights in, "YYYY-MM-DD" out. */
export function DayInput({ label, description, value, onChange, isRequired }: { label: string; description?: string; value: number | undefined; onChange: (dayKey: string | undefined) => void; isRequired?: boolean }) {
  return <DateInput label={label} description={description} value={value === undefined ? undefined : (istDateKey(value) as ISODateString)} onChange={onChange} isRequired={isRequired} />;
}
