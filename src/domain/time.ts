/** India Standard Time is UTC+5:30 all year (no daylight saving). */
export const IST_OFFSET_MINUTES = 330;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Epoch ms of the most recent IST midnight at or before `now`. */
export function startOfDayIST(now: number): number {
  const offsetMs = IST_OFFSET_MINUTES * MINUTE_MS;
  return Math.floor((now + offsetMs) / DAY_MS) * DAY_MS - offsetMs;
}

/** Whole IST calendar days from a to b (b later is positive). */
export function calendarDaysBetween(a: number, b: number): number {
  return Math.round((startOfDayIST(b) - startOfDayIST(a)) / DAY_MS);
}

/** "2026-11-25" for the IST calendar day containing `at`. */
export function istDateKey(at: number): string {
  return new Date(at + IST_OFFSET_MINUTES * MINUTE_MS).toISOString().slice(0, 10);
}

/** Epoch ms of IST midnight for a "YYYY-MM-DD" key, or null if malformed. */
export function parseIstDateKey(key: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const ms = Date.parse(`${key}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return ms - IST_OFFSET_MINUTES * MINUTE_MS;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** IST midnight of a real calendar date, or null when there is no such date (31 February). */
function calendarDay(year: number, month: number, day: number): number | null {
  if (year < 2000 || year > 2100) return null;
  const at = new Date(Date.UTC(year, month - 1, day));
  if (at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
  return at.getTime() - IST_OFFSET_MINUTES * MINUTE_MS;
}

/**
 * A date as people type it in a register or a sheet, always day first: 5/1/2027, 05-01-27, 5 Jan 2027,
 * or 2027-01-05. A time after the date is ignored. Null when it cannot be read as a real date.
 */
export function parseDayFirst(text: string): number | null {
  const t = text.trim().replace(/[T ]\d{1,2}:\d{2}(:\d{2})?.*$/, "").replace(/\s*([/.-])\s*/g, "$1");
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (iso) return calendarDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const m = /^(\d{1,2})[/. -](\d{1,2}|[a-z]{3,9})[/. -](\d{4}|\d{2})$/i.exec(t);
  if (!m) return null;
  const month = /^\d/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
  return month === 0 ? null : calendarDay(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), month, Number(m[1]));
}

/** Epoch ms of the first instant of the IST calendar month containing `at`. */
export function startOfMonthIST(at: number): number {
  const key = istDateKey(at);
  return parseIstDateKey(`${key.slice(0, 7)}-01`)!;
}

export function formatDateIST(at: number): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(at);
}

export function formatTimeIST(at: number): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(at);
}

export function formatDateTimeIST(at: number): string {
  return `${formatDateIST(at)}, ${formatTimeIST(at)}`;
}
