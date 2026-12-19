/** The small readers the HR pages share: JSON kept in longtext fields and the words for stored values. */
import { mockApi, record } from '@dashapp/platform-ui/testing';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseJson, useEvery } from './api.ts';
import { M } from './fixtures.ts';
import { label, STATUS } from './labels.ts';

describe('parseJson', () => {
  it('reads JSON, and falls back for empty, non-text or broken values', () => {
    expect(parseJson('[1,2]', [])).toEqual([1, 2]);
    expect(parseJson('  ', ['x'])).toEqual(['x']);
    expect(parseJson(42, null)).toBeNull();
    expect(parseJson('{not json', { ok: false })).toEqual({ ok: false });
  });
});

describe('useEvery', () => {
  const PATH = `GET ${M('employees')}`;
  const people = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => record({ name: `P${from + i}` }, { id: `p${from + i}` }));
  const answer = (items: unknown[], total: number) => ({ items, total, page: 1, pageSize: 100 });
  const paged = (rest: (page: string) => unknown) => (call: { query: URLSearchParams }) => (call.query.get('page') ? rest(call.query.get('page')!) : answer(people(0, 100), 250));
  const load = () => renderHook(() => useEvery('acme', 'employees', {}));

  it('gathers every page, and stops at one that is empty', async () => {
    const api = mockApi({ [PATH]: paged((page) => (page === '2' ? answer(people(100, 200), 250) : answer(people(200, 250), 250))) });
    const { result } = load();
    await waitFor(() => expect(result.current.data).toHaveLength(250));
    expect(result.current.loading).toBe(false);
    api.set(PATH, paged(() => answer([], 250)));
    result.current.reload();
    await waitFor(() => expect(result.current.data).toHaveLength(100));
  });

  it('says when a later page fails, and forgets the list when the page closes', async () => {
    const api = mockApi({ [PATH]: paged(() => ({ status: 500, body: { error: 'Employees are unavailable' } })) });
    const { result, unmount } = load();
    await waitFor(() => expect(result.current.error?.message).toBe('Employees are unavailable'));
    expect(result.current.data).toBeNull();
    unmount();
    const before = api.to(PATH).length;
    api.set(PATH, paged(() => {
      queueMicrotask(() => other.unmount());
      return { status: 500, body: { error: 'Too late' } };
    }));
    const other = load();
    await waitFor(() => expect(api.to(PATH)).toHaveLength(before + 2));
    await new Promise((done) => { setTimeout(done, 20); });
    expect(other.result.current.error).toBeNull();
  });
});

describe('label', () => {
  it('names a known value, shows an unknown one as it is, and nothing for a non-text value', () => {
    expect(label(STATUS, 'on-notice')).toBe('On notice');
    expect(label(STATUS, 'paused')).toBe('paused');
    expect(label(STATUS, null)).toBe('');
  });
});
