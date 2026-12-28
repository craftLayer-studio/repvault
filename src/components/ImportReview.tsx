"use client";

import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { formatDateIST, formatINR, IMPORT_FIELDS, type ImportCells, type ImportRowInput, type ImportStatus } from "@/domain";

export type PlanChoice = { id: string; name: string };
export type ImportPreview = {
  unknownPlans: { key: string; name: string; count: number }[];
  rows: { rowNo: number; status: ImportStatus; problem?: string; note?: string; endAt?: number; duesPaise: number }[];
};

const FIRST_ROWS = 20;
const OLD = "old";

/** What happens to each row, with a way to fix the ones that cannot be saved. */
export function ImportReview({
  preview,
  rows,
  plans,
  choices,
  onChoose,
  onFix,
}: {
  preview: ImportPreview;
  rows: ImportRowInput[];
  plans: PlanChoice[];
  choices: Record<string, string>;
  onChoose: (choices: Record<string, string>) => Promise<void>;
  onFix: (rowNo: number, cells: ImportCells) => Promise<void>;
}) {
  const cells = new Map(rows.map((r) => [r.rowNo, r.cells]));
  const of = (status: ImportStatus) => preview.rows.filter((r) => r.status === status);
  const [ready, fix, already] = [of("ready"), of("fix"), of("already")];
  const open = preview.unknownPlans.filter((p) => !choices[p.key]);
  const nameOf = (rowNo: number) => cells.get(rowNo)?.name || "No name";
  return (
    <Card>
      <VStack gap={5}>
        <VStack gap={2}>
          <Heading level={2}>3. Check the rows</Heading>
          <HStack gap={2} wrap="wrap">
            <Badge label={`${ready.length} ready`} variant="success" />
            <Badge label={`${fix.length} to fix`} variant={fix.length ? "warning" : "neutral"} />
            <Badge label={`${already.length} already here`} />
          </HStack>
        </VStack>

        {preview.unknownPlans.length > 0 && (
          <VStack gap={3}>
            <Heading level={3}>Plans we do not know</Heading>
            <Text color="secondary">Pick one of your plans, or keep the name as an old plan. Members keep an old plan until it ends, and nobody can be sold it.</Text>
            {open.length > 1 && (
              <HStack>
                <Button label="Keep all as old plans" size="sm" clickAction={() => onChoose({ ...choices, ...Object.fromEntries(open.map((p) => [p.key, OLD])) })} />
              </HStack>
            )}
            <Grid columns={{ minWidth: 240, max: 3, repeat: "fit" }} gap={3}>
              {preview.unknownPlans.map((p) => (
                <Selector
                  key={p.key}
                  label={`${p.name} (${p.count} ${p.count === 1 ? "row" : "rows"})`}
                  placeholder="Choose"
                  options={[{ value: OLD, label: "Keep as an old plan" }, ...plans.map((x) => ({ value: x.id, label: x.name }))]}
                  value={choices[p.key]}
                  onChange={(v) => v && void onChoose({ ...choices, [p.key]: v })}
                />
              ))}
            </Grid>
          </VStack>
        )}

        {fix.length > 0 && (
          <Rows title="Needs fixing" total={fix.length}>
            {(limit) => fix.slice(0, limit).map((r) => <FixRow key={r.rowNo} rowNo={r.rowNo} name={nameOf(r.rowNo)} problem={r.problem ?? ""} cells={cells.get(r.rowNo) ?? {}} onFix={onFix} />)}
          </Rows>
        )}
        {ready.length > 0 && (
          <Rows title="Ready" total={ready.length}>
            {(limit) =>
              ready.slice(0, limit).map((r) => (
                <ListItem
                  key={r.rowNo}
                  label={nameOf(r.rowNo)}
                  description={<Text type="supporting" color="secondary">{[cells.get(r.rowNo)?.plan, r.endAt && `till ${formatDateIST(r.endAt)}`, r.duesPaise > 0 && `${formatINR(r.duesPaise)} due`, r.note].filter(Boolean).join(" · ")}</Text>}
                  endContent={<Text type="supporting" color="secondary">Row {r.rowNo}</Text>}
                />
              ))
            }
          </Rows>
        )}
        {already.length > 0 && (
          <Rows title="Already here" total={already.length}>
            {(limit) => already.slice(0, limit).map((r) => <ListItem key={r.rowNo} label={nameOf(r.rowNo)} description={<Text type="supporting" color="secondary">{r.problem}</Text>} endContent={<Text type="supporting" color="secondary">Row {r.rowNo}</Text>} />)}
          </Rows>
        )}
      </VStack>
    </Card>
  );
}

/** A long list shows its first rows and a button for the rest. */
function Rows({ title, total, children }: { title: string; total: number; children: (limit: number) => React.ReactNode }) {
  const [showAll, setShowAll] = useState(false);
  return (
    <VStack gap={2}>
      <Heading level={3}>{title}</Heading>
      <List hasDividers density="compact">{children(showAll ? total : FIRST_ROWS)}</List>
      {total > FIRST_ROWS && !showAll && (
        <HStack>
          <Button label={`Show all ${total}`} size="sm" variant="ghost" onClick={() => setShowAll(true)} />
        </HStack>
      )}
    </VStack>
  );
}

const TYPED_FIELDS = IMPORT_FIELDS.filter((f) => !["code", "batch", "notes"].includes(f.key));

function FixRow({ rowNo, name, problem, cells, onFix }: { rowNo: number; name: string; problem: string; cells: ImportCells; onFix: (rowNo: number, cells: ImportCells) => Promise<void> }) {
  const [draft, setDraft] = useState<ImportCells | null>(null);
  return (
    <ListItem
      label={`${name}, row ${rowNo}`}
      align="start"
      description={
        <VStack gap={3}>
          <Text type="supporting" color="secondary">{problem}</Text>
          {draft && (
            <>
              <Grid columns={{ minWidth: 200, max: 4, repeat: "fit" }} gap={2}>
                {TYPED_FIELDS.map((f) => (
                  <TextInput key={f.key} label={f.label} size="sm" value={draft[f.key] ?? ""} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
                ))}
              </Grid>
              <HStack gap={2}>
                <Button label="Check this row" size="sm" variant="primary" clickAction={() => onFix(rowNo, draft)} />
                <Button label="Cancel" size="sm" variant="ghost" onClick={() => setDraft(null)} />
              </HStack>
            </>
          )}
        </VStack>
      }
      endContent={draft ? undefined : <Button label="Fix" size="sm" onClick={() => setDraft(cells)} />}
    />
  );
}
