import type { Settings, Weekday } from '../shared/api.ts';
import { addDays, partsIn } from '../shared/time.ts';

const previous: Readonly<Record<Weekday, Weekday>> = { mon: 'sun', tue: 'mon', wed: 'tue', thu: 'wed', fri: 'thu', sat: 'fri', sun: 'sat' };

/**
 * The working time that is going on now, named by the day it began (`2026-09-21`), or null. Times of day are the
 * person's; an end that is not after the start lies on the next day.
 */
export function scheduleNow({ enabled, days, start, stop }: Settings['schedule'], at: number, timeZone: string): string | null {
  if (!enabled) return null;
  const { year, month, day, weekday, hour, minute } = partsIn(at, timeZone);
  const today = `${year}-${month}-${day}`;
  const now = `${hour}:${minute}`;
  const name = weekday.toLowerCase() as Weekday;
  const overnight = stop <= start;
  if (days.includes(name) && now >= start && (overnight || now < stop)) return today;
  return overnight && days.includes(previous[name]) && now < stop ? addDays(today, -1) : null;
}
