import type { AnySchema } from 'yup';
import { isDay } from '../dates.ts';
import { EMAIL, fileList, isHttpUrl, isListField, isNumericField, LIMITS, maxTextLength, PHONE } from '../fields.ts';
import { numberText } from '../i18n/formats.ts';
import { msg, t } from '../i18n/texts.ts';
import type { Field } from '../types.ts';
import { y } from '../yup.ts';

const text = () => y.string().nullable().transform((_, typed) => (typeof typed === 'string' && typed.trim()) || null).default(null);

/** How the value of an input becomes the stored one (null when empty), with the server's rules for the field's type. */
function ofType(field: Field): AnySchema {
  const values = new Set(field.options?.map((option) => option.value));
  if (field.type === 'boolean') return y.boolean().transform((_, typed) => typed === true).default(false);

  if (field.type === 'file') {
    return y.mixed().nullable().default(null)
      .transform((_, typed) => {
        const files = fileList(typed);
        if (files.length === 0) return null;
        return !field.multiple && files.length === 1 ? files[0] : files;
      })
      .test('one', msg('Attach one file'), (value) => field.multiple || !Array.isArray(value))
      .test('files', () => t('Attach at most {{max}} files', { max: LIMITS.files }), (value) => !Array.isArray(value) || value.length <= LIMITS.files);
  }

  if (isListField(field)) {
    return y.mixed<string[]>().nullable().default(null)
      .transform((_, typed) => {
        const items = (Array.isArray(typed) ? typed : []).filter((item) => typeof item === 'string').map((item: string) => item.trim()).filter(Boolean);
        return items.length ? [...new Set(items)] : null;
      })
      .test('items', () => t('Use at most {{max}} items', { max: LIMITS.listItems }), (items) => !items || items.length <= LIMITS.listItems)
      .test('options', msg('Choose from the options'), (items) => !items || field.type === 'tags' || items.every((item) => values.has(item)))
      .test('tag', () => t('Keep each tag under {{max}} characters', { max: LIMITS.tag + 1 }), (items) => !items || field.type !== 'tags' || items.every((item) => item.length <= LIMITS.tag));
  }

  if (isNumericField(field)) {
    const number = y.number().nullable().default(null).test('finite', msg('Enter a number'), (value) => value == null || Number.isFinite(value));
    if (field.type === 'number') return number;
    return number.min(0, msg('Amounts cannot be negative')).test('decimals', msg('Use at most 2 decimals'), (value) => value == null || Math.round(value * 100) / 100 === value);
  }

  const check = (message: string, passes: (value: string) => boolean) => text().test('type', message, (value) => !value || passes(value));
  if (field.type === 'ref') return text();
  if (field.type === 'date') return check(msg('Enter a date'), isDay);
  if (field.type === 'datetime') {
    const instant = (value: string | null) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : value);
    return check(msg('Enter a date and time'), (value) => !Number.isNaN(Date.parse(value))).transform(instant);
  }

  const max = maxTextLength(field);
  let schema = text().max(max, () => t('Use at most {{max}} characters', { max: numberText(max) }));
  const must = (message: string, passes: (value: string) => boolean) => { schema = schema.test('format', message, (value) => !value || passes(value)); };
  if (field.type === 'email') must(msg('Enter a valid email address'), (value) => EMAIL.test(value));
  if (field.type === 'phone') must(msg('Enter a valid phone number, like +91 98765 43210'), (value) => PHONE.test(value));
  if (field.type === 'url') must(msg('Enter a full link starting with https://'), isHttpUrl);
  if (field.type === 'select') must(msg('Choose one of the options'), (value) => values.has(value));
  if (field.pattern) must(field.patternMessage ?? msg('This value is not in the expected format'), (value) => new RegExp(field.pattern!).test(value));
  return schema;
}

/** The Yup schema of a module's fields. What it makes of a form has every field: an empty one is null, so an update clears it. */
export function recordSchema(fields: readonly Field[]) {
  const shape = fields.map((field): [string, AnySchema] => {
    const message = () => (isListField(field) ? t('Choose at least one') : t('{{field}} is required', { field: field.label }));
    return [field.key, field.required && field.type !== 'boolean' ? ofType(field).test('required', message, (value) => value !== null) : ofType(field)];
  });
  return y.object(Object.fromEntries(shape));
}
