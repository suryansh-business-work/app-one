import type { Field, PortalRecord, RecordValues } from './types.ts';

/** A form value: text for text-like, number and date inputs; lists for multiselect and tags; booleans for switches. */
export type FormValue = string | string[] | boolean;
export type FormValues = Record<string, FormValue>;

export const LIMITS = { text: 500, longtext: 10_000, url: 2000, listItems: 30, tag: 40 } as const;
export const PHONE = /^\+?\d[\d ()-]{6,19}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isListField = (field: Field) => field.type === 'multiselect' || field.type === 'tags';
export const isNumericField = (field: Field) => field.type === 'number' || field.type === 'currency';

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO instant → the `YYYY-MM-DDTHH:mm` a datetime-local input shows, in the viewer's zone. */
export function isoToLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toFormValue(field: Field, value: unknown): FormValue {
  if (field.type === 'boolean') return value === true;
  if (isListField(field)) return Array.isArray(value) ? value.map(String) : [];
  if (value === null || value === undefined) return '';
  if (field.type === 'datetime') return isoToLocalInput(String(value));
  return String(value);
}

/** Form values for a new record (the fields' defaults) or an existing one. */
export function initialFormValues(fields: readonly Field[], record: PortalRecord | null): FormValues {
  return Object.fromEntries(fields.map((field) => [field.key, toFormValue(field, record ? record.values[field.key] : field.defaultValue)]));
}

function isValidDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

type Checked = { value: unknown; error?: string };

function checkText(field: Field, text: string): Checked {
  const max = field.type === 'longtext' ? LIMITS.longtext : field.type === 'url' ? LIMITS.url : LIMITS.text;
  if (text.length > max) return { value: text, error: `Use at most ${max.toLocaleString()} characters` };
  if (field.type === 'email' && !EMAIL.test(text)) return { value: text, error: 'Enter a valid email address' };
  if (field.type === 'phone' && !PHONE.test(text)) return { value: text, error: 'Enter a valid phone number, like +91 98765 43210' };
  if (field.type === 'url' && !isHttpUrl(text)) return { value: text, error: 'Enter a full link starting with https://' };
  if (field.type === 'select' && !field.options?.some((option) => option.value === text)) return { value: text, error: 'Choose one of the options' };
  if (field.pattern && !new RegExp(field.pattern).test(text)) return { value: text, error: field.patternMessage ?? 'This value is not in the expected format' };
  return { value: text };
}

/** One field's form value → the stored value (null when empty), or an error message. Mirrors the server's rules. */
export function checkField(field: Field, raw: FormValue | undefined): Checked {
  if (field.type === 'boolean') return { value: raw === true };

  if (isListField(field)) {
    const items = (Array.isArray(raw) ? raw : []).map((item) => item.trim()).filter(Boolean);
    const unique = [...new Set(items)];
    if (unique.length === 0) return field.required ? { value: null, error: 'Choose at least one' } : { value: null };
    if (unique.length > LIMITS.listItems) return { value: unique, error: `Use at most ${LIMITS.listItems} items` };
    if (field.type === 'multiselect' && unique.some((item) => !field.options?.some((option) => option.value === item))) {
      return { value: unique, error: 'Choose from the options' };
    }
    if (field.type === 'tags' && unique.some((item) => item.length > LIMITS.tag)) return { value: unique, error: `Keep each tag under ${LIMITS.tag + 1} characters` };
    return { value: unique };
  }

  const text = typeof raw === 'string' ? raw.trim() : '';
  if (text === '') return field.required ? { value: null, error: `${field.label} is required` } : { value: null };

  if (isNumericField(field)) {
    const number = Number(text);
    if (!Number.isFinite(number)) return { value: text, error: 'Enter a number' };
    if (field.type === 'currency') {
      if (number < 0) return { value: number, error: 'Amounts cannot be negative' };
      if (Math.round(number * 100) / 100 !== number) return { value: number, error: 'Use at most 2 decimals' };
    }
    return { value: number };
  }
  if (field.type === 'date') return isValidDate(text) ? { value: text } : { value: text, error: 'Enter a date' };
  if (field.type === 'datetime') {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? { value: text, error: 'Enter a date and time' } : { value: date.toISOString() };
  }
  return checkText(field, text);
}

export type Validation = { values: RecordValues; errors: Record<string, string> };

/** Validates a whole form. `values` has every field: empty ones are null, so an update can clear them. */
export function validateForm(fields: readonly Field[], form: FormValues): Validation {
  const values: RecordValues = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const checked = checkField(field, form[field.key]);
    values[field.key] = checked.value;
    if (checked.error) errors[field.key] = checked.error;
  }
  return { values, errors };
}

/** A record's title, for headings and messages. */
export function recordTitle(titleField: string, record: PortalRecord, fallback: string): string {
  const value = record.values[titleField];
  return typeof value === 'string' && value.trim() ? value : fallback;
}
