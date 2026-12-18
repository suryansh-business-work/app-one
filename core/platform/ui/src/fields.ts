import { t } from './i18n/texts.ts';
import { numberText } from './i18n/formats.ts';
import type { Field, FileValue, PortalRecord, RecordValues } from './types.ts';

/**
 * A form value: text for text-like, number and date inputs (and a ref's record id); lists for multiselect and tags;
 * booleans for switches; uploaded files for file fields (a list even when the field takes one).
 */
export type FormValue = string | string[] | boolean | FileValue[];
export type FormValues = Record<string, FormValue>;

export const LIMITS = { text: 500, longtext: 10_000, url: 2000, listItems: 30, tag: 40, files: 10, fileMb: 10, maxFileMb: 25 } as const;

/** What a file field takes when it names no `accept` (the engine's files::KNOWN_TYPES). */
export const DEFAULT_ACCEPT = [
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint', 'text/csv', 'text/plain',
] as const;

export function isFileValue(value: unknown): value is FileValue {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.name === 'string' && typeof v.mime === 'string' && typeof v.size === 'number';
}

/** A file field's types, for the file input's `accept`. */
export const acceptList = (field: Field): readonly string[] => field.accept ?? DEFAULT_ACCEPT;

/** Does the file field take this type? `image/*` matches every image. */
export function fileAccepts(field: Field, mime: string): boolean {
  return acceptList(field).some((a) => (a.endsWith('/*') ? mime.startsWith(a.slice(0, -1)) : a === mime));
}

/** The largest file a file field takes, in bytes. */
export const maxFileBytes = (field: Field): number => Math.min(field.maxSizeMb ?? LIMITS.fileMb, LIMITS.maxFileMb) * 1024 * 1024;

/** The most characters a text field takes. */
export const maxTextLength = (field: Field): number =>
  (field.type === 'longtext' ? field.maxLength ?? LIMITS.longtext : field.type === 'url' ? LIMITS.url : LIMITS.text);

/** A file field's value as a list. */
export function fileList(value: unknown): FileValue[] {
  if (Array.isArray(value)) return value.filter(isFileValue);
  return isFileValue(value) ? [value] : [];
}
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
  if (field.type === 'file') return fileList(value);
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
  const max = maxTextLength(field);
  if (text.length > max) return { value: text, error: t('Use at most {{max}} characters', { max: numberText(max) }) };
  if (field.type === 'email' && !EMAIL.test(text)) return { value: text, error: t('Enter a valid email address') };
  if (field.type === 'phone' && !PHONE.test(text)) return { value: text, error: t('Enter a valid phone number, like +91 98765 43210') };
  if (field.type === 'url' && !isHttpUrl(text)) return { value: text, error: t('Enter a full link starting with https://') };
  if (field.type === 'select' && !field.options?.some((option) => option.value === text)) return { value: text, error: t('Choose one of the options') };
  if (field.pattern && !new RegExp(field.pattern).test(text)) return { value: text, error: field.patternMessage ?? t('This value is not in the expected format') };
  return { value: text };
}

/** One field's form value → the stored value (null when empty), or an error message. Mirrors the server's rules. */
export function checkField(field: Field, raw: FormValue | undefined): Checked {
  if (field.type === 'boolean') return { value: raw === true };

  if (field.type === 'file') {
    const files = fileList(raw);
    if (files.length === 0) return field.required ? { value: null, error: t('{{field}} is required', { field: field.label }) } : { value: null };
    if (!field.multiple) return files.length > 1 ? { value: files, error: t('Attach one file') } : { value: files[0] };
    return files.length > LIMITS.files ? { value: files, error: t('Attach at most {{max}} files', { max: LIMITS.files }) } : { value: files };
  }

  if (isListField(field)) {
    const items = (Array.isArray(raw) ? raw : []).filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
    const unique = [...new Set(items)];
    if (unique.length === 0) return field.required ? { value: null, error: t('Choose at least one') } : { value: null };
    if (unique.length > LIMITS.listItems) return { value: unique, error: t('Use at most {{max}} items', { max: LIMITS.listItems }) };
    if (field.type === 'multiselect' && unique.some((item) => !field.options?.some((option) => option.value === item))) {
      return { value: unique, error: t('Choose from the options') };
    }
    if (field.type === 'tags' && unique.some((item) => item.length > LIMITS.tag)) return { value: unique, error: t('Keep each tag under {{max}} characters', { max: LIMITS.tag + 1 }) };
    return { value: unique };
  }

  const text = typeof raw === 'string' ? raw.trim() : '';
  if (text === '') return field.required ? { value: null, error: t('{{field}} is required', { field: field.label }) } : { value: null };

  if (isNumericField(field)) {
    const number = Number(text);
    if (!Number.isFinite(number)) return { value: text, error: t('Enter a number') };
    if (field.type === 'currency') {
      if (number < 0) return { value: number, error: t('Amounts cannot be negative') };
      if (Math.round(number * 100) / 100 !== number) return { value: number, error: t('Use at most 2 decimals') };
    }
    return { value: number };
  }
  if (field.type === 'ref') return { value: text };
  if (field.type === 'date') return isValidDate(text) ? { value: text } : { value: text, error: t('Enter a date') };
  if (field.type === 'datetime') {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? { value: text, error: t('Enter a date and time') } : { value: date.toISOString() };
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
