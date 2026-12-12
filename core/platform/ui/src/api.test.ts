import { describe, expect, it, vi } from 'vitest';
import { ApiError, boardQuery, eventsQuery, listQuery, localToday, loginUrl, request, summaryPath, toApiError } from './api.ts';
import { jsonResponse } from './test/fixtures.ts';

describe('request', () => {
  it('sends x-portal-request on writes but not on reads', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await request('/api/session');
    await request('/api/o/acme/m/deals', { method: 'POST', body: { values: { name: 'A' } } });
    await request('/api/o/acme/m/deals/1', { method: 'DELETE' });
    const headers = fetchMock.mock.calls.map((call) => (call as unknown as [string, RequestInit])[1].headers as Record<string, string>);
    expect(headers[0]?.['x-portal-request']).toBeUndefined();
    expect(headers[1]?.['x-portal-request']).toBe('1');
    expect(headers[1]?.['content-type']).toBe('application/json');
    expect(headers[2]?.['x-portal-request']).toBe('1');
    expect((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body).toBe('{"values":{"name":"A"}}');
  });

  it('redirects to the sign-in page on 401, keeping this page as return', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'Sign in', login: 'https://app.dashapp.cloud/sso' }, 401)));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, href: 'http://localhost:5173/o/acme/deals?x=1', assign });
    await expect(request('/api/session')).rejects.toMatchObject({ status: 401 });
    expect(assign).toHaveBeenCalledWith(`https://app.dashapp.cloud/sso?return=${encodeURIComponent('http://localhost:5173/o/acme/deals?x=1')}`);
  });

  it('keeps a return the server already set', () => {
    expect(loginUrl('https://app.dashapp.cloud/sso?return=https%3A%2F%2Fcrm.dashapp.cloud%2F', 'http://localhost/x'))
      .toBe('https://app.dashapp.cloud/sso?return=https%3A%2F%2Fcrm.dashapp.cloud%2F');
  });

  it('turns error bodies into ApiError with field messages', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'Check the form', fields: { name: 'Name is required', bad: 3 } }, 422)));
    const error = await request('/api/o/acme/m/deals', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, message: 'Check the form', fields: { name: 'Name is required' } });
  });

  it('copes with non-JSON errors and 204', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Bad gateway', { status: 502 })));
    await expect(request('/api/x')).rejects.toMatchObject({ status: 502, message: 'Request failed (502)' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    await expect(request('/api/x', { method: 'DELETE' })).resolves.toBeNull();
  });

  it('keeps the 409 body so the current record can be shown', () => {
    const current = { id: '1', version: 3 };
    expect(toApiError(409, { error: 'Changed', current }).body).toEqual({ error: 'Changed', current });
  });
});

describe('query strings', () => {
  it('builds list queries with search, filters, sort, page and deleted', () => {
    const query = listQuery({ q: '  acme ', filters: { stage: 'won', hot: '', tags: 'a' }, sort: { field: 'value', dir: 'desc' }, page: 2, pageSize: 50, deleted: true });
    expect(query).toBe('q=acme&f.stage=won&f.tags=a&sort=value&dir=desc&page=2&pageSize=50&deleted=1');
  });

  it('leaves out empty parts', () => {
    expect(listQuery({ q: ' ', filters: {}, page: 1, pageSize: 25 })).toBe('page=1&pageSize=25');
    expect(boardQuery('', { stage: 'new' })).toBe('f.stage=new');
  });

  it('builds event and summary queries', () => {
    expect(eventsQuery({ q: '', type: 'crm.deals', source: 'crm', page: 1, pageSize: 25 })).toBe('type=crm.deals&source=crm&page=1&pageSize=25');
    expect(localToday(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(summaryPath('acme', new Date(2026, 11, 12))).toMatch(/^\/api\/o\/acme\/summary\?tz=.+&today=2026-12-12$/);
  });
});
