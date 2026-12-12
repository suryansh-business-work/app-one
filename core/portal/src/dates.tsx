import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { format, formatDistanceToNow, isValid, parseISO, type Locale } from 'date-fns';
import { enIN, enUS, hi } from 'date-fns/locale';
import type { ReactNode } from 'react';

/** Picks the date-fns locale for the browser language (English (India), Hindi, or US English as the fallback). */
function browserLocale(): Locale {
  const language = navigator.language.toLowerCase();
  if (language.startsWith('hi')) return hi;
  if (language === 'en-in') return enIN;
  return enUS;
}

export const dateLocale = browserLocale();

/** Wraps the app so every MUI X date and time picker uses date-fns and the browser locale. */
export function DateProvider({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={dateLocale}>
      {children}
    </LocalizationProvider>
  );
}

/** "15 Aug 1995" style date in the viewer's locale. */
export function formatDate(value: number | Date): string {
  return format(value, 'PP', { locale: dateLocale });
}

/** Date and time, for example "15 Aug 1995, 10:30 AM". */
export function formatDateTime(value: number | Date): string {
  return format(value, 'PPp', { locale: dateLocale });
}

export function formatTime(value: number | Date): string {
  return format(value, 'pp', { locale: dateLocale });
}

/** "5 minutes ago" in the viewer's locale. */
export function formatRelative(value: number | Date): string {
  return formatDistanceToNow(value, { addSuffix: true, locale: dateLocale });
}

/** Converts a stored YYYY-MM-DD string to a Date for a picker, or null. */
export function isoToDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = parseISO(value);
  return isValid(date) ? date : null;
}

/** Converts a picker value to YYYY-MM-DD, or '' when empty. Invalid partial input is kept as text so validation can flag it. */
export function dateToIso(value: Date | null): string {
  if (!value) return '';
  return isValid(value) ? format(value, 'yyyy-MM-dd') : 'invalid';
}
