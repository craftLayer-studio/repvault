"use client";

// RepVault wordmark: a six-of-nine stamped punch card and the name. Geometry only; colours are tokens.
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Link } from "@astryxdesign/core/Link";
import { Icon } from "@astryxdesign/core/Icon";
import type { SVGProps } from "react";

const STAMPED = [0, 1, 2, 3, 4, 6];

/** The mark: a 3x3 punch card with six days stamped. An icon component for Astryx `Icon`. */
function PunchMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 26 26" aria-hidden="true" focusable="false" {...props}>
      {Array.from({ length: 9 }, (_, i) => {
        const x = (i % 3) * 9;
        const y = Math.floor(i / 3) * 9;
        return STAMPED.includes(i) ? (
          <rect key={i} x={x} y={y} width={8} height={8} rx={1.5} fill="var(--color-accent)" />
        ) : (
          <rect key={i} x={x + 0.75} y={y + 0.75} width={6.5} height={6.5} rx={1.2} fill="none" stroke="var(--color-text-secondary)" strokeWidth={1.3} />
        );
      })}
    </svg>
  );
}

export function Wordmark({ href = "/", label = "RepVault", size = "lg" }: { href?: string | null; label?: string; size?: "lg" | "xl" }) {
  const mark = (
    <HStack gap={2} vAlign="center">
      <Icon icon={PunchMark} size={size === "xl" ? "lg" : "md"} color="inherit" />
      {label && (
        <Text type="body" size={size} weight="bold">
          {label}
        </Text>
      )}
    </HStack>
  );
  return href ? (
    <Link href={href} color="primary" label={label}>
      {mark}
    </Link>
  ) : (
    mark
  );
}
