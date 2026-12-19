import { dayDate } from '../shared/time.ts';

// Dates and times the way the person's system writes them. Days are dates without a time, so they are shown in UTC.

const inZone = (timeZone: string | undefined): Intl.DateTimeFormatOptions => {
  try {
    return timeZone ? { timeZone: new Intl.DateTimeFormat(undefined, { timeZone }).resolvedOptions().timeZone } : {};
  } catch {
    return {};
  }
};

export const timeOf = (at: number, timeZone?: string): string => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', ...inZone(timeZone) }).format(at);

export const momentOf = (at: number, timeZone?: string): string =>
  new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...inZone(timeZone) }).format(at);

const ofDay = (options: Intl.DateTimeFormatOptions) => (day: string): string => new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(dayDate(day));

export const longDay = ofDay({ weekday: 'long', day: 'numeric', month: 'long' });
export const shortDay = ofDay({ day: 'numeric', month: 'short', year: 'numeric' });
export const monthName = ofDay({ month: 'long', year: 'numeric' });
export const weekday = ofDay({ weekday: 'short' });
/** An amount in a currency. A code that the system cannot read stands behind the number. */
export function moneyOf(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${numberOf(amount)} ${currency}`.trim();
  }
}

export const numberOf = (value: number): string => new Intl.NumberFormat().format(value);
