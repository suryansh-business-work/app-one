const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** `7:05` for hours and minutes, the way a clock shows them. */
export function clockTime(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/** `7:05:09`, for the running timer. */
export const timer = (ms: number): string => `${clockTime(ms)}:${String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, '0')}`;

/** A day as a date at noon UTC, where no time zone moves it to another day. */
export const dayDate = (day: string): Date => new Date(`${day}T12:00:00Z`);

export const addDays = (day: string, days: number): string => new Date(dayDate(day).getTime() + days * DAY).toISOString().slice(0, 10);

/** The first and last day of a day's month. */
export function monthOf(day: string): { from: string; to: string } {
  const from = `${day.slice(0, 7)}-01`;
  const next = `${addDays(from, 31).slice(0, 7)}-01`;
  return { from, to: addDays(next, -1) };
}

/** The day `months` months away, on the first of that month. */
export function addMonths(day: string, months: number): string {
  const date = dayDate(`${day.slice(0, 7)}-01`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

/** Monday of the day's week. */
export const weekStart = (day: string): string => addDays(day, -((dayDate(day).getUTCDay() + 6) % 7));

/** The calendar day of a moment in a time zone (the computer's own for a name the system does not know). */
export function dayIn(at: number, timeZone: string): string {
  const { year, month, day } = partsIn(at, timeZone);
  return `${year}-${month}-${day}`;
}

/** Year, month, day, weekday, hour and minute of a moment in a time zone. */
export function partsIn(at: number, timeZone: string): Record<'year' | 'month' | 'day' | 'weekday' | 'hour' | 'minute', string> {
  const parts = format(timeZone).formatToParts(at);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value])) as ReturnType<typeof partsIn>;
}

const formats = new Map<string, Intl.DateTimeFormat>();

function format(timeZone: string): Intl.DateTimeFormat {
  const known = formats.get(timeZone);
  if (known) return known;
  const options = { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  let made: Intl.DateTimeFormat;
  try {
    made = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
  } catch {
    made = new Intl.DateTimeFormat('en-US', options);
  }
  formats.set(timeZone, made);
  return made;
}
