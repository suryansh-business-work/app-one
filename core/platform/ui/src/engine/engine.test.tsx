import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api.ts';
import { PortalContext } from '../context.ts';
import { definition, session } from '../test/fixtures.ts';
import { FakeEventSource, stubEventSource } from '../test/eventSource.ts';
import { jobFixture as job } from '../test/jobs.ts';
import { jsonResponse, mockApi } from '../testing.tsx';
import {
  cancelJob, dismissFinishedJobs, dismissJob, getJob, isJobActive, jobPath, jobProcessed, jobsPath, listJobs, mergeJob, retryJob, useJob, useJobs,
} from './jobs.ts';
import {
  layoutPath, loadLayout, readCachedLayout, resetLayout, saveLayout, useSavedLayout, writeCachedLayout,
} from './layouts.ts';
import { asError, useOrgSlug } from './org.ts';
import { searchStaff, staffByEmails, staffPath, useStaffSearch } from './staff.ts';
import { streamPath, subscribeStream, useEventStream, useOrgStream } from './stream.ts';
import { createView, deleteView, listViews, updateView, useTableViews, viewPath, viewsPath, type TableView } from './views.ts';

const org = session.orgs[0]!;
const inPortal = ({ children }: Readonly<{ children: ReactNode }>) => <PortalContext.Provider value={{ definition, session, org }}>{children}</PortalContext.Provider>;
const late = async () => {
  let answer: (r: Response) => void = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; })));
  return { answer: async (r: Response) => act(async () => { answer(r); await Promise.resolve(); }) };
};

beforeEach(() => localStorage.clear());

describe('org', () => {
  it('asError wraps anything thrown; useOrgSlug prefers the given org, then the open one, else null', () => {
    expect(asError('x')).toEqual(new Error('x'));
    const e = new Error('y');
    expect(asError(e)).toBe(e);
    expect(renderHook(() => useOrgSlug()).result.current).toBeNull();
    expect(renderHook(() => useOrgSlug(), { wrapper: inPortal }).result.current).toBe('acme');
    expect(renderHook(() => useOrgSlug('globex'), { wrapper: inPortal }).result.current).toBe('globex');
  });
});

describe('layouts', () => {
  const PATH = '/api/o/acme/layouts/crm-home';

  it('builds paths, caches in localStorage and survives broken storage', () => {
    expect(layoutPath('acme', 'crm home')).toBe('/api/o/acme/layouts/crm%20home');
    expect(readCachedLayout('acme', 'k')).toBeNull();
    writeCachedLayout('acme', 'k', { a: 1 });
    expect(readCachedLayout('acme', 'k')).toEqual({ a: 1 });
    writeCachedLayout('acme', 'k', null);
    expect(readCachedLayout('acme', 'k')).toBeNull();
    localStorage.setItem('dashapp.layout.acme.bad', '{');
    expect(readCachedLayout('acme', 'bad')).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => writeCachedLayout('acme', 'k', 1)).not.toThrow();
  });

  it('loads, saves and resets on the server', async () => {
    const api = mockApi({
      [`GET ${PATH}`]: { board: 'crm-home', layout: [1], updatedAt: '2026-12-01T10:00:00Z' },
      'GET /api/o/acme/layouts/empty': { board: 'empty', layout: null, updatedAt: null },
      [`PUT ${PATH}`]: { board: 'crm-home', layout: [2], updatedAt: null },
      [`DELETE ${PATH}`]: { status: 204 },
      'PUT /api/o/acme/layouts/down': { status: 500, body: { error: 'down' } },
    });
    await expect(loadLayout('acme', 'crm-home')).resolves.toEqual([1]);
    await expect(loadLayout('acme', 'empty')).resolves.toBeNull();
    await saveLayout('acme', 'crm-home', [2]);
    expect(api.to(`PUT ${PATH}`)[0]!.body).toEqual({ layout: [2] });
    expect(readCachedLayout('acme', 'crm-home')).toEqual([2]);
    await resetLayout('acme', 'crm-home');
    expect(readCachedLayout('acme', 'crm-home')).toBeNull();
    expect(api.to(`DELETE ${PATH}`)).toHaveLength(1);
    await expect(saveLayout('acme', 'down', 1)).rejects.toBeInstanceOf(ApiError);
  });

  it('useSavedLayout shows the cached copy, then the server value, and saves and resets', async () => {
    writeCachedLayout('acme', 'crm-home', ['cached']);
    const api = mockApi({
      [`GET ${PATH}`]: { board: 'crm-home', layout: ['server'], updatedAt: null },
      [`PUT ${PATH}`]: { board: 'crm-home', layout: ['mine'], updatedAt: null },
      [`DELETE ${PATH}`]: { status: 204 },
    });
    const isList = (v: unknown): v is string[] => Array.isArray(v);
    const { result } = renderHook(() => useSavedLayout<string[]>('crm-home', { validate: isList }), { wrapper: inPortal });
    expect(result.current.value).toEqual(['cached']);
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.value).toEqual(['server']));
    expect(result.current.loading).toBe(false);
    expect(readCachedLayout('acme', 'crm-home')).toEqual(['server']);
    await act(() => result.current.save(['mine']));
    expect(result.current.value).toEqual(['mine']);
    expect(api.to(`PUT ${PATH}`)).toHaveLength(1);
    await act(() => result.current.reset());
    expect(result.current.value).toBeNull();
    expect(readCachedLayout('acme', 'crm-home')).toBeNull();
  });

  it('useSavedLayout drops values of the wrong shape, follows the server when it has none, and reports errors', async () => {
    writeCachedLayout('acme', 'w', 'not a list');
    writeCachedLayout('acme', 'y', 'stale');
    mockApi({
      'GET /api/o/acme/layouts/w': { board: 'w', layout: 'still not a list', updatedAt: null },
      'GET /api/o/acme/layouts/x': { status: 500, body: { error: 'down' } },
      'GET /api/o/acme/layouts/y': { board: 'y', layout: null, updatedAt: null },
    });
    const isList = (v: unknown): v is string[] => Array.isArray(v);
    const w = renderHook(() => useSavedLayout<string[]>('w', { validate: isList }), { wrapper: inPortal });
    expect(w.result.current.value).toBeNull();
    await waitFor(() => expect(w.result.current.loading).toBe(false));
    expect(w.result.current.value).toBeNull();
    const x = renderHook(() => useSavedLayout<string>('x'), { wrapper: inPortal });
    await waitFor(() => expect(x.result.current.error?.message).toBe('down'));
    const y = renderHook(() => useSavedLayout<string>('y'), { wrapper: inPortal });
    expect(y.result.current.value).toBe('stale');
    await waitFor(() => expect(y.result.current.loading).toBe(false));
    expect(y.result.current.value).toBeNull();
  });

  it('useSavedLayout outside an organization keeps values in memory only, and drops an answer after unmount', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useSavedLayout<number>('z'));
    expect(result.current.loading).toBe(false);
    await act(() => result.current.save(5));
    expect(result.current.value).toBe(5);
    await act(() => result.current.reset());
    expect(result.current.value).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    const slow = await late();
    const { unmount } = renderHook(() => useSavedLayout<number>('slow'), { wrapper: inPortal });
    unmount();
    await slow.answer(jsonResponse({ error: 'gone' }, 500));
  });
});

describe('saved table views', () => {
  const view = (extra: Partial<TableView<{ q: string }>> = {}): TableView<{ q: string }> => ({
    id: 'v1', table: 'crm-leads', name: 'Hot', state: { q: 'hot' }, isDefault: false, version: 1, createdAt: '', updatedAt: '', ...extra,
  });
  const LIST = 'GET /api/o/acme/views/crm-leads';

  it('calls the view routes', async () => {
    expect(viewsPath('acme', 'crm leads')).toBe('/api/o/acme/views/crm%20leads');
    expect(viewPath('acme', 'crm-leads', 'a/b')).toBe('/api/o/acme/views/crm-leads/a%2Fb');
    const api = mockApi({
      [LIST]: { items: [view()] },
      'POST /api/o/acme/views/crm-leads': view({ id: 'v2' }),
      'PUT /api/o/acme/views/crm-leads/v1': view({ version: 2 }),
      'DELETE /api/o/acme/views/crm-leads/v1': { status: 204 },
    });
    await expect(listViews('acme', 'crm-leads')).resolves.toEqual([view()]);
    await expect(createView('acme', 'crm-leads', { name: 'Hot', state: { q: 'hot' }, isDefault: true })).resolves.toMatchObject({ id: 'v2' });
    expect(api.calls[1]!.body).toEqual({ name: 'Hot', state: { q: 'hot' }, isDefault: true });
    await expect(updateView('acme', 'crm-leads', view(), { name: 'Hotter' })).resolves.toMatchObject({ version: 2 });
    expect(api.calls[2]!.body).toEqual({ name: 'Hotter', version: 1 });
    await expect(deleteView('acme', 'crm-leads', 'v1')).resolves.toBeFalsy();
  });

  it('useTableViews lists the views and re-reads them after every change', async () => {
    const api = mockApi({
      [LIST]: { items: [view()] },
      'POST /api/o/acme/views/crm-leads': view({ id: 'v2' }),
      'PUT /api/o/acme/views/crm-leads/v1': view({ version: 2 }),
      'DELETE /api/o/acme/views/crm-leads/v1': { status: 204 },
    });
    const { result } = renderHook(() => useTableViews<{ q: string }>('crm-leads'), { wrapper: inPortal });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.views).toEqual([view()]));
    expect(result.current.loading).toBe(false);
    await act(async () => { expect(await result.current.create({ name: 'New', state: { q: '' } })).toMatchObject({ id: 'v2' }); });
    await waitFor(() => expect(api.to(LIST)).toHaveLength(2));
    await act(async () => { expect(await result.current.update(view(), { isDefault: true })).toMatchObject({ version: 2 }); });
    await waitFor(() => expect(api.to(LIST)).toHaveLength(3));
    await act(() => result.current.remove(view()));
    await waitFor(() => expect(api.to(LIST)).toHaveLength(4));
    api.set(LIST, { status: 500, body: { error: 'down' } });
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error?.message).toBe('down'));
  });

  it('useTableViews holds nothing when off or outside an organization, and drops a late answer', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const off = renderHook(() => useTableViews('crm-leads', { enabled: false }), { wrapper: inPortal });
    expect(off.result.current.loading).toBe(false);
    expect(off.result.current.views).toEqual([]);
    const none = renderHook(() => useTableViews('crm-leads'));
    expect(none.result.current.loading).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    const slow = await late();
    const { unmount } = renderHook(() => useTableViews('crm-leads'), { wrapper: inPortal });
    unmount();
    await slow.answer(jsonResponse({ error: 'late' }, 500));
  });
});

describe('stream', () => {
  afterEach(() => { FakeEventSource.all = []; });

  it('does nothing without EventSource', () => {
    const off = subscribeStream('/s', 'job', () => undefined);
    expect(off()).toBeUndefined();
    const { result } = renderHook(() => useEventStream('/s', { job: () => undefined }));
    expect(result.current).toBe('unsupported');
  });

  it('shares one connection per URL, parses JSON, and closes with the last listener', () => {
    const ES = stubEventSource();
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeStream('/s', 'job', a);
    const offB = subscribeStream('/s', 'job', b);
    const offC = subscribeStream('/s', 'record', a);
    expect(ES.all).toHaveLength(1);
    expect(ES.all[0]!.init).toEqual({ withCredentials: true });
    ES.all[0]!.send('job', { id: 1 });
    expect(a).toHaveBeenCalledWith({ id: 1 }, expect.any(MessageEvent));
    expect(b).toHaveBeenCalledTimes(1);
    ES.all[0]!.send('job', 'not json');
    expect(a).toHaveBeenLastCalledWith('not json', expect.any(MessageEvent));
    ES.all[0]!.dispatchEvent(new MessageEvent('job', { data: { raw: true } }));
    expect(a).toHaveBeenLastCalledWith({ raw: true }, expect.any(MessageEvent));
    offA();
    offC();
    expect(ES.all[0]!.closed).toBe(false);
    offB();
    expect(ES.all[0]!.closed).toBe(true);
    subscribeStream('/s', 'job', a)();
    expect(ES.all).toHaveLength(2);
  });

  it('useEventStream reports status, calls the latest handler, and resubscribes when names change', () => {
    const ES = stubEventSource();
    const first = vi.fn();
    const handlers: Record<string, (d: unknown) => void> = { job: first };
    const { result, rerender, unmount } = renderHook(({ h }) => useEventStream('/s', h), { initialProps: { h: handlers } });
    expect(result.current).toBe('connecting');
    act(() => ES.all[0]!.open());
    expect(result.current).toBe('open');
    act(() => ES.all[0]!.fail(false));
    expect(result.current).toBe('connecting');
    act(() => ES.all[0]!.fail(true));
    expect(result.current).toBe('closed');
    ES.all[0]!.send('job', 1);
    expect(first).toHaveBeenCalledWith(1);
    // A handler removed from the same object is skipped.
    delete handlers.job;
    ES.all[0]!.send('job', 2);
    expect(first).toHaveBeenCalledTimes(1);
    // A resync with nobody asking for it is ignored.
    ES.all[0]!.send('resync', {});
    const second = vi.fn();
    rerender({ h: { record: second } });
    ES.all.at(-1)!.send('record', 3);
    expect(second).toHaveBeenCalledWith(3);
    unmount();
    expect(ES.all.every((s) => s.closed)).toBe(true);
  });

  it('asks for a resync on a resync event and after a reconnect, not on the first open', () => {
    const ES = stubEventSource();
    const onResync = vi.fn();
    renderHook(() => useEventStream('/r', { job: () => undefined }, onResync));
    act(() => ES.all[0]!.open());
    expect(onResync).not.toHaveBeenCalled();
    act(() => ES.all[0]!.send('resync', {}));
    expect(onResync).toHaveBeenCalledTimes(1);
    act(() => { ES.all[0]!.fail(false); ES.all[0]!.open(); });
    expect(onResync).toHaveBeenCalledTimes(2);
    // A hook joining an open stream counts a later open as a reconnect too.
    const joined = vi.fn();
    renderHook(() => useEventStream('/r', {}, joined));
    act(() => { ES.all[0]!.fail(false); ES.all[0]!.open(); });
    expect(joined).toHaveBeenCalledTimes(1);
  });

  it('useEventStream with no URL listens to nothing; useOrgStream uses the open organization', () => {
    const ES = stubEventSource();
    renderHook(() => useEventStream(null, { job: () => undefined }));
    expect(ES.all).toHaveLength(0);
    renderHook(() => useOrgStream({ job: () => undefined }, { enabled: false }), { wrapper: inPortal });
    expect(ES.all).toHaveLength(0);
    renderHook(() => useOrgStream({ job: () => undefined }), { wrapper: inPortal });
    expect(ES.all[0]!.url).toBe(streamPath('acme'));
    expect(streamPath('acme')).toBe('/api/o/acme/live');
  });

  it('a second hook on an open stream starts as open', () => {
    const ES = stubEventSource();
    renderHook(() => useEventStream('/t', { a: () => undefined }));
    act(() => ES.all[0]!.open());
    const { result } = renderHook(() => useEventStream('/t', {}));
    expect(result.current).toBe('open');
  });
});

describe('jobs', () => {
  it('helpers: paths, active, processed and merge', () => {
    expect(jobsPath('acme')).toBe('/api/o/acme/jobs');
    expect(jobPath('acme', 'a/b')).toBe('/api/o/acme/jobs/a%2Fb');
    expect(isJobActive(job())).toBe(true);
    expect(isJobActive(job({ status: 'failed' }))).toBe(false);
    expect(jobProcessed(job({ succeeded: 4, failed: 2 }))).toBe(6);
    const a = job({ id: 'a' });
    const b = job({ id: 'b' });
    expect(mergeJob([a], b).map((j) => j.id)).toEqual(['b', 'a']);
    expect(mergeJob([a, b], { ...a, succeeded: 9 })[0]!.succeeded).toBe(9);
    expect(mergeJob([a, b], { ...a, dismissed: true }).map((j) => j.id)).toEqual(['b']);
  });

  it('calls the job routes', async () => {
    const api = mockApi({
      'GET /api/o/acme/jobs': { items: [job()], total: 1, page: 1, pageSize: 20 },
      'GET /api/o/acme/jobs/j1': job(),
      'POST /api/o/acme/jobs/j1/cancel': job({ status: 'cancelled' }),
      'POST /api/o/acme/jobs/j1/retry': { status: 201, body: job({ id: 'j2', retryOf: 'j1' }) },
      'POST /api/o/acme/jobs/j1/dismiss': { status: 204 },
      'POST /api/o/acme/jobs/dismiss-finished': { dismissed: 3 },
    });
    await listJobs('acme');
    expect(api.calls[0]!.query.toString()).toBe('mine=1&pageSize=20');
    await listJobs('acme', { mine: false, kind: 'crm.recalc', status: 'failed', pageSize: 5 });
    expect(api.calls[1]!.query.toString()).toBe('kind=crm.recalc&status=failed&pageSize=5');
    await expect(getJob('acme', 'j1')).resolves.toMatchObject({ id: 'j1' });
    await expect(cancelJob('acme', 'j1')).resolves.toMatchObject({ status: 'cancelled' });
    await expect(retryJob('acme', 'j1')).resolves.toMatchObject({ id: 'j2', retryOf: 'j1' });
    await expect(dismissJob('acme', 'j1')).resolves.toBeFalsy();
    await expect(dismissFinishedJobs('acme')).resolves.toEqual({ dismissed: 3 });
  });

  it('useJobs lists, follows the stream, cancels, retries, dismisses and tracks', async () => {
    const ES = stubEventSource();
    const api = mockApi({
      'GET /api/o/acme/jobs': { items: [job(), job({ id: 'old', status: 'completed', percent: 1 }), job({ id: 'theirs', status: 'failed', mine: false })], total: 3, page: 1, pageSize: 3 },
      'POST /api/o/acme/jobs/j1/cancel': job({ status: 'cancelled', canCancel: false }),
      'POST /api/o/acme/jobs/j1/retry': { status: 201, body: job({ id: 'j9', retryOf: 'j1' }) },
      'POST /api/o/acme/jobs/j9/dismiss': { status: 204 },
      'POST /api/o/acme/jobs/dismiss-finished': { dismissed: 2 },
    });
    const { result } = renderHook(() => useJobs({ kind: 'crm.recalc', pageSize: 3 }), { wrapper: inPortal });
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    expect(result.current.active.map((j) => j.id)).toEqual(['j1']);
    const source = ES.all[0]!;
    act(() => {
      source.send('job', { nope: true });
      source.send('job', job({ id: 'other-kind', kind: 'x' }));
      source.send('job', job({ id: 'not-mine', mine: false }));
      source.send('job', job({ id: 'j2' }));
    });
    expect(result.current.items.map((j) => j.id)).toEqual(['j2', 'j1', 'old']);
    await act(async () => { await result.current.cancel('j1'); });
    expect(result.current.items[1]!.status).toBe('cancelled');
    await act(async () => { await result.current.retry('j1'); });
    expect(result.current.items[0]!.id).toBe('j9');
    await act(() => result.current.dismiss('j9'));
    expect(result.current.items.map((j) => j.id)).toEqual(['j2', 'j1', 'old']);
    act(() => result.current.track(job({ id: 'new' })));
    expect(result.current.items[0]!.id).toBe('new');
    act(() => result.current.track(job({ id: 'gone-elsewhere', mine: false, status: 'failed' })));
    let cleared = 0;
    await act(async () => { cleared = await result.current.dismissFinished(); });
    expect(cleared).toBe(2);
    // Running jobs and other people's stay.
    expect(result.current.items.map((j) => j.id)).toEqual(['gone-elsewhere', 'new', 'j2']);

    const reads = api.to('GET /api/o/acme/jobs').length;
    act(() => source.send('resync', {}));
    await waitFor(() => expect(api.to('GET /api/o/acme/jobs')).toHaveLength(reads + 1));
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it('useJobs keeps only the asked status, shows everyone\'s with mine: false, reports errors, and needs an organization to act', async () => {
    const ES = stubEventSource();
    mockApi({ 'GET /api/o/acme/jobs': { status: 500, body: { error: 'down' } } });
    const all = renderHook(() => useJobs({ mine: false, status: 'failed' }), { wrapper: inPortal });
    await waitFor(() => expect(all.result.current.error?.message).toBe('down'));
    act(() => {
      ES.all[0]!.send('job', job({ id: 'running', mine: false }));
      ES.all[0]!.send('job', job({ id: 'theirs', mine: false, status: 'failed' }));
    });
    expect(all.result.current.items.map((j) => j.id)).toEqual(['theirs']);
    const none = renderHook(() => useJobs());
    expect(none.result.current.loading).toBe(false);
    await expect(none.result.current.cancel('a')).rejects.toThrow('No organization');
    await expect(none.result.current.retry('a')).rejects.toThrow('No organization');
    await expect(none.result.current.dismiss('a')).rejects.toThrow('No organization');
    await expect(none.result.current.dismissFinished()).rejects.toThrow('No organization');
    const off = renderHook(() => useJobs({ enabled: false }), { wrapper: inPortal });
    expect(off.result.current.loading).toBe(false);
  });

  it('useJobs drops an answer that comes after unmount', async () => {
    const slow = await late();
    const { unmount } = renderHook(() => useJobs(), { wrapper: inPortal });
    unmount();
    await slow.answer(jsonResponse({ error: 'late' }, 500));
  });

  it('useJob follows one job, re-reads it on resync, and reports when it finishes', async () => {
    const ES = stubEventSource();
    const api = mockApi({ 'GET /api/o/acme/jobs/j1': job() });
    const onDone = vi.fn();
    const { result } = renderHook(() => useJob('j1', { onDone, pollMs: 1000 }), { wrapper: inPortal });
    await waitFor(() => expect(result.current.job?.status).toBe('running'));
    act(() => ES.all[0]!.send('resync', {}));
    await waitFor(() => expect(api.to('GET /api/o/acme/jobs/j1')).toHaveLength(2));
    act(() => {
      ES.all[0]!.send('job', job({ id: 'other' }));
      ES.all[0]!.send('job', job({ status: 'completed', succeeded: 10, percent: 1 }));
    });
    expect(result.current.job?.status).toBe('completed');
    expect(onDone).toHaveBeenCalledTimes(1);
    act(() => ES.all[0]!.send('job', job({ status: 'failed' })));
    expect(onDone).toHaveBeenCalledTimes(1);
    api.set('GET /api/o/acme/jobs/j1', { status: 404, body: { error: 'gone' } });
    await act(() => result.current.reload());
    expect(result.current.error?.message).toBe('gone');
  });

  it('useJob with no id or no organization reads nothing', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const a = renderHook(() => useJob(null), { wrapper: inPortal });
    const b = renderHook(() => useJob('j1'));
    await act(() => a.result.current.reload());
    await act(() => b.result.current.reload());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('staff', () => {
  const asha = { email: 'asha@acme.com', name: 'Asha Rao', role: 'admin' as const };

  it('searches and reads by emails', async () => {
    const api = mockApi({ 'GET /api/o/acme/staff': { items: [asha] } });
    expect(staffPath('acme')).toBe('/api/o/acme/staff');
    await expect(searchStaff('acme', ' as ')).resolves.toEqual([asha]);
    expect(api.calls[0]!.query.toString()).toBe('q=as&limit=20');
    await searchStaff('acme', '', { limit: 500 });
    expect(api.calls[1]!.query.toString()).toBe('limit=50');
    await expect(staffByEmails('acme', ['', 'a@x.com', 'a@x.com', 'b@y.com'])).resolves.toEqual([asha]);
    expect(api.calls[2]!.query.get('emails')).toBe('a@x.com,b@y.com');
    await expect(staffByEmails('acme', [''])).resolves.toEqual([]);
    expect(api.calls).toHaveLength(3);
  });

  it('useStaffSearch debounces, loads and reports errors', async () => {
    const api = mockApi({ 'GET /api/o/acme/staff': { items: [asha] } });
    const { result, rerender } = renderHook(({ q }) => useStaffSearch(q, { limit: 5 }), { wrapper: inPortal, initialProps: { q: '' } });
    await waitFor(() => expect(result.current.items).toEqual([asha]));
    expect(result.current.loading).toBe(false);
    rerender({ q: 'as' });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(api.calls.some((c) => c.query.get('q') === 'as')).toBe(true));
    api.set('GET /api/o/acme/staff', { status: 500, body: { error: 'down' } });
    rerender({ q: 'asha' });
    await waitFor(() => expect(result.current.error?.message).toBe('down'));
  });

  it('useStaffSearch does nothing when disabled or outside an organization, and drops late answers', async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchMock);
    renderHook(() => useStaffSearch('a', { enabled: false }), { wrapper: inPortal });
    renderHook(() => useStaffSearch('a'));
    await new Promise((r) => setTimeout(r, 300));
    expect(fetchMock).not.toHaveBeenCalled();
    const slow = await late();
    const { unmount } = renderHook(() => useStaffSearch(''), { wrapper: inPortal });
    unmount();
    await slow.answer(jsonResponse({ error: 'late' }, 500));
  });
});
