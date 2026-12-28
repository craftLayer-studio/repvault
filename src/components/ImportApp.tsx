"use client";

import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { FileInput } from "@astryxdesign/core/FileInput";
import { List, ListItem } from "@astryxdesign/core/List";
import { TextArea } from "@astryxdesign/core/TextArea";
import { useImperativeAlertDialog } from "@astryxdesign/core/AlertDialog";
import { cellsFor, formatDateTimeIST, guessColumns, IMPORT_FIELDS, parseImportText, type ColumnMap, type ImportCells } from "@/domain";
import { post } from "@/lib/client";
import { sampleMemberList } from "@/lib/sample-list";
import { ImportColumns, type AmountDue } from "./ImportColumns";
import { ImportReview, type ImportPreview, type PlanChoice } from "./ImportReview";
import { useAction } from "./useAction";

export type PastImport = { id: string; fileName: string | null; createdAt: number; added: number; toFix: number; isUndone: boolean; canUndo: boolean; hasRowsToFix: boolean };

type Sheet = { headers: string[]; rows: { rowNo: number; cells: string[] }[]; amountDueColumn: number | null };
type Saved = { batchId: string; added: number; toFix: number; already: number };

const MAX_FILE_BYTES = 2_000_000;
const people = (n: number) => `${n} ${n === 1 ? "member" : "members"}`;

export function ImportApp({ plans, imports, isDemo }: { plans: PlanChoice[]; imports: PastImport[]; isDemo: boolean }) {
  const { notice, setNotice, run } = useAction();
  const alert = useImperativeAlertDialog();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [amountDue, setAmountDue] = useState<AmountDue>("");
  const [fixes, setFixes] = useState<Record<number, ImportCells>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);

  const columns: ColumnMap = sheet?.amountDueColumn != null && (amountDue === "fee" || amountDue === "balance") ? { ...map, [amountDue]: sheet.amountDueColumn } : map;
  const missing = IMPORT_FIELDS.filter((f) => f.isNeeded && columns[f.key] === undefined).map((f) => f.label);
  if (columns.endDate === undefined && columns.startDate === undefined) missing.push("End date");
  const isAsking = sheet?.amountDueColumn != null && amountDue === "";
  const rowsWith = (extra: Record<number, ImportCells>) => sheet!.rows.map((r) => ({ rowNo: r.rowNo, cells: { ...cellsFor(r.cells, columns), ...extra[r.rowNo] } }));

  function startOver() {
    setSheet(null);
    setPreview(null);
    setFixes({});
    setChoices({});
    setAgreed(false);
    setAmountDue("");
  }
  function read(source: string) {
    startOver();
    setSaved(null);
    try {
      const parsed = parseImportText(source);
      const guess = guessColumns(parsed.headers);
      setMap(guess.map);
      setSheet({ ...parsed, amountDueColumn: guess.amountDueColumn });
      setNotice({ status: "info", text: `${parsed.rows.length} rows read. Check the columns below.` });
    } catch (e) {
      setNotice({ status: "error", text: (e as Error).message });
    }
  }
  async function check(nextChoices = choices, nextFixes = fixes) {
    setChoices(nextChoices);
    setFixes(nextFixes);
    try {
      setPreview(await post<ImportPreview>("/api/owner/import/preview", { rows: rowsWith(nextFixes), planChoices: nextChoices }));
      setNotice(null);
    } catch (e) {
      setNotice({ status: "error", text: (e as Error).message });
    }
  }
  function changeColumns(next: ColumnMap) {
    setMap(next);
    setPreview(null);
  }
  async function undo(id: string) {
    const r = await run(
      () => post<{ removed: number; kept: string[] }>(`/api/owner/import/${id}/undo`),
      (x) => `${people(x.removed)} removed.${x.kept.length ? ` Kept, because something was recorded for them since: ${x.kept.join(", ")}.` : ""}`,
    );
    if (r) setSaved(null);
    alert.hide();
  }
  const askUndo = (id: string, added: number) =>
    alert.show({ title: `Undo this import of ${people(added)}?`, description: "They are removed from your list. Anyone with a payment, visit or sale since then stays.", actionLabel: "Undo import", onAction: () => undo(id) });

  const ready = preview?.rows.filter((r) => r.status === "ready").length ?? 0;
  const askSave = () =>
    alert.show({
      title: `Add ${people(ready)}?`,
      description: "Nobody gets a message. Fees in the list are kept as old balances and are not counted as money you collected.",
      actionLabel: `Add ${people(ready)}`,
      actionVariant: "primary",
      onAction: async () => {
        const r = await run(() => post<Saved>("/api/owner/import", { rows: rowsWith(fixes), planChoices: choices, fileName: file?.name, agreed }), (x) => `${people(x.added)} added`);
        alert.hide();
        if (!r) return;
        startOver();
        setText("");
        setFile(null);
        setSaved(r);
      },
    });

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={1}>Import members</Heading>
        <Text color="secondary">Copy your list from Excel or Google Sheets and paste it. You see every row before anything is saved.</Text>
      </VStack>
      {isDemo && <Banner status="warning" title="This is the demo. Do not paste your real members here." description="Every visitor can see this gym. Use the sample list to try it." endContent={<Button label="Use the sample list" size="sm" onClick={() => { const list = sampleMemberList(Date.now()); setFile(null); setText(list); read(list); }} />} />}
      {saved && <SavedNote saved={saved} onUndo={() => askUndo(saved.batchId, saved.added)} />}

      {!sheet && (
        <Card>
          <VStack gap={4}>
            <Heading level={2}>1. Your list</Heading>
            <List listStyle="decimal">
              <ListItem label="Open the list in Excel or Google Sheets." />
              <ListItem label="Select the rows, with the column names on top." />
              <ListItem label="Copy, then paste in the box below." />
            </List>
            <TextArea label="Paste here" rows={8} value={text} onChange={(v) => { setText(v); setFile(null); }} placeholder={"Name\tMobile Number\tPlan\tExpiry Date"} hasSpellCheck={false} />
            <FileInput
              label="Or pick a CSV file"
              description="In Excel, use File, Save as, CSV."
              accept=".csv,text/csv,text/plain"
              maxSize={MAX_FILE_BYTES}
              value={file}
              onChange={async (f) => {
                const picked = Array.isArray(f) ? (f[0] ?? null) : f;
                setFile(picked);
                if (picked) setText(await picked.text());
              }}
            />
            <HStack>
              <Button label="Read the list" variant="primary" isDisabled={!text.trim()} onClick={() => read(text)} />
            </HStack>
          </VStack>
        </Card>
      )}
      {notice && <Banner status={notice.status} title={notice.text} />}

      {sheet && (
        <ImportColumns
          headers={sheet.headers}
          firstRow={sheet.rows[0].cells}
          map={map}
          onChange={changeColumns}
          amountDueColumn={sheet.amountDueColumn}
          amountDue={amountDue}
          onAmountDue={(v) => { setAmountDue(v); setPreview(null); }}
          problem={missing.length ? `Pick the column for: ${missing.join(", ")}.` : isAsking ? "Answer the question about Amount Due." : null}
          onCheck={() => check()}
          onBack={() => { startOver(); setNotice(null); }}
        />
      )}
      {sheet && preview && (
        <>
          <ImportReview preview={preview} rows={rowsWith(fixes)} plans={plans} choices={choices} onChoose={(c) => check(c)} onFix={(rowNo, cells) => check(choices, { ...fixes, [rowNo]: cells })} />
          <Card>
            <VStack gap={4}>
              <Heading level={2}>4. Save</Heading>
              <CheckboxInput label="These members gave me this number for membership messages" description="Tick only if it is true. We keep who ticked it and when. Nobody gets a message now, and offers still need each member's own yes." value={agreed} onChange={setAgreed} />
              <HStack gap={2} wrap="wrap">
                <Button label={ready ? `Add ${people(ready)}` : "Nothing to add yet"} variant="primary" isDisabled={ready === 0} onClick={askSave} />
              </HStack>
              {preview.rows.some((r) => r.status === "fix") && <Text type="supporting" color="secondary">Rows that still need fixing are left out. You can download them afterwards, fix them and import that file.</Text>}
            </VStack>
          </Card>
        </>
      )}

      {imports.length > 0 && <PastImports imports={imports} onUndo={askUndo} />}
      {alert.element}
    </VStack>
  );
}

function SavedNote({ saved, onUndo }: { saved: Saved; onUndo: () => void }) {
  const left = [saved.already > 0 && `${saved.already} already here`, saved.toFix > 0 && `${saved.toFix} to fix`].filter(Boolean).join(", ");
  return (
    <Banner
      status="success"
      title={`${people(saved.added)} added${left ? `. Left out: ${left}` : ""}`}
      description="Wrong list? You can undo it for 24 hours."
      endContent={
        <HStack gap={2} wrap="wrap">
          {saved.toFix > 0 && <Button label="Download rows to fix" size="sm" href={`/api/owner/import/${saved.batchId}/rows`} />}
          <Button label="Undo" size="sm" onClick={onUndo} />
          <Button label="See members" size="sm" variant="primary" href="/desk?tab=members" />
        </HStack>
      }
    />
  );
}

function PastImports({ imports, onUndo }: { imports: PastImport[]; onUndo: (id: string, added: number) => void }) {
  return (
    <VStack gap={3}>
      <Heading level={2}>Earlier imports</Heading>
      <List hasDividers>
        {imports.map((b) => (
          <ListItem
            key={b.id}
            label={`${people(b.added)}${b.isUndone ? ", undone" : ""}`}
            description={[formatDateTimeIST(b.createdAt), b.fileName, b.toFix > 0 && `${b.toFix} to fix`].filter(Boolean).join(" · ")}
            endContent={
              <HStack gap={2} wrap="wrap">
                {b.hasRowsToFix && <Button label="Rows to fix" size="sm" variant="ghost" href={`/api/owner/import/${b.id}/rows`} />}
                {b.canUndo && <Button label="Undo" size="sm" onClick={() => onUndo(b.id, b.added)} />}
              </HStack>
            }
          />
        ))}
      </List>
    </VStack>
  );
}
