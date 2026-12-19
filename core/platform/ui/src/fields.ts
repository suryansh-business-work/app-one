import type { Field, FileValue, PortalRecord } from './types.ts';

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
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** A record's title, for headings and messages. */
export function recordTitle(titleField: string, record: PortalRecord, fallback: string): string {
  const value = record.values[titleField];
  return typeof value === 'string' && value.trim() ? value : fallback;
}
