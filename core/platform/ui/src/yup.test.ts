import { describe, expect, it } from 'vitest';
import type { AnySchema } from 'yup';
import { flatErrors } from './forms/useSchemaForm.ts';
import { checkForm } from './testing.tsx';
import { rules, y } from './yup.ts';

/** The value, or the first message as a person reads it. */
const read = (schema: AnySchema, typed: unknown) => {
  try {
    return schema.validateSync(typed) as unknown;
  } catch (error) {
    return flatErrors({ x: error as Error }).x;
  }
};

describe('y', () => {
  it('reads an empty number as nothing', () => {
    expect(read(y.number(), ' ')).toBeUndefined();
    expect(read(y.number().nullable().default(null), '')).toBeNull();
    expect(read(y.number().required(), '')).toBe('Fill this in');
    expect(read(y.number(), '12.5')).toBe(12.5);
    expect(read(y.number(), 'abc')).toBe('Enter a number');
  });

  it('says what is wrong in plain words', () => {
    expect(read(y.boolean(), 'abc')).toBe('Check this value');
    expect(read(y.string().min(3), 'a')).toBe('Use at least 3 characters');
    expect(read(y.string().max(1), 'ab')).toBe('Use at most 1 characters');
    expect(read(y.number().min(2), 1)).toBe('Enter 2 or more');
    expect(read(y.number().max(2), 3)).toBe('Enter 2 or less');
    expect(read(y.number().moreThan(2), 2)).toBe('Enter more than 2');
    expect(read(y.array().min(1), [])).toBe('Choose at least 1');
    expect(read(y.array().max(1), [1, 2])).toBe('Use at most 1 items');
    expect(read(y.string().oneOf(['a']), 'b')).toBe('Choose one of the options');
  });
});

it('a test sees what a form makes of its values', () => {
  const person = y.object({ name: rules.text().required('Enter a name.').min(3), contacts: y.array(y.object({ email: rules.email() })) });
  expect(checkForm(person, { name: ' Asha ', contacts: [], other: 1 })).toEqual({ value: { name: 'Asha', contacts: [] }, errors: {} });
  expect(checkForm(person, { name: '', contacts: [{ email: 'nope' }] })).toEqual({ errors: { name: 'Enter a name.', 'contacts.0.email': 'Enter a valid email address' } });
});

describe('rules', () => {
  it('let an optional value be empty and check the rest as the server does', () => {
    for (const rule of [rules.text(), rules.email(), rules.phone(), rules.url(), rules.day()]) expect(read(rule, '  ')).toBe('');
    expect(read(rules.text(3), ' abc ')).toBe('abc');
    expect([' a ', ' ', null].map((typed) => read(rules.textOrNull(), typed))).toEqual(['a', null, null]);
    expect(read(rules.email(), 'a@b')).toBe('Enter a valid email address');
    expect(read(rules.email().required('Give it.'), '')).toBe('Give it.');
    expect(read(rules.phone(), '12')).toBe('Enter a valid phone number, like +91 98765 43210');
    expect(read(rules.url(), 'x.com')).toBe('Enter a full link starting with https://');
    expect(read(rules.day(), '2026-02-30')).toBe('Enter a date');
  });

  it('read whole numbers and money', () => {
    for (const typed of ['', 'x', '1.5', '0', '11']) expect(read(rules.whole(1, 10), typed)).toBe('Enter a whole number from 1 to 10.');
    expect(read(rules.whole(1, 10, 'One to ten.'), '')).toBe('One to ten.');
    expect(read(rules.whole(1, 10), '7')).toBe(7);
    expect(read(rules.whole(1, 10).notRequired(), '')).toBeUndefined();
    expect(read(rules.money(), '')).toBeUndefined();
    expect(read(rules.money(), '-1')).toBe('Amounts cannot be negative');
    expect(read(rules.money(), '1.234')).toBe('Use at most 2 decimals');
    expect(read(rules.money(), '1.23')).toBe(1.23);
  });
});
