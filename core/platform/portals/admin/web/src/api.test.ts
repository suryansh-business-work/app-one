import { record } from '@dashapp/platform-ui/testing';
import { describe, expect, it } from 'vitest';
import { bool, files, jsonObject, list, matrixOf, num, pageIn, str } from './api.ts';

describe('Admin API values', () => {
  it('reads plain values and falls back on anything else', () => {
    expect(str('a')).toBe('a');
    expect(str(3)).toBe('');
    expect(num(4)).toBe(4);
    expect(num(Number.NaN)).toBeNull();
    expect(num('4')).toBeNull();
    expect(bool(true)).toBe(true);
    expect(bool('true')).toBe(false);
    expect(list(['a', 2, 'b'])).toEqual(['a', 'b']);
    expect(list('a')).toEqual([]);
  });

  it('links only to a page of the portal itself', () => {
    expect(pageIn('https://hr.acme.com', '/o/acme/x')).toBe('https://hr.acme.com/o/acme/x');
    expect(pageIn('https://hr.acme.com', '//evil.com/x')).toBeNull();
    expect(pageIn('https://hr.acme.com', 'javascript:alert(1)')).toBeNull();
    expect(pageIn(undefined, '/x')).toBeNull();
  });

  it('reads one file or many', () => {
    const f = { id: 'f1', name: 'a.png', mime: 'image/png', size: 1 };
    expect(files([f])).toEqual([f]);
    expect(files(f)).toEqual([f]);
    expect(files(null)).toEqual([]);
    expect(files('a.png')).toEqual([]);
  });

  it('reads a stored JSON object and ignores anything else', () => {
    expect(jsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(jsonObject(undefined)).toEqual({});
    expect(jsonObject('   ')).toEqual({});
    expect(jsonObject('[1,2]')).toEqual({});
    expect(jsonObject('null')).toEqual({});
    expect(jsonObject('{broken')).toEqual({});
  });

  it('keeps only real levels of a role', () => {
    expect(matrixOf(record({ permissions: '{"crm":"view","hr":"none","finance":"admin","tech":"manage"}' }))).toEqual({ crm: 'view', tech: 'manage' });
  });
});
