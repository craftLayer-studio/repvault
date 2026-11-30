import { DAY_MS, istDateKey, startOfDayIST } from "./time";

export interface AttendanceDay {
  /** IST calendar day, "YYYY-MM-DD". */
  date: string;
  visited: boolean;
  isToday: boolean;
}

/**
 * The punch card: one cell per IST calendar day for the last `days` days, oldest first, ending today.
 * Several check-ins on one day stamp the same cell once.
 */
export function attendanceDays(visitTimes: readonly number[], nowMs: number, days = 28): AttendanceDay[] {
  const visited = new Set(visitTimes.map(istDateKey));
  const today = startOfDayIST(nowMs);
  return Array.from({ length: days }, (_, i) => {
    const date = istDateKey(today - (days - 1 - i) * DAY_MS);
    return { date, visited: visited.has(date), isToday: i === days - 1 };
  });
}

/** Whole days since the last stamped cell, or null when the card is empty. */
export function daysSinceLastStamp(card: readonly AttendanceDay[]): number | null {
  for (let i = card.length - 1; i >= 0; i--) if (card[i].visited) return card.length - 1 - i;
  return null;
}

/** "9 visits in 4 weeks · last visit 6 days ago" (screen-reader summary and caption). */
export function describeCard(card: readonly AttendanceDay[]): string {
  const visits = card.filter((d) => d.visited).length;
  const weeks = Math.round(card.length / 7);
  const since = daysSinceLastStamp(card);
  const last = since === null ? "no visits" : since === 0 ? "last visit today" : since === 1 ? "last visit yesterday" : `last visit ${since} days ago`;
  return `${visits} ${visits === 1 ? "visit" : "visits"} in ${weeks} weeks · ${last}`;
}
