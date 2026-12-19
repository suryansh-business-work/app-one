import { describe, expect, it } from 'vitest';
import { eachDay, formatMonth, lastDayOf, monthGrid, parseMonth, shiftMonth, todayKey, weekdayNames } from './dates.ts';
import { fileList, initialFormValues, isFileValue, isoToLocalInput, recordTitle } from './fields.ts';
import { checkField } from './test/checkField.ts';
import { displayValue, formatBytes, formatDate, formatDateTime, formatRelative, formatValue, initials, optionLabel, titleCase } from './format.ts';
import { record } from './test/fixtures.ts';
import type { Field, FileValue } from './types.ts';

const f = (type: Field['type'], extra: Partial<Field> = {}): Field => ({ key: 'x', label: 'X', type, ...extra });
const pdf: FileValue = { id: 'f1', name: 'a.pdf', mime: 'application/pdf', size: 10 };

describe('dates that are not dates', () => {
  it('leaves month keys that do not parse as they are', () => {
    expect(parseMonth('December')).toBeNull();
    expect(shiftMonth('nope', 1)).toBe('nope');
    expect(lastDayOf('2026-13')).toBe('2026-13');
    expect(formatMonth('soon')).toBe('soon');
    expect(monthGrid('2026')).toEqual([]);
    expect(eachDay('2026-01-01', 'later')).toEqual([]);
  });

  it('names months and weekdays in the viewer\'s language', () => {
    expect(formatMonth('2026-12')).toBe(new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 1))));
    const names = weekdayNames();
    expect(names).toHaveLength(7);
    expect(names[0]).toBe(new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1))));
    expect(todayKey(new Date(2026, 6, 4))).toBe('2026-07-04');
  });
});

describe('form values', () => {
  it('recognises stored files', () => {
    expect(isFileValue(null)).toBe(false);
    expect(isFileValue('a.pdf')).toBe(false);
    expect(isFileValue({ id: 'f1', name: 'a.pdf' })).toBe(false);
    expect(fileList(pdf)).toEqual([pdf]);
    expect(fileList('a.pdf')).toEqual([]);
    expect(fileList([pdf, 'x'])).toEqual([pdf]);
  });

  it('shows an instant in a datetime input in the viewer\'s zone', () => {
    expect(isoToLocalInput(new Date(2026, 11, 12, 9, 5).toISOString())).toBe('2026-12-12T09:05');
    expect(isoToLocalInput('whenever')).toBe('');
  });

  it('fills files, lists, datetimes and empty values from a record', () => {
    const fields = [f('file', { key: 'doc' }), f('tags', { key: 'tags' }), f('datetime', { key: 'at' }), f('text', { key: 'note' })];
    const at = new Date(2026, 0, 2, 3, 4).toISOString();
    expect(initialFormValues(fields, record({ doc: pdf, tags: 'not-a-list', at, note: null }))).toEqual({ doc: [pdf], tags: [], at: '2026-01-02T03:04', note: '' });
    expect(initialFormValues(fields, record({ tags: ['a', 2] }))).toMatchObject({ tags: ['a', '2'], doc: [], at: '', note: '' });
  });

  it('checks files, lists and text that is missing', () => {
    const doc = f('file', { label: 'Doc', required: true });
    expect(checkField(doc, [])).toEqual({ value: null, error: 'Doc is required' });
    expect(checkField({ ...doc, required: false }, undefined)).toEqual({ value: null });
    const many = Array.from({ length: 11 }, (_, i) => ({ ...pdf, id: `f${i}` }));
    expect(checkField({ ...doc, multiple: true }, many)).toEqual({ value: many, error: 'Attach at most 10 files' });
    expect(checkField(f('tags'), undefined)).toEqual({ value: null });
    expect(checkField(f('tags', { required: true }), true)).toEqual({ value: null, error: 'Choose at least one' });
    expect(checkField(f('tags'), [' a ', 'b'])).toEqual({ value: ['a', 'b'] });
    expect(checkField(f('text', { required: true }), ['x'])).toEqual({ value: null, error: 'X is required' });
    expect(checkField(f('ref'), ' r1 ')).toEqual({ value: 'r1' });
  });

  it('rejects malformed dates, links and patterns', () => {
    expect(checkField(f('date'), '12/12/2026')).toEqual({ value: '12/12/2026', error: 'Enter a date' });
    expect(checkField(f('datetime'), 'tomorrow')).toEqual({ value: 'tomorrow', error: 'Enter a date and time' });
    expect(checkField(f('url'), 'not a link')).toEqual({ value: 'not a link', error: 'Enter a full link starting with https://' });
    expect(checkField(f('url'), 'http://x.com').error).toBeUndefined();
    expect(checkField(f('text', { pattern: '^\\d+$' }), 'abc')).toEqual({ value: 'abc', error: 'This value is not in the expected format' });
    expect(checkField(f('text', { pattern: '^\\d+$' }), '42')).toEqual({ value: '42' });
    expect(checkField(f('select'), 'a').error).toBe('Choose one of the options');
  });

  it('uses the title field or the fallback for a record\'s title', () => {
    expect(recordTitle('name', record({ name: 'Big' }), 'Deal')).toBe('Big');
    expect(recordTitle('name', record({ name: '  ' }), 'Deal')).toBe('Deal');
    expect(recordTitle('name', record({ name: 3 }), 'Deal')).toBe('Deal');
  });
});

describe('formatting edge cases', () => {
  const nf = (options: Intl.NumberFormatOptions, value: number) => new Intl.NumberFormat(undefined, options).format(value);

  it('formats money, compact money and numbers that are not finite', () => {
    expect(formatValue(undefined, 'number')).toBe('—');
    expect(formatValue(Number.NaN, 'currency')).toBe('—');
    expect(formatValue(12.345, 'number')).toBe(nf({ maximumFractionDigits: 2 }, 12.345));
    expect(formatValue(12.5, 'currency', 'EUR', true)).toBe(nf({ style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }, 12.5));
    expect(formatValue(-25_000, 'currency', 'EUR', true)).toBe(nf({ style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 }, -25_000));
  });

  it('leaves dates it cannot read as they are', () => {
    expect(formatDate('next week')).toBe('next week');
    expect(formatDate('2026-08-15')).toBe(new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(2026, 7, 15)));
    expect(formatDateTime('never')).toBe('never');
    expect(formatRelative('never')).toBe('never');
    expect(formatRelative(new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString())).toBe('about 3 hours ago');
  });

  it('displays every kind of stored value', () => {
    expect(displayValue(f('text'), undefined)).toBe('—');
    expect(displayValue(f('text'), '')).toBe('—');
    expect(displayValue(f('file'), pdf)).toBe('a.pdf');
    expect(displayValue(f('file'), [{ id: 'x' }, null])).toBe('—');
    expect(displayValue(f('tags'), ['a', 'b'])).toBe('a, b');
    expect(displayValue(f('boolean'), false)).toBe('No');
    expect(displayValue(f('currency', { currency: 'EUR' }), 5)).toBe(formatValue(5, 'currency', 'EUR'));
    expect(displayValue(f('number'), 5)).toBe(formatValue(5, 'number'));
    expect(displayValue(f('date'), '2026-08-15')).toBe(formatDate('2026-08-15'));
    expect(displayValue(f('datetime'), '2026-08-15T10:00:00Z')).toBe(formatDateTime('2026-08-15T10:00:00Z'));
    expect(displayValue(f('select'), 'gone')).toBe('gone');
    expect(optionLabel(f('select', { options: [{ value: 'a', label: 'A' }] }), 'a')).toBe('A');
  });

  it('sizes files in B, KB, MB and GB', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe(`${nf({ maximumFractionDigits: 1 }, 1.5)} KB`);
    expect(formatBytes(15 * 1024 * 1024)).toBe('15 MB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3 GB');
    expect(formatBytes(2048 * 1024 ** 3)).toBe(`${nf({ maximumFractionDigits: 0 }, 2048)} GB`);
  });

  it('makes initials and title case', () => {
    expect(initials('  ')).toBe('?');
    expect(initials('ada lovelace byron')).toBe('AL');
    expect(titleCase('workspace')).toBe('Workspace');
  });
});
