import { t, uiLanguage, uiLocale } from './texts.ts';

const TOKEN = /'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|ss|a/g;
const two = (n: number) => String(n).padStart(2, '0');

/**
 * A date in the organization's own pattern (`dd MMM yyyy`, `HH:mm`), with the month and day names of the language.
 * Text between single quotes stays as it is.
 */
export function formatPattern(date: Date, pattern: string): string {
  const name = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(uiLocale(), options).format(date);
  const half = date.getHours() % 12 || 12;
  const parts: Record<string, () => string> = {
    yyyy: () => String(date.getFullYear()),
    yy: () => two(date.getFullYear() % 100),
    MMMM: () => name({ month: 'long' }),
    MMM: () => name({ month: 'short' }),
    MM: () => two(date.getMonth() + 1),
    M: () => String(date.getMonth() + 1),
    dd: () => two(date.getDate()),
    d: () => String(date.getDate()),
    EEEE: () => name({ weekday: 'long' }),
    EEE: () => name({ weekday: 'short' }),
    HH: () => two(date.getHours()),
    H: () => String(date.getHours()),
    hh: () => two(half),
    h: () => String(half),
    mm: () => two(date.getMinutes()),
    ss: () => two(date.getSeconds()),
    a: () => (date.getHours() < 12 ? t('AM') : t('PM')),
  };
  return pattern.replace(TOKEN, (token, quoted?: string) => quoted ?? parts[token]!());
}

/** "15 Aug 2026", or as the organization writes dates. */
export function dateText(date: Date): string {
  const pattern = uiLanguage()?.dateFormat;
  return pattern ? formatPattern(date, pattern) : new Intl.DateTimeFormat(uiLocale(), { dateStyle: 'medium' }).format(date);
}

/** "15 Aug 2026, 10:30 am", or as the organization writes dates and times. */
export function dateTimeText(date: Date): string {
  const { dateFormat, timeFormat } = uiLanguage() ?? {};
  if (!dateFormat && !timeFormat) return new Intl.DateTimeFormat(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  const time = timeFormat ? formatPattern(date, timeFormat) : new Intl.DateTimeFormat(uiLocale(), { timeStyle: 'short' }).format(date);
  return `${dateText(date)}, ${time}`;
}

/** A whole number or a decimal as the language writes it. An empty sum comes as -0 from the servers: it shows as 0. */
export const numberText = (value: number, options?: Intl.NumberFormatOptions): string => (value + 0).toLocaleString(uiLocale(), options);

const STEPS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31_536_000], ['month', 2_592_000], ['day', 86_400], ['hour', 3600], ['minute', 60],
];

/** "3 days ago", "in 2 hours" in the language in use. */
export function relativeText(date: Date, now = Date.now()): string {
  const seconds = Math.round((date.getTime() - now) / 1000);
  const [unit, size] = STEPS.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1];
  return new Intl.RelativeTimeFormat(uiLocale(), { numeric: 'auto' }).format(Math.round(seconds / size), unit);
}

/** A country's name in the language of the screen; `name` is the English one. */
export function countryName(code: string, name: string): string {
  return uiLanguage() ? new Intl.DisplayNames(uiLocale(), { type: 'region' }).of(code)! : name;
}
