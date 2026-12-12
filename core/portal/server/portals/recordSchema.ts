import { z } from 'zod';
import type { ModuleField } from './types.ts';

/** A record value as forms send it and the API returns it (secrets excepted). */
export type InputValue = string | number | boolean | string[] | null;
type Result = { value: InputValue } | { error: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE = /^\+?\d[\d ()-]{6,19}$/;
const MAX_LENGTH: Partial<Record<ModuleField['type'], number>> = { longtext: 10_000, secret: 5000, url: 2000 };
const isBlank = (value: unknown) => value === undefined || value === null || value === '';

function normalizeList(field: ModuleField, raw: unknown): Result {
  let list: unknown[] | null = null;
  if (isBlank(raw)) list = [];
  else if (Array.isArray(raw)) list = raw;
  if (!list?.every((item) => typeof item === 'string')) return { error: 'Choose from the list' };
  const values = [...new Set((list as string[]).map((item) => item.trim()).filter(Boolean))];
  if (values.length > 30) return { error: 'Use 30 entries or fewer' };
  if (field.type === 'tags' && values.some((item) => item.length > 40)) return { error: 'Keep each entry to 40 characters or fewer' };
  if (field.type === 'multiselect' && values.some((item) => !field.options?.some((option) => option.value === item))) return { error: 'Choose from the list' };
  if (values.length === 0 && field.required) return { error: `Choose at least one ${field.label.toLowerCase()}` };
  return { value: values };
}

function normalizeNumber(field: ModuleField, raw: unknown): Result {
  if (isBlank(raw)) return field.required ? { error: `Enter ${field.label.toLowerCase()}` } : { value: null };
  let parsed = Number.NaN;
  if (typeof raw === 'number') parsed = raw;
  else if (typeof raw === 'string') parsed = Number(raw.trim().replaceAll(',', ''));
  if (!Number.isFinite(parsed)) return { error: 'Enter a number' };
  if (Math.abs(parsed) > 1e12) return { error: 'Enter a smaller number' };
  if (field.type === 'currency' && parsed < 0) return { error: 'Enter an amount of 0 or more' };
  return { value: field.type === 'currency' ? Math.round(parsed * 100) / 100 : parsed };
}

function checkText(field: ModuleField, value: string): string | null {
  if (field.type === 'email' && !z.email().safeParse(value).success) return 'Enter a valid email address';
  if (field.type === 'url' && (!/^https?:\/\//.test(value) || !URL.canParse(value))) return 'Enter a full URL starting with https://';
  if (field.type === 'phone' && !PHONE.test(value)) return 'Enter a phone number, for example +91 98765 43210';
  if (field.type === 'date' && (!ISO_DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)))) return 'Enter a valid date';
  if (field.type === 'datetime' && Number.isNaN(Date.parse(value))) return 'Enter a valid date and time';
  if (field.type === 'select' && !field.options?.some((option) => option.value === value)) return 'Choose one of the options';
  if (field.pattern && !new RegExp(field.pattern).test(value)) return field.patternMessage ?? `Check the format of ${field.label.toLowerCase()}`;
  return null;
}

/**
 * Validates and normalizes one value. Blank optional values become null. A blank secret means "keep the saved value"
 * when updating, so it stays ''. Datetimes become ISO 8601 UTC strings; dates stay YYYY-MM-DD.
 */
export function normalizeValue(field: ModuleField, raw: unknown, mode: 'create' | 'update'): Result {
  if (field.type === 'boolean') {
    if (isBlank(raw)) return { value: field.defaultValue === true };
    if (typeof raw === 'boolean') return { value: raw };
    return raw === 'true' || raw === 'false' ? { value: raw === 'true' } : { error: 'Choose yes or no' };
  }
  if (field.type === 'multiselect' || field.type === 'tags') return normalizeList(field, raw);
  if (field.type === 'number' || field.type === 'currency') return normalizeNumber(field, raw);
  if (!isBlank(raw) && typeof raw !== 'string') return { error: `Enter ${field.label.toLowerCase()}` };
  const value = typeof raw === 'string' ? raw.trim() : '';
  const max = MAX_LENGTH[field.type] ?? 500;
  if (value.length > max) return { error: `Use ${max} characters or fewer` };
  if (value === '') {
    if (field.type === 'secret' && mode === 'update') return { value: '' };
    if (field.required) return { error: `${field.type === 'select' ? 'Choose' : 'Enter'} ${field.label.toLowerCase()}` };
    return { value: field.type === 'secret' ? '' : null };
  }
  const error = checkText(field, value);
  if (error) return { error };
  return { value: field.type === 'datetime' ? new Date(value).toISOString() : value };
}

/** Zod schema for a record form. On create, a missing (null) value takes the field's default. */
export function buildRecordSchema(fields: readonly ModuleField[], mode: 'create' | 'update') {
  const shape: Record<string, z.ZodType<InputValue>> = {};
  for (const field of fields) {
    shape[field.key] = z.unknown().transform((raw, ctx) => {
      const useDefault = mode === 'create' && (raw === null || raw === undefined) && field.defaultValue !== undefined;
      const result = normalizeValue(field, useDefault ? field.defaultValue : raw, mode);
      if ('error' in result) {
        ctx.issues.push({ code: 'custom', message: result.error, input: raw });
        return z.NEVER;
      }
      return result.value;
    });
  }
  return z.object(shape);
}

/** The fields a request should validate: all of them on create, only the ones sent on update (partial updates). */
export function prepareRecordInput(fields: readonly ModuleField[], mode: 'create' | 'update', body: unknown): { fields: ModuleField[]; input: Record<string, unknown> } {
  const raw = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const active = mode === 'create' ? [...fields] : fields.filter((field) => Object.hasOwn(raw, field.key));
  return { fields: active, input: Object.fromEntries(active.map((field) => [field.key, raw[field.key] ?? null])) };
}
