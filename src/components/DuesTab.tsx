"use client";

import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { DUE_GROUPS, duesText, formatDateIST, formatINR, waMeLink, type DueGroup } from "@/domain";
import type { DueLineView } from "./PayPanel";
import type { MoneyTask } from "./MoneyPanel";

export type DuesPerson = { customerId: string; name: string; phone: string; memberUrl: string; duesPaise: number; late: number; group: DueGroup; lines: DueLineView[] };

/** Everyone who owes money, latest first, on current and ended plans. */
export function DuesTab({ gym, dues, isOwner, onTask }: { gym: string; dues: DuesPerson[]; isOwner: boolean; onTask: (t: MoneyTask) => void }) {
  if (dues.length === 0) return <EmptyState title="Nobody owes anything" description="When a sale is not paid in full, the rest shows here until it is paid." isCompact />;
  const total = dues.reduce((s, d) => s + d.duesPaise, 0);
  return (
    <VStack gap={5}>
      <Text weight="semibold" hasTabularNumbers>{`${formatINR(total)} due from ${dues.length} ${dues.length === 1 ? "member" : "members"}`}</Text>
      {DUE_GROUPS.map((g) => {
        const people = dues.filter((d) => d.group === g.key);
        if (people.length === 0) return null;
        return (
          <VStack key={g.key} gap={2}>
            <HStack hAlign="between" vAlign="center" gap={2}>
              <Heading level={2}>{g.label}</Heading>
              <Text color="secondary" hasTabularNumbers>{formatINR(people.reduce((s, d) => s + d.duesPaise, 0))}</Text>
            </HStack>
            <List hasDividers density="compact" edge="flush">
              {people.map((d) => (
                <ListItem
                  key={d.customerId}
                  label={<Link href={`/desk/members/${d.customerId}`}>{d.name}</Link>}
                  description={
                    <Grid columns={{ minWidth: 220, max: 2, repeat: "fit" }} gap={2} align="center">
                      <VStack gap={1}>
                        <Text color="accent" weight="semibold" hasTabularNumbers>{formatINR(d.duesPaise)}</Text>
                        {d.lines.map((l) => (
                          <Text key={l.membershipId} type="supporting" color="secondary">{`${formatINR(l.duePaise)} on ${l.planName}, due ${formatDateIST(l.dueDay)}`}</Text>
                        ))}
                      </VStack>
                      <HStack gap={1} wrap="wrap">
                        <Button label="Take payment" size="sm" variant="primary" onClick={() => onTask({ kind: "pay", id: d.customerId, name: d.name, phone: d.phone, lines: d.lines })} />
                        {d.phone.startsWith("+") && <Button label="Ask on WhatsApp" size="sm" href={waMeLink(d.phone, duesText({ name: d.name, gym, amount: d.duesPaise, link: d.memberUrl }))} target="_blank" rel="noopener noreferrer" />}
                        {isOwner && <Button label="Write off" size="sm" variant="ghost" onClick={() => onTask({ kind: "write_off", name: d.name, line: d.lines[0] })} />}
                      </HStack>
                    </Grid>
                  }
                />
              ))}
            </List>
          </VStack>
        );
      })}
    </VStack>
  );
}
