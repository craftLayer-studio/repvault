import { CARRY_DAYS, DAY_MS, parseIstDateKey, startOfDayIST, startOfMonthIST } from "@/domain";

/** The longest report made at once. */
const MAX_REPORT_DAYS = 92;

const readDay = (value: unknown): number | null => (typeof value === "string" ? parseIstDateKey(value) : null);

/** The day to close from the page address; today when it is missing, not a date, or a day nobody can close. */
export function closeDayFrom(asked: unknown, now = Date.now()): number {
  const today = startOfDayIST(now);
  const day = readDay(asked);
  return day !== null && day <= today && day >= today - CARRY_DAYS * DAY_MS ? day : today;
}

export type DayRange = { from: number; to: number };

/** The days of a report from the page address, in order, never after today and at most 92 days long. */
export function reportRange(asked: { from?: unknown; to?: unknown }, now = Date.now()): DayRange & { presets: ({ label: string } & DayRange)[] } {
  const today = startOfDayIST(now);
  const [first, last] = [asked.from, asked.to].map((v) => Math.min(today, readDay(v) ?? today)).sort((a, b) => a - b);
  return {
    from: Math.max(first, last - (MAX_REPORT_DAYS - 1) * DAY_MS),
    to: last,
    presets: [
      { label: "Today", from: today, to: today },
      { label: "Yesterday", from: today - DAY_MS, to: today - DAY_MS },
      { label: "Last 7 days", from: today - 6 * DAY_MS, to: today },
      { label: "This month", from: startOfMonthIST(today), to: today },
    ],
  };
}
