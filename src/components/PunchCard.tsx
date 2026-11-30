"use client";

// The RepVault signature: attendance drawn as a gym punch card. One cell per day, stamped in the
// accent colour when the member checked in, an empty outline when they did not, today ringed.
// Pure geometry in SVG; every colour is a theme token.
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { describeCard, type AttendanceDay } from "@/domain";

const CELL = 10;
const GAP = 3;

export function PunchCard({
  days,
  columns = 7,
  caption,
  hasCaption = true,
  maxWidth = 280,
}: {
  days: readonly AttendanceDay[];
  /** 7 draws weeks as rows; days.length draws one strip. */
  columns?: number;
  caption?: string;
  hasCaption?: boolean;
  maxWidth?: number;
}) {
  const rows = Math.ceil(days.length / columns);
  const w = columns * CELL + (columns - 1) * GAP;
  const h = rows * CELL + (rows - 1) * GAP;
  const summary = caption ?? describeCard(days);
  return (
    <VStack gap={2} width="100%" maxWidth={maxWidth}>
      <svg viewBox={`-1 -1 ${w + 2} ${h + 2}`} width="100%" role="img" aria-label={`Attendance: ${summary}`}>
        {days.map((d, i) => {
          const x = (i % columns) * (CELL + GAP);
          const y = Math.floor(i / columns) * (CELL + GAP);
          return (
            <rect
              key={d.date}
              x={x + (d.visited ? 0 : 0.6)}
              y={y + (d.visited ? 0 : 0.6)}
              width={d.visited ? CELL : CELL - 1.2}
              height={d.visited ? CELL : CELL - 1.2}
              rx={2}
              fill={d.visited ? "var(--color-accent)" : "none"}
              stroke={d.isToday ? "var(--color-text-primary)" : d.visited ? "none" : "var(--color-border-emphasized)"}
              strokeWidth={d.isToday ? 1.4 : 1.2}
            >
              <title>{`${d.date}${d.visited ? ": checked in" : ""}${d.isToday ? " (today)" : ""}`}</title>
            </rect>
          );
        })}
      </svg>
      {hasCaption && (
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {summary}
        </Text>
      )}
    </VStack>
  );
}
