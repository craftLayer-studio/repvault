"use client";

// Scaffolded from the Astryx `dashboard` template: headline tiles, then charts, then tables.
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Table } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { ArrowDownIcon, ArrowUpIcon } from "@heroicons/react/24/outline";
import { PunchCard } from "./PunchCard";
import { CHURN_RULE_LABELS, formatDateIST, formatINR, waMeLink, type AttendanceDay, type ChurnRule, type DayCount } from "@/domain";
import { post } from "@/lib/client";
import { useAction } from "./useAction";

export type DashboardData = {
  gym: string;
  activeMembers: number;
  expiringIn7: { id: string; name: string; phone: string; planName: string; daysToExpiry: number; endAt: number }[];
  recentlyExpired: number;
  duesTotal: number;
  revenue: { month: number; prevMonthToDate: number; change: number | null; today: number };
  attendance: { trend: DayCount[]; today: number; thisWeek: number; lastWeek: number; change: number | null; hourly: number[] };
  leads: { last30: number; converted: number; open: number };
  atRisk: { id: string; name: string; phone: string; rules: ChurnRule[]; daysSinceLastVisit: number | null; planName: string; daysToExpiry: number; lastAction: string | null; lastActionAt: number | null; card: AttendanceDay[] }[];
  atRiskCount: number;
  messages: { sent: number; skipped: number };
}

/** One figure in the stats strip: label, value, one line of context. Not a card of its own. */
function Stat({ label, value, note, change }: { label: string; value: string; note: string; change?: number | null }) {
  return (
    <VStack gap={1}>
      <Text type="supporting" color="secondary">
        {label}
      </Text>
      <HStack gap={2} vAlign="center">
        <Text size="2xl" weight="semibold" hasTabularNumbers>
          {value}
        </Text>
        {change != null && (
          <HStack gap={0.5} vAlign="center">
            <Icon icon={change >= 0 ? ArrowUpIcon : ArrowDownIcon} size="xsm" color={change >= 0 ? "success" : "error"} />
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {Math.abs(change)}%
            </Text>
          </HStack>
        )}
      </HStack>
      <Text type="supporting" color="secondary">
        {note}
      </Text>
    </VStack>
  );
}

const shortDay = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const hourLabel = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? "am" : "pm"}`;

export function OwnerDashboard({ d }: { d: DashboardData }) {
  const { notice, run } = useAction();
  const [showAllRisk, setShowAllRisk] = useState(false);
  const risk = showAllRisk ? d.atRisk : d.atRisk.slice(0, 8);
  const peak = d.attendance.hourly.map((count, hour) => ({ id: String(hour), hour, count })).filter((h) => h.hour >= 5 && h.hour <= 22);
  const maxPeak = Math.max(1, ...peak.map((p) => p.count));
  const chart = d.attendance.trend.map((t) => ({ day: shortDay(t.date), visits: t.count }));

  return (
    <VStack gap={6}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>Today at {d.gym}</Heading>
          <Text color="secondary">Who to renew, who to rescue, which walk-ins to call.</Text>
        </VStack>
        <Button
          label="Prepare today's reminders"
          variant="primary"
          clickAction={async () => {
            await run(
              () => post<{ sent: number; skippedNoConsent: number; alreadySent: number }>("/api/owner/automations"),
              (r) => `${r.sent} WhatsApp reminders prepared (demo, not sent), ${r.skippedNoConsent} skipped (no consent), ${r.alreadySent} prepared earlier.`,
            );
          }}
        />
      </HStack>
      {notice && <Banner status={notice.status} title={notice.text} endContent={<Link href="/owner/messages">View messages</Link>} />}

      <Card padding={5}>
        <Grid gap={5} columns={{ minWidth: 130, max: 4, repeat: "fit" }}>
          <Stat label="Active members" value={String(d.activeMembers)} note={`${d.recentlyExpired} expired in 30 days`} />
          <VStack gap={1}>
            <Stat label="Revenue this month" value={formatINR(d.revenue.month)} change={d.revenue.change} note={`${formatINR(d.revenue.today)} today`} />
            <Link href="/owner/collections">See who took what</Link>
          </VStack>
          <Stat label="Check-ins today" value={String(d.attendance.today)} change={d.attendance.change} note={`${d.attendance.thisWeek} this week, ${d.attendance.lastWeek} last`} />
          <VStack gap={1}>
            <Stat label="Dues outstanding" value={formatINR(d.duesTotal)} note="Current and expired members" />
            {d.duesTotal > 0 && <Link href="/desk?tab=dues">See who owes</Link>}
          </VStack>
        </Grid>
      </Card>

      <Card>
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <VStack gap={0}>
              <Heading level={2}>Rescue: {d.atRiskCount} going quiet</Heading>
              <Text type="supporting" color="secondary">Last two weeks of check-ins per member; orange is a visit.</Text>
            </VStack>
            <Text type="supporting" color="secondary">WhatsApp in 7 days: {d.messages.sent} prepared (demo, not sent), {d.messages.skipped} held for no consent</Text>
          </HStack>
          {d.atRisk.length === 0 ? (
            <EmptyState title="No one at risk right now" description="Members land here after 7 days away, a 50% drop in visits, or a slow first month." isCompact />
          ) : (
            <List hasDividers edge="flush">
              {risk.map((r) => (
                <ListItem
                  key={r.id}
                  label={r.name}
                  description={
                    <Grid columns={{ minWidth: 190, max: 3, repeat: "fit" }} gap={3} align="center">
                      <VStack gap={0}>
                        <Text type="supporting" color="secondary">{r.planName} · {r.daysToExpiry}d left</Text>
                        {r.rules.map((x) => <Text key={x} type="supporting">{CHURN_RULE_LABELS[x]}</Text>)}
                        {r.lastAction && <Text type="supporting" color="secondary">{r.lastAction === "whatsapp" ? "Nudge logged" : r.lastAction === "call" ? "Called" : r.lastAction} {formatDateIST(r.lastActionAt!)}</Text>}
                      </VStack>
                      <VStack gap={1}>
                        <PunchCard days={r.card} columns={14} hasCaption={false} maxWidth={200} />
                        <Text type="supporting" color="secondary">{r.daysSinceLastVisit == null ? "Never visited" : `Last visit ${r.daysSinceLastVisit} days ago`}</Text>
                      </VStack>
                      <HStack gap={1} wrap="wrap">
                        <Button label="Nudge" size="sm" variant="primary" tooltip="Prepare the 'missed you' WhatsApp (needs offers opt-in)" clickAction={async () => void (await run(() => post<{ result: string }>(`/api/owner/at-risk/${r.id}`, { action: "nudge" }), (x) => (x.result === "sent" ? `Nudge for ${r.name} prepared (demo, not sent)` : x.result === "skipped" ? `${r.name} has not opted in to offers, so no nudge was prepared. Try a call.` : `A nudge for ${r.name} was already prepared today`)))} />
                        <Button label="Call" size="sm" href={`tel:${r.phone}`} onClick={() => void post(`/api/owner/at-risk/${r.id}`, { action: "call" })} />
                        <Button label="Dismiss" size="sm" variant="ghost" clickAction={async () => void (await run(() => post(`/api/owner/at-risk/${r.id}`, { action: "dismissed" }), `${r.name} hidden for 7 days`))} />
                      </HStack>
                    </Grid>
                  }
                />
              ))}
            </List>
          )}
          {d.atRisk.length > 8 && (
            <HStack>
              <Button label={showAllRisk ? "Show the top 8" : `Show all ${d.atRisk.length}`} variant="ghost" size="sm" onClick={() => setShowAllRisk((v) => !v)} />
            </HStack>
          )}
        </VStack>
      </Card>

      <Grid gap={4} columns={{ minWidth: 340, max: 2, repeat: "fit" }}>
        <Card>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={2}>Renew: {d.expiringIn7.length} this week</Heading>
              <Link href="/desk">Open front desk</Link>
            </HStack>
            <Table
              data={d.expiringIn7}
              idKey="id"
              density="compact"
              emptyState={<EmptyState title="Nobody expires this week" isCompact />}
              columns={[
                { key: "name", header: "Member", renderCell: (m) => <VStack gap={0}><Text type="label">{m.name}</Text><Text type="supporting" color="secondary">{m.planName}</Text></VStack> },
                { key: "endAt", header: "Ends", renderCell: (m) => (m.daysToExpiry === 0 ? <Badge label="Today" variant="error" /> : `${formatDateIST(m.endAt)} (${m.daysToExpiry}d)`) },
                { key: "phone", header: "", renderCell: (m) => <Button label="WhatsApp" size="sm" href={waMeLink(m.phone, `Hi ${m.name.split(" ")[0]}, your ${d.gym} membership ends on ${formatDateIST(m.endAt)}. Shall I renew it for you?`)} target="_blank" rel="noopener noreferrer" /> },
              ]}
            />
          </VStack>
        </Card>
        <Card>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={2}>Call: {d.leads.open} open walk-ins</Heading>
              <Link href="/desk">See leads</Link>
            </HStack>
            <Text color="secondary">
              {d.leads.last30} trial passes in 30 days, {d.leads.converted} converted to members. Open leads wait under Walk-in leads
              on the front desk, with their WhatsApp opt-ins.
            </Text>
            <HStack>
              <Button label="Open walk-in leads" href="/desk?tab=leads" />
            </HStack>
          </VStack>
        </Card>
      </Grid>

      <Grid gap={4} columns={{ minWidth: 320, max: 2, repeat: "fit" }}>
        <Card>
          <VStack gap={4}>
            <Heading level={3}>Attendance, last 14 days</Heading>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={chart} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: "var(--color-text-secondary)", fontSize: 11 }} interval={1} />
                <YAxis allowDecimals={false} tick={{ fill: "var(--color-text-secondary)", fontSize: 11 }} />
                <Tooltip cursor={{ fill: "var(--color-background-muted)" }} contentStyle={{ background: "var(--color-background-surface)", border: "none", borderRadius: "var(--radius-container)" }} />
                <Bar dataKey="visits" name="Check-ins" fill="var(--color-accent)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </VStack>
        </Card>
        <Card>
          <VStack gap={3}>
            <Heading level={3}>Peak hours, last 4 weeks</Heading>
            <Table
              data={peak}
              idKey="id"
              density="compact"
              dividers="none"
              columns={[
                { key: "hour", header: "Hour", renderCell: (p) => hourLabel(p.hour) },
                { key: "count", header: "Check-ins", renderCell: (p) => <ProgressBar label={`${hourLabel(p.hour)}: ${p.count} check-ins`} isLabelHidden value={p.count} max={maxPeak} /> },
              ]}
            />
          </VStack>
        </Card>
      </Grid>

    </VStack>
  );
}
