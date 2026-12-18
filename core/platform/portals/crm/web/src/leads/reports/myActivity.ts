/**
 * Your recent activity (Duncit `crm-my-activity.ts`): the periods a person can pick, the days each one asks the server
 * for (`GET my-activity`), and stepping a day, month or year back and forth, never past today.
 */
import { crmPath } from '../../api.ts';
import { query, utcOffset } from './api.ts';

export type ActivityPeriod = 'today' | 'date' | 'month' | 'last3Months' | 'year' | 'custom';
export type ActivityPoint = { period: string; calls: number; statusChanges: number; manualLogs: number };
export type MyActivity = {
  from: string; to: string; bucket: 'DAY' | 'MONTH'; generatedAt: string;
  calls: number; peopleCalled: number; statusChanges: number;
  manualLogs: number; manualLogsAdded: number; manualLogsEdited: number; manualLogsDeleted: number;
  trend: ActivityPoint[];
};
/** `anchor` is any day inside the day, month or year shown; `from` and `to` are Custom's. All are yyyy-MM-dd. */
export type ActivityPick = { period: ActivityPeriod; anchor: string; from: string; to: string };

export const PERIODS: ReadonlyArray<{ value: ActivityPeriod; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'date', label: 'Date' },
  { value: 'month', label: 'Month' },
  { value: 'last3Months', label: 'Last 3 months' },
  { value: 'year', label: 'Year' },
  { value: 'custom', label: 'Custom' },
];

const pad = (n: number) => String(n).padStart(2, '0');
/** A calendar day as yyyy-MM-dd on the viewer's own calendar. */
export const dayOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parts = (day: string): [number, number, number] => [Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))];
const at = (year: number, month: number, date: number) => dayOf(new Date(year, month, date));
/** The longest period the server counts. */
const MAX_DAYS = 731;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
const earlier = (a: string, b: string) => (a < b ? a : b);

/** The days a pick counts, never past today; null while there is nothing to ask for (a day missing, To before From, or over two years). */
export function activityWindow(pick: ActivityPick, today: string): { from: string; to: string } | null {
  const [y, m] = parts(pick.anchor);
  const [ty, tm, td] = parts(today);
  const ranges: Record<ActivityPeriod, [string, string]> = {
    today: [today, today],
    date: [pick.anchor, pick.anchor],
    month: [at(y, m, 1), earlier(at(y, m + 1, 0), today)],
    last3Months: [at(ty, tm - 3, td + 1), today],
    year: [at(y, 0, 1), earlier(at(y, 11, 31), today)],
    custom: [pick.from, earlier(pick.to, today)],
  };
  const [from, to] = ranges[pick.period];
  return from && to && from <= to && to <= today && daysBetween(from, to) <= MAX_DAYS ? { from, to } : null;
}

/** The anchor moved one day, month or year; a month or year lands on its first day so it never overflows. */
export function stepAnchor(pick: ActivityPick, by: 1 | -1): string {
  const [y, m, d] = parts(pick.anchor);
  if (pick.period === 'month') return at(y, m + by, 1);
  if (pick.period === 'year') return at(y + by, 0, 1);
  return at(y, m, d + by);
}

export const canStepForward = (pick: ActivityPick, today: string): boolean => activityWindow({ ...pick, anchor: stepAnchor(pick, 1) }, today) !== null;

/** "December 2026" for a month, "2026" for a year. */
export function anchorText(pick: ActivityPick): string {
  const [y, m] = parts(pick.anchor);
  return pick.period === 'year' ? String(y) : monthName(at(y, m, 1));
}

export function monthName(day: string): string {
  const [y, m] = parts(day);
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(y, m, 1));
}

export const activityPath = (org: string, w: { from: string; to: string }) => `${crmPath(org)}/my-activity${query({ ...w, utcOffset: utcOffset() })}`;
