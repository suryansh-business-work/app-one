import { describe, expect, it } from 'vitest';
import { initialFormValues } from './fields.ts';
import { recordSchema } from './records/recordSchema.ts';
import { checkField } from './test/checkField.ts';
import { displayValue, formatValue, initials } from './format.ts';
import { deals, record } from './test/fixtures.ts';
import type { Field } from './types.ts';

const f = (type: Field['type'], extra: Partial<Field> = {}): Field => ({ key: 'x', label: 'X', type, ...extra });

describe('validation', () => {
  it('requires required fields and nulls empty optional ones', () => {
    expect(checkField(f('text', { required: true }), '  ').error).toBe('X is required');
    expect(checkField(f('text'), '')).toEqual({ value: null });
    expect(checkField(f('tags', { required: true }), []).error).toBeDefined();
  });

  it('checks text-like types', () => {
    expect(checkField(f('email'), 'nope').error).toBeDefined();
    expect(checkField(f('email'), 'a@b.co')).toEqual({ value: 'a@b.co' });
    expect(checkField(f('phone'), '+91 98765 43210').error).toBeUndefined();
    expect(checkField(f('phone'), '12ab').error).toBeDefined();
    expect(checkField(f('url'), 'ftp://x.com').error).toBeDefined();
    expect(checkField(f('url'), 'https://x.com').error).toBeUndefined();
    expect(checkField(f('text'), 'a'.repeat(501)).error).toMatch(/500/);
    expect(checkField(f('longtext'), 'a'.repeat(10_000)).error).toBeUndefined();
    expect(checkField(f('longtext'), 'a'.repeat(10_001)).error).toBe('Use at most 10,000 characters');
    expect(checkField({ ...f('longtext'), maxLength: 20_000 }, 'a'.repeat(10_001)).error).toBeUndefined();
    expect(checkField(f('text', { pattern: '^[A-Z]{3}$', patternMessage: 'Three capitals' }), 'abc').error).toBe('Three capitals');
  });

  it('checks numbers, money and dates', () => {
    expect(checkField(f('number'), '-3.5')).toEqual({ value: -3.5 });
    expect(checkField(f('number'), 'abc').error).toBeDefined();
    expect(checkField(f('currency'), '-1').error).toBeDefined();
    expect(checkField(f('currency'), '10.555').error).toBeDefined();
    expect(checkField(f('currency'), '10.55')).toEqual({ value: 10.55 });
    expect(checkField(f('date'), '2026-02-30').error).toBeDefined();
    expect(checkField(f('date'), '2026-02-28')).toEqual({ value: '2026-02-28' });
    expect(checkField(f('datetime'), '2026-12-12T10:30').value).toBe(new Date('2026-12-12T10:30').toISOString());
  });

  it('checks choices, lists and booleans', () => {
    const select = f('select', { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] });
    expect(checkField(select, 'c').error).toBeDefined();
    expect(checkField({ ...select, type: 'multiselect' }, ['a', 'a', 'b'])).toEqual({ value: ['a', 'b'] });
    expect(checkField({ ...select, type: 'multiselect' }, ['z']).error).toBeDefined();
    expect(checkField(f('tags'), Array.from({ length: 31 }, (_, i) => `t${i}`)).error).toMatch(/30/);
    expect(checkField(f('tags'), ['x'.repeat(41)]).error).toBeDefined();
    expect(checkField(f('boolean'), false)).toEqual({ value: false });
  });

  it('validates a whole form into stored values', () => {
    const form = initialFormValues(deals.fields, null);
    expect(form).toEqual({ name: '', stage: 'new', value: '', hot: false });
    expect(() => recordSchema(deals.fields).validateSync(form)).toThrow('Name is required');
    expect(recordSchema(deals.fields).cast({ ...form, value: '1200' })).toEqual({ name: null, stage: 'new', value: 1200, hot: false });
  });

  it('fills the form from a record', () => {
    expect(initialFormValues(deals.fields, record({ name: 'Big', stage: 'won', value: 5 }))).toEqual({ name: 'Big', stage: 'won', value: '5', hot: false });
  });
});

describe('formatting', () => {
  it('formats percent fractions, money and compact numbers', () => {
    expect(formatValue(0.25, 'percent')).toBe(new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 }).format(0.25));
    expect(formatValue(null, 'number')).toBe('—');
    expect(formatValue(1234.5, 'currency', 'USD')).toContain('1,234.5');
    expect(formatValue(25_000, 'number', 'USD', true)).toBe(new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(25_000));
  });

  it('displays values by field type', () => {
    const stage = deals.fields[1] as Field;
    expect(displayValue(stage, 'won')).toBe('Won');
    expect(displayValue(f('boolean'), true)).toBe('Yes');
    expect(displayValue(f('tags'), [])).toBe('—');
    expect(displayValue({ ...stage, type: 'multiselect' }, ['new', 'won'])).toBe('New, Won');
    expect(initials('Acme Corp')).toBe('AC');
    expect(initials('globex')).toBe('GL');
  });
});
