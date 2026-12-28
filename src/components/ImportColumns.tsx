"use client";

import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Selector } from "@astryxdesign/core/Selector";
import { IMPORT_FIELDS, type ColumnMap } from "@/domain";

export type AmountDue = "" | "fee" | "balance" | "ignore";

const NONE = "none";

/** Which column of the person's sheet holds what. Guessed first; every guess can be changed. */
export function ImportColumns({
  headers,
  firstRow,
  map,
  onChange,
  amountDueColumn,
  amountDue,
  onAmountDue,
  problem,
  onCheck,
  onBack,
}: {
  headers: string[];
  firstRow: string[];
  map: ColumnMap;
  onChange: (map: ColumnMap) => void;
  amountDueColumn: number | null;
  amountDue: AmountDue;
  onAmountDue: (v: AmountDue) => void;
  /** What is still missing, in plain words. */
  problem: string | null;
  onCheck: () => Promise<void>;
  onBack: () => void;
}) {
  const options = [
    { value: NONE, label: "Not in my list" },
    ...headers.flatMap((h, i) => (i === amountDueColumn ? [] : [{ value: String(i), label: firstRow[i] ? `${h} (${firstRow[i].slice(0, 24)})` : h }])),
  ];
  const used = new Set([...Object.values(map), amountDueColumn]);
  const ignored = headers.filter((_, i) => !used.has(i));
  return (
    <Card>
      <VStack gap={4}>
        <Heading level={2}>2. Check the columns</Heading>
        <Text color="secondary">We matched your columns by name. Change any that is wrong. The first row is shown in brackets.</Text>
        <Grid columns={{ minWidth: 240, max: 3, repeat: "fit" }} gap={3}>
          {IMPORT_FIELDS.map((f) => (
            <Selector
              key={f.key}
              label={f.label}
              isRequired={f.isNeeded}
              options={options}
              value={map[f.key] === undefined ? NONE : String(map[f.key])}
              onChange={(v) => v && onChange({ ...map, [f.key]: v === NONE ? undefined : Number(v) })}
            />
          ))}
        </Grid>
        {amountDueColumn !== null && (
          <RadioList label={`What does "${headers[amountDueColumn]}" mean in your list?`} value={amountDue} onChange={(v) => onAmountDue(v as AmountDue)}>
            <RadioListItem value="balance" label="Money the member still has to pay" />
            <RadioListItem value="fee" label="The full fee of the plan" />
            <RadioListItem value="ignore" label="Something else, leave it out" />
          </RadioList>
        )}
        {ignored.length > 0 && <Text type="supporting" color="secondary">Not used and not uploaded: {ignored.join(", ")}. We do not keep gender, address, date of birth or ID numbers.</Text>}
        {problem && <Text color="accent" weight="semibold">{problem}</Text>}
        <HStack gap={2} wrap="wrap">
          <Button label="Check the rows" variant="primary" isDisabled={problem !== null} clickAction={onCheck} />
          <Button label="Start again" variant="ghost" onClick={onBack} />
        </HStack>
      </VStack>
    </Card>
  );
}
