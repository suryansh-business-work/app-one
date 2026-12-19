import * as yup from 'yup';
import { isDay } from './dates.ts';
import { EMAIL, isHttpUrl, PHONE } from './fields.ts';
import { numberText } from './i18n/formats.ts';
import { msg, t, tn } from './i18n/texts.ts';

// What a schema says when it names no message of its own. Functions: the language is known only when a value is checked.
yup.setLocale({
  mixed: {
    required: msg('Fill this in'),
    defined: msg('Fill this in'),
    notNull: msg('Fill this in'),
    oneOf: msg('Choose one of the options'),
    notType: ({ type }) => (type === 'number' ? t('Enter a number') : t('Check this value')),
  },
  string: {
    min: ({ min }) => t('Use at least {{min}} characters', { min: numberText(min) }),
    max: ({ max }) => t('Use at most {{max}} characters', { max: numberText(max) }),
    matches: msg('This value is not in the expected format'),
    email: msg('Enter a valid email address'),
    url: msg('Enter a full link starting with https://'),
  },
  number: {
    min: ({ min }) => t('Enter {{min}} or more', { min: numberText(min) }),
    max: ({ max }) => t('Enter {{max}} or less', { max: numberText(max) }),
    moreThan: ({ more }) => t('Enter more than {{more}}', { more: numberText(more) }),
    integer: msg('Enter a whole number'),
  },
  array: {
    min: ({ min }) => tn(min, 'Choose at least {{count}}', 'Choose at least {{count}}'),
    max: ({ max }) => t('Use at most {{max}} items', { max: numberText(max) }),
  },
});

const isBlank = (typed: unknown) => typeof typed === 'string' && typed.trim() === '';

/**
 * Yup, for `useSchemaForm`. An input holds text, so `y.number()` reads an empty one as "nothing" (undefined): it passes
 * unless the number is `required()`, where plain Yup says "must be a number".
 */
export const y = { ...yup, number: () => yup.number().transform((value: unknown, typed: unknown) => (isBlank(typed) ? undefined : value)) };

const whole = (min: number, max: number, message?: string) => {
  const say = message ?? (() => t('Enter a whole number from {{min}} to {{max}}.', { min: numberText(min), max: numberText(max) }));
  return y.number().typeError(say).required(say).integer(say).min(min, say).max(max, say);
};

/** Checks many forms share, the same as the server's. Texts are trimmed; empty passes unless `required()` follows. */
export const rules = {
  /** Text a person may leave empty ('' then). */
  text: (max = 500) => y.string().trim().max(max).default(''),
  /** The same, as null when it is empty (a value the server keeps as "none"). */
  textOrNull: (max = 500) => y.string().nullable().max(max).transform((value: string | null) => value?.trim() || null).default(null),
  email: () => y.string().trim().max(500).matches(EMAIL, { message: msg('Enter a valid email address'), excludeEmptyString: true }).default(''),
  phone: () => y.string().trim().matches(PHONE, { message: msg('Enter a valid phone number, like +91 98765 43210'), excludeEmptyString: true }).default(''),
  url: () => y.string().trim().max(2000).test('url', msg('Enter a full link starting with https://'), (value) => !value || isHttpUrl(value)).default(''),
  /** A day (`YYYY-MM-DD`), as a date input gives it. */
  day: () => y.string().trim().test('day', msg('Enter a date'), (value) => !value || isDay(value)).default(''),
  /** A whole number between two limits; `notRequired()` lets it stay empty. */
  whole,
  /** An amount: not below zero, at most two decimals. */
  money: () => y.number().min(0, msg('Amounts cannot be negative')).test('decimals', msg('Use at most 2 decimals'), (value) => value == null || Math.round(value * 100) / 100 === value),
};
