/** Content items as form values and back: blog posts, newsroom items, solutions, products and collection entries. */
import type { Field, FieldInput, Module } from '@dashapp/platform-ui';
import { txt, type Rec } from '../api.ts';
import { strings } from '../common.tsx';

export type Value = Parameters<typeof FieldInput>[0]['value'];
export type Form = Record<string, Value>;

/** The most characters the engine keeps of a long text, formatting included. */
export const BODY_MAX = 10_000;

const pad = (n: number) => String(n).padStart(2, '0');
/** An ISO time as a `datetime-local` box shows it, in this person's time zone. */
export function toLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Text written before the editor as paragraphs; text with formatting stays as it is. */
export function bodyHtml(body: string): string {
  if (/<[a-z/!][^>]*>/i.test(body)) return body;
  const safe = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return safe.split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${p.replace(/\r?\n/g, '<br>')}</p>`).join('');
}

function formValue(field: Field, rec: Rec | null): Value {
  const value = rec ? rec.values[field.key] : field.defaultValue;
  if (field.type === 'boolean') return value === true;
  if (field.type === 'tags') return strings(value);
  if (field.type === 'datetime') return toLocal(txt(rec, field.key));
  if (field.key === 'body') return bodyHtml(txt(rec, 'body'));
  return value === null || value === undefined ? '' : String(value);
}

export const formOf = (module: Module, rec: Rec | null): Form => Object.fromEntries(module.fields.map((f) => [f.key, formValue(f, rec)]));

function savedValue(field: Field, value: Value): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (text === '') return null;
  if (field.type === 'number' || field.type === 'currency') return Number(text);
  if (field.type === 'datetime') return new Date(text).toISOString();
  return text;
}

/**
 * The values to save, or what to correct first. The server checks everything again; the web address is made from the
 * title when it is blank. `must` are fields this page needs although the module does not.
 */
export function valuesOf(module: Module, form: Form, must: readonly string[] = []): { values: Record<string, unknown>; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  for (const field of module.fields) {
    const value = savedValue(field, form[field.key]!);
    values[field.key] = value;
    if (value === null && field.key !== 'slug' && (field.required || must.includes(field.key))) errors[field.key] = `${field.label} is needed`;
    else if (typeof value === 'number' && Number.isNaN(value)) errors[field.key] = 'Enter a number';
  }
  if (String(form.body).length > BODY_MAX) errors.body = `This is ${String(form.body).length} characters with its formatting; at most ${BODY_MAX} can be kept`;
  return { values, errors };
}
