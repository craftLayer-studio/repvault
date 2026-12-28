"use client";

// Front desk: Astryx `table-filter` page pattern (filter bar over a dense Table) with tabs.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Link } from "@astryxdesign/core/Link";
import { Table } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { CONSENT_TEXT, formatDateIST, formatINR, formatPhone, formatTimeIST, normalizeIndianPhone, pageLinkText, waMeLink, type LeadStage, type MembershipStatus } from "@/domain";
import { post } from "@/lib/client";
import { DuesTab, type DuesPerson } from "./DuesTab";
import { STATUS_BADGE } from "./MemberPage";
import { MoneyPanel, PaperNotice, type FreshPapers, type MoneyTask } from "./MoneyPanel";
import { SellPanel, type Desk } from "./SellPanel";
import { useAction } from "./useAction";

export type DeskMember = {
  id: string;
  name: string;
  phone: string;
  lastVisitAt: number | null;
  /** The member's own page, for staff to pass on. */
  memberUrl: string;
  needsNotice: boolean;
  memberCode: string | null;
  batchLabel: string | null;
  notes: string | null;
  /** Everything the member owes, over current and expired memberships. */
  duesPaise: number;
  membership: { id: string; planName: string; status: MembershipStatus; endAt: number; daysToExpiry: number; frozenUntil: number | null } | null;
}
export type DeskLead = {
  id: string;
  name: string;
  phone: string;
  goal: string | null;
  stage: LeadStage;
  createdAt: number;
  trialCode: string | null;
  trialUntil: number | null;
  trialUsed: boolean;
  consent: { service: boolean; marketing: boolean };
}
export type DeskVisit = {
  id: string;
  at: number;
  method: "self_qr" | "desk" | "trial";
  name: string;
  kind: "lead" | "member";
}

const STAGE: Record<LeadStage, { label: string; variant: "info" | "warning" | "success" | "neutral" | "error" }> = {
  new: { label: "New", variant: "info" },
  contacted: { label: "Contacted", variant: "neutral" },
  visited: { label: "Trial visited", variant: "warning" },
  converted: { label: "Converted", variant: "success" },
  lost: { label: "Lost", variant: "error" },
};
type CheckInReply = { result: "checked_in" | "already" } | { result: "expired"; planName: string | null } | { result: "frozen"; backOn: number };

/** Why the server refused a check-in, in the desk's words; null when the person is in. */
function refusal(name: string, r: CheckInReply): string | null {
  if (r.result === "frozen") return `${name} cannot check in: the membership is frozen. They can train again from ${formatDateIST(r.backOn)}.`;
  if (r.result === "expired") return r.planName ? `${name} cannot check in: membership expired. Renew first.` : `${name} cannot check in: the trial pass has ended. Sell a plan first.`;
  return null;
}

const METHOD = { self_qr: "Entrance QR", desk: "Desk", trial: "Trial pass" } as const;

type Panel = MoneyTask | { kind: "freeze"; id: string; name: string } | null;

export function DeskApp({ desk, initialTab = "live", visits, members, dues, leads }: { desk: Desk; initialTab?: string; visits: DeskVisit[]; members: DeskMember[]; dues: DuesPerson[]; leads: DeskLead[] }) {
  const router = useRouter();
  const [tab, setTab] = useState(initialTab);
  const { notice, run } = useAction();
  const [panel, setPanelState] = useState<Panel>(null);
  const [fresh, setFresh] = useState<FreshPapers | null>(null);
  const { gym } = desk;
  /** The panel opens above the list, so bring it into view on a phone. */
  const setPanel = (p: Panel) => {
    setPanelState(p);
    if (!p) return;
    setFresh(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const done = (papers: FreshPapers | null) => {
    setPanelState(null);
    setFresh(papers);
  };

  // Live view: re-fetch server data every 10 seconds.
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [router]);

  const openLeads = leads.filter((l) => l.stage !== "lost" && l.stage !== "converted");
  const checkIn = (m: { id: string; name: string }) =>
    run(
      async () => {
        const r = await post<CheckInReply>("/api/staff/checkin", { customerId: m.id });
        const why = refusal(m.name, r);
        if (why) throw new Error(why);
        return r;
      },
      (r) => (r.result === "checked_in" ? `${m.name} checked in` : `${m.name} was already checked in`),
    );

  const panelView = panel && (
    <>
      {panel.kind !== "freeze" && <MoneyPanel task={panel} desk={desk} run={run} onDone={done} onCancel={() => setPanel(null)} />}
      {panel.kind === "freeze" && <FreezePanel name={panel.name} onCancel={() => setPanel(null)} onSubmit={async (days) => { const r = await run(() => post("/api/staff/freeze", { membershipId: panel.id, days }), `Membership frozen for ${days} days; end date moved out`); if (r) setPanel(null); }} />}
    </>
  );

  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>Front desk</Heading>
          <Text color="secondary">{gym} · live, refreshes every 10 seconds</Text>
        </VStack>
        <HStack gap={2}>
          <Badge label={`${visits.length} in today`} variant="success" />
          <Badge label={`${openLeads.length} open leads`} variant="info" />
        </HStack>
      </HStack>
      {notice && <Banner status={notice.status} title={notice.text} />}
      {fresh && <PaperNotice fresh={fresh} gym={gym} />}
      {panelView}
      <TabList value={tab} onChange={setTab} hasDivider>
        <Tab value="live" label="Live attendance" />
        <Tab value="members" label="Members" />
        <Tab value="dues" label={`Dues (${dues.length})`} />
        <Tab value="leads" label={`Walk-in leads (${openLeads.length})`} />
        <Tab value="new" label="New member" />
      </TabList>

      {tab === "live" && (
        <Table
          data={visits}
          idKey="id"
          emptyState={<EmptyState title="No check-ins yet today" description="Members appear here the moment they scan the entrance QR." isCompact />}
          columns={[
            { key: "at", header: "Time", renderCell: (v) => formatTimeIST(v.at) },
            { key: "name", header: "Name" },
            { key: "kind", header: "Type", renderCell: (v) => (v.kind === "lead" ? <Badge label="Trial" variant="warning" /> : <Badge label="Member" />) },
            { key: "method", header: "Via", renderCell: (v) => METHOD[v.method] },
          ]}
        />
      )}
      {tab === "members" && <MembersTab gym={gym} members={members} dues={dues} onCheckIn={checkIn} setPanel={setPanel} />}
      {tab === "dues" && <DuesTab gym={gym} dues={dues} isOwner={desk.isOwner} onTask={setPanel} />}
      {tab === "leads" && (
        leads.length === 0 ? (
          <EmptyState title="No walk-in leads yet" description="Leads appear when someone claims a trial on the walk-in QR." isCompact />
        ) : (
          <List hasDividers density="compact" edge="flush">
            {leads.map((l) => (
              <ListItem
                key={l.id}
                label={l.name}
                description={
                  <Grid columns={{ minWidth: 220, max: 2, repeat: "fit" }} gap={2} align="center">
                    <VStack gap={1}>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Badge {...STAGE[l.stage]} />
                        <Text type="supporting" color="secondary" hasTabularNumbers>{formatPhone(l.phone)}</Text>
                      </HStack>
                      <Text type="supporting" color="secondary">
                        {l.goal ?? "No goal given"} · trial {l.trialCode ?? "none"}{l.trialUntil ? ` for ${formatDateIST(l.trialUntil - 1)}${l.trialUsed ? ", used" : ""}` : ""}
                      </Text>
                      <Text type="supporting" color="secondary">
                        WhatsApp opt-in: {[l.consent.service && "updates", l.consent.marketing && "offers"].filter(Boolean).join(", ") || "none"}
                      </Text>
                    </VStack>
                    {l.stage !== "converted" && (
                      <HStack gap={1} wrap="wrap">
                        <Button label="Check in" size="sm" clickAction={async () => void (await checkIn(l))} />
                        <Button label="Sell plan" size="sm" variant="primary" onClick={() => setPanel({ kind: "sell", id: l.id, name: l.name, phone: l.phone, prevEndAt: null })} />
                        <Button label="WhatsApp" size="sm" href={waMeLink(l.phone, `Hi ${l.name.split(" ")[0]}, this is ${gym}. How was your trial?`)} target="_blank" rel="noopener noreferrer" />
                        {l.stage !== "contacted" && l.stage !== "lost" && <Button label="Contacted" size="sm" variant="ghost" clickAction={() => run(() => post(`/api/staff/leads/${l.id}`, { stage: "contacted" }), `${l.name} marked contacted`).then(() => undefined)} />}
                        {l.stage !== "lost" && <Button label="Lost" size="sm" variant="ghost" clickAction={() => run(() => post(`/api/staff/leads/${l.id}`, { stage: "lost" }), `${l.name} marked lost`).then(() => undefined)} />}
                      </HStack>
                    )}
                  </Grid>
                }
              />
            ))}
          </List>
        )
      )}
      {tab === "new" && <NewMemberForm desk={desk} onDone={(papers) => { done(papers); setTab("members"); }} run={run} />}
    </VStack>
  );
}

function MembersTab({ gym, members, dues, onCheckIn, setPanel }: { gym: string; members: DeskMember[]; dues: DuesPerson[]; onCheckIn: (m: DeskMember) => unknown; setPanel: (p: Panel) => void }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const digits = s.replace(/\D/g, "");
    return members.filter((m) => {
      const words = [m.name, m.memberCode, m.batchLabel, m.notes].join(" ").toLowerCase();
      if (s && !words.includes(s) && !(digits.length >= 3 && m.phone.includes(digits))) return false;
      const st = m.membership?.status;
      if (filter === "expiring") return st === "expiring";
      if (filter === "expired") return st === "expired";
      if (filter === "dues") return m.duesPaise > 0;
      if (filter === "active") return st === "active" || st === "expiring" || st === "frozen";
      return true;
    });
  }, [members, q, filter]);
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <TextInput label="Search" isLabelHidden placeholder="Search name, phone or code" startIcon="search" value={q} onChange={setQ} hasClear width={320} />
        <SegmentedControl label="Filter members" value={filter} onChange={setFilter}>
          <SegmentedControlItem value="all" label="All" />
          <SegmentedControlItem value="active" label="Active" />
          <SegmentedControlItem value="expiring" label="Expiring" />
          <SegmentedControlItem value="expired" label="Expired" />
          <SegmentedControlItem value="dues" label="Dues" />
        </SegmentedControl>
      </HStack>
      {rows.length === 0 ? (
        <EmptyState title="No members match" description="Clear the search or pick another filter." isCompact />
      ) : (
        <List hasDividers density="compact" edge="flush">
          {rows.map((m) => (
            <ListItem
              key={m.id}
              label={<Link href={`/desk/members/${m.id}`}>{m.name}</Link>}
              description={
                <Grid columns={{ minWidth: 220, max: 2, repeat: "fit" }} gap={2} align="center">
                  <VStack gap={1}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      {m.membership ? <Badge {...STATUS_BADGE[m.membership.status]} /> : <Badge label="No plan" />}
                      <Text type="supporting" color="secondary" hasTabularNumbers>{formatPhone(m.phone)}</Text>
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {m.membership ? `${m.membership.planName} · ${m.membership.status === "expired" ? "ended" : "till"} ${formatDateIST(m.membership.endAt)}${m.membership.status !== "expired" ? ` (${m.membership.daysToExpiry}d)` : ""}` : "No membership"} · last visit {m.lastVisitAt ? formatDateIST(m.lastVisitAt) : "never"}
                    </Text>
                    {(m.memberCode || m.batchLabel || m.notes) && <Text type="supporting" color="secondary">{[m.memberCode && `Code ${m.memberCode}`, m.batchLabel && `Batch ${m.batchLabel}`, m.notes].filter(Boolean).join(" · ")}</Text>}
                    {m.membership?.frozenUntil && <Text type="supporting" color="secondary">Cannot check in. Back on {formatDateIST(m.membership.frozenUntil)}</Text>}
                    {m.duesPaise > 0 && <Text type="supporting" color="accent" weight="semibold">{formatINR(m.duesPaise)} due</Text>}
                  </VStack>
                  <HStack gap={1} wrap="wrap">
                    <Button label="Check in" size="sm" variant="primary" clickAction={async () => void (await onCheckIn(m))} isDisabled={m.membership?.status === "expired"} />
                    <Button label={m.membership ? "Renew" : "Sell plan"} size="sm" onClick={() => setPanel({ kind: "sell", id: m.id, name: m.name, phone: m.phone, prevEndAt: m.membership?.endAt ?? null })} />
                    {m.duesPaise > 0 && <Button label="Take payment" size="sm" onClick={() => setPanel({ kind: "pay", id: m.id, name: m.name, phone: m.phone, lines: dues.find((d) => d.customerId === m.id)?.lines ?? [] })} />}
                    {m.membership && (m.membership.status === "active" || m.membership.status === "expiring") && <Button label="Freeze" size="sm" variant="ghost" onClick={() => setPanel({ kind: "freeze", id: m.membership!.id, name: m.name })} />}
                    {m.phone.startsWith("+") && <Button label="WhatsApp their page" size="sm" variant="ghost" href={waMeLink(m.phone, pageLinkText({ name: m.name, gym, link: m.memberUrl, needsNotice: m.needsNotice }))} target="_blank" rel="noopener noreferrer" />}
                  </HStack>
                </Grid>
              }
            />
          ))}
        </List>
      )}
    </VStack>
  );
}

function FreezePanel({ name, onSubmit, onCancel }: { name: string; onSubmit: (days: number) => Promise<unknown>; onCancel: () => void }) {
  const [days, setDays] = useState(7);
  return (
    <Card>
      <VStack gap={4}>
        <Heading level={3}>Freeze {name}&apos;s membership</Heading>
        <NumberInput label="Days" description="For travel or injury. The end date moves out by the same number of days." value={days} onChange={setDays} min={1} max={30} isIntegerOnly hasNumberSteppers />
        <HStack gap={2}>
          <Button label="Freeze" variant="primary" clickAction={() => onSubmit(days).then(() => undefined)} />
          <Button label="Cancel" variant="ghost" onClick={onCancel} />
        </HStack>
      </VStack>
    </Card>
  );
}

function NewMemberForm({ desk, onDone, run }: { desk: Desk; onDone: (papers: FreshPapers) => void; run: ReturnType<typeof useAction>["run"] }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [service, setService] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [sharesPhone, setSharesPhone] = useState(false);
  const [key, setKey] = useState(0);
  return (
    <Grid columns={{ minWidth: 320, max: 2, repeat: "fit" }} gap={4}>
      <Card>
        <VStack gap={4}>
          <Heading level={3}>Member details</Heading>
          <TextInput label="Name" value={name} onChange={setName} isRequired />
          <TextInput label="Mobile number" type="tel" inputMode="tel" value={phone} onChange={setPhone} isRequired />
          <CheckboxInput label="Someone else in the family uses this number" value={sharesPhone} onChange={setSharesPhone} />
          <Text type="label">Consent (ask the member; leave unticked if they say no)</Text>
          <CheckboxInput label={CONSENT_TEXT.service} value={service} onChange={setService} />
          <CheckboxInput label={CONSENT_TEXT.marketing} value={marketing} onChange={setMarketing} />
        </VStack>
      </Card>
      <SellPanel
        key={key}
        title="Plan and payment"
        who={name.trim() || "the new member"}
        prevEndAt={null}
        desk={desk}
        blocked={name.trim() && phone.trim() ? null : "Enter the name and mobile number first."}
        onCancel={() => { setName(""); setPhone(""); setService(false); setMarketing(false); setSharesPhone(false); setKey((k) => k + 1); }}
        onSubmit={async (sale) => {
          const r = await run(
            () => post<{ papers: FreshPapers["papers"] }>("/api/staff/sell", { newCustomer: { name, phone, consentService: service, consentMarketing: marketing, sharesPhone }, ...sale }),
            `${name} added`,
          );
          if (r) onDone({ name, phone: normalizeIndianPhone(phone) ?? "", papers: r.papers });
        }}
      />
    </Grid>
  );
}
