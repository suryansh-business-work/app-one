/** Between a record's values and a form of `FieldInput`s: everything the person types is text, lists, switches or files. */
import type { Field, FileValue, PortalRecord } from '@dashapp/platform-ui';

export type Value = string | string[] | boolean | FileValue[];
export type Values = Record<string, Value>;

/** What a form starts with: the record's values, or the fields' defaults. */
export function formValues(fields: readonly Field[], record?: PortalRecord): Values {
  return Object.fromEntries(fields.map((f) => {
    const value = record ? record.values[f.key] : f.defaultValue;
    if (f.type === 'boolean') return [f.key, value === true];
    if (f.type === 'tags') return [f.key, (value ?? []) as string[]];
    // A field for one file holds the file itself; its input works on a list.
    if (f.type === 'file') return [f.key, [value ?? []].flat() as FileValue[]];
    return [f.key, value === null || value === undefined ? '' : String(value)];
  }));
}

/** What was typed so far, as the server takes it: empty ones as null. Whether it is right is another question. */
export const valuesOf = (fields: readonly Field[], form: Values): Record<string, unknown> => Object.fromEntries(fields.map((f) => {
  const raw = form[f.key]!;
  const value = typeof raw === 'string' ? raw.trim() || null : raw;
  return [f.key, (f.type === 'number' || f.type === 'currency') && value !== null ? Number(value) : value];
}));
