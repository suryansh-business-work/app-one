/** The small readers the HR pages share: JSON kept in longtext fields and the words for stored values. */
import { describe, expect, it } from 'vitest';
import { parseJson } from './api.ts';
import { label, STATUS } from './labels.ts';

describe('parseJson', () => {
  it('reads JSON, and falls back for empty, non-text or broken values', () => {
    expect(parseJson('[1,2]', [])).toEqual([1, 2]);
    expect(parseJson('  ', ['x'])).toEqual(['x']);
    expect(parseJson(42, null)).toBeNull();
    expect(parseJson('{not json', { ok: false })).toEqual({ ok: false });
  });
});

describe('label', () => {
  it('names a known value, shows an unknown one as it is, and nothing for a non-text value', () => {
    expect(label(STATUS, 'on-notice')).toBe('On notice');
    expect(label(STATUS, 'paused')).toBe('paused');
    expect(label(STATUS, null)).toBe('');
  });
});
