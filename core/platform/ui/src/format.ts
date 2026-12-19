import { formatDistanceToNow } from 'date-fns';
import { SOURCE_LANGUAGE, t, uiLanguage, uiLocale } from './i18n/texts.ts';
import { dateText, dateTimeText, relativeText } from './i18n/formats.ts';
import type { Field, ValueFormat } from './types.ts';

let currencyInUse = 'INR';

/** The open organization's currency (set by the portal shell from the session). */
export const orgCurrency = (): string => currencyInUse;
export function setOrgCurrency(code: string): void {
  currencyInUse = code;
}

/** "₹" for INR, "AED" for AED: what stands before an amount in a form. */
export function currencySymbol(code: string = orgCurrency()): string {
  try {
    return new Intl.NumberFormat(uiLocale(), { style: 'currency', currency: code }).formatToParts(0).filter((part) => part.type === 'currency').map((part) => part.value).join('');
  } catch {
    return code;
  }
}

/** A form label with the organization's currency: `Amount ({currency})` → "Amount (₹)". Call it while rendering. */
export const moneyLabel = (label: string): string => label.replace('{currency}', currencySymbol());

/**
 * Numbers, money and percentages in the viewer's locale. Percent values are fractions (0.25 → 25%). A currency that came
 * with a record may be no code at all: the amount then follows what was written.
 */
export function formatValue(value: number | null | undefined, format: ValueFormat, currency: string = orgCurrency(), compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (format === 'percent') return new Intl.NumberFormat(uiLocale(), { style: 'percent', maximumFractionDigits: 1 }).format(value + 0);
  const options: Intl.NumberFormatOptions = format === 'currency'
    ? { style: 'currency', currency, maximumFractionDigits: compact ? 0 : 2 }
    : { maximumFractionDigits: 2 };
  if (compact && Math.abs(value) >= 10_000) Object.assign(options, { notation: 'compact', maximumFractionDigits: 1 });
  const write = (how: Intl.NumberFormatOptions) => new Intl.NumberFormat(uiLocale(), how).format(value + 0); // -0, an empty sum, shows as 0
  if (format !== 'currency' || /^[a-z]{3}$/i.test(currency)) return write(options);
  return `${currency} ${write({ ...options, style: 'decimal', currency: undefined })}`.trim();
}

/** "15 Aug 2026" from YYYY-MM-DD, read as a local calendar date. */
export function formatDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return dateText(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateTimeText(date);
}

export function formatRelative(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  if ((uiLanguage()?.code ?? SOURCE_LANGUAGE) !== SOURCE_LANGUAGE) return relativeText(date);
  return formatDistanceToNow(date, { addSuffix: true });
}

export function optionLabel(field: Field, value: string): string {
  return field.options?.find((option) => option.value === value)?.label ?? value;
}

/** Plain-text display of a stored value, by field type (used for titles, board cards and the Undo snackbar). */
export function displayValue(field: Field, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field.type === 'file') {
    const files = (Array.isArray(value) ? value : [value]) as Array<{ name?: unknown }>;
    const names = files.map((file) => (typeof file?.name === 'string' ? file.name : '')).filter(Boolean);
    return names.length ? names.join(', ') : '—';
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    return value.map((item) => (field.type === 'multiselect' ? optionLabel(field, String(item)) : String(item))).join(', ');
  }
  if (typeof value === 'boolean') return value ? t('Yes') : t('No');
  if (typeof value === 'number') return formatValue(value, field.type === 'currency' ? 'currency' : 'number', field.currency);
  const text = String(value);
  switch (field.type) {
    case 'select': return optionLabel(field, text);
    case 'date': return formatDate(text);
    case 'datetime': return formatDateTime(text);
    default: return text;
  }
}

/** "2.4 MB" for a size in bytes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(uiLocale(), { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value)} ${units[unit]}`;
}

/** Initials for an avatar: "Acme Corp" → "AC". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0]!.charAt(0) + words[1]!.charAt(0) : name.trim().slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** "workspace" → "Workspace". */
export function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
