import { uiLocale } from './i18n/texts.ts';
/**
 * Calendar arithmetic on day keys (`YYYY-MM-DD`) and month keys (`YYYY-MM`) for every portal that counts days
 * (leave, payroll, calendars). Keys are plain calendar dates computed in UTC, so the viewer's zone never shifts
 * a day. The server has the same helpers (`portal_engine::calendar`).
 */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, '0');

/** `{ year, month, day }` of a real calendar date, or null. */
export function parseDay(key: string): { year: number; month: number; day: number } | null {
  const m = DAY.exec(key);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export const isDay = (key: string): boolean => parseDay(key) !== null;

export function parseMonth(key: string): { year: number; month: number } | null {
  const m = MONTH.exec(key);
  if (!m) return null;
  const [year, month] = [Number(m[1]), Number(m[2])];
  return month >= 1 && month <= 12 ? { year, month } : null;
}

export const monthKey = (year: number, month: number): string => `${year}-${pad(month)}`;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function utc(key: string): Date | null {
  const p = parseDay(key);
  return p ? new Date(Date.UTC(p.year, p.month - 1, p.day)) : null;
}

const keyOf = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** The day key `days` after (or before) `key`; `key` itself when it is not a date. */
export function addDays(key: string, days: number): string {
  const d = utc(key);
  if (!d) return key;
  d.setUTCDate(d.getUTCDate() + days);
  return keyOf(d);
}

/** 0 = Sunday … 6 = Saturday, or -1 for a key that is not a date. */
export const weekdayOf = (key: string): number => utc(key)?.getUTCDay() ?? -1;

/** Every day from `from` to `to`, both included (at most 400). Empty when backwards. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  if (!isDay(from) || !isDay(to)) return out;
  for (let k = from; k <= to && out.length < 400; k = addDays(k, 1)) out.push(k);
  return out;
}

export const calendarDays = (from: string, to: string): number => eachDay(from, to).length;

/** Day counts (leave) are kept in halves and quarters: two decimals keep a monthly share of 1.25 exact. */
export const roundDays = (days: number): number => Math.round(days * 100) / 100;

/** Weekday names as settings store them ('sun' … 'sat') to [weekdayOf] numbers; unknown names are skipped. */
export const weekdayNumbers = (names: readonly string[]): number[] =>
  names.map((n) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(n)).filter((i) => i >= 0);

/** Is `key` a working day: not a weekly day off (weekday numbers) and not a holiday? */
export const isWorkingDay = (key: string, weeklyOffs: readonly number[], holidays: readonly string[]): boolean =>
  isDay(key) && !weeklyOffs.includes(weekdayOf(key)) && !holidays.includes(key);

/** The working days from `from` to `to` and how much of each a request takes (1, or 0.5 for a half day). */
export function workingDays(from: string, to: string, halfDay: boolean, weeklyOffs: readonly number[], holidays: readonly string[]): Array<[string, number]> {
  return eachDay(from, to).filter((k) => isWorkingDay(k, weeklyOffs, holidays)).map((k): [string, number] => [k, halfDay ? 0.5 : 1]);
}

/** The total of [workingDays]. */
export const totalDays = (days: ReadonlyArray<readonly [string, number]>): number => roundDays(days.reduce((sum, [, d]) => sum + d, 0));

export function shiftMonth(month: string, by: number): string {
  const p = parseMonth(month);
  if (!p) return month;
  const index = p.year * 12 + p.month - 1 + by;
  return monthKey(Math.floor(index / 12), (index % 12) + 1);
}

export const monthOf = (day: string): string => day.slice(0, 7);
export const firstDayOf = (month: string): string => `${month}-01`;
export function lastDayOf(month: string): string {
  const p = parseMonth(month);
  return p ? `${month}-${pad(daysInMonth(p.year, p.month))}` : month;
}

/** Today in the viewer's zone, as a day key. */
export function todayKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Do the ranges [a1, a2] and [b1, b2] share a day? */
export const overlaps = (a1: string, a2: string, b1: string, b2: string): boolean => a1 <= b2 && b1 <= a2;

/** "December 2026". */
export function formatMonth(month: string): string {
  const p = parseMonth(month);
  if (!p) return month;
  return new Intl.DateTimeFormat(uiLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(p.year, p.month - 1, 1)));
}

/** Short weekday names, Monday first (the order of [monthGrid]'s columns). */
export function weekdayNames(): string[] {
  const fmt = new Intl.DateTimeFormat(uiLocale(), { weekday: 'short', timeZone: 'UTC' });
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i))));
}

/** The weeks of a month, Monday first; days outside the month are null. */
export function monthGrid(month: string): Array<Array<string | null>> {
  const p = parseMonth(month);
  if (!p) return [];
  const first = firstDayOf(month);
  const lead = (weekdayOf(first) + 6) % 7;
  const cells: Array<string | null> = [...Array.from({ length: lead }, () => null), ...eachDay(first, lastDayOf(month))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}
