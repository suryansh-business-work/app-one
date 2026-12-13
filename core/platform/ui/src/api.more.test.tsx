import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, errorMessage, fileUrl, recordApi, request, uploadFile, useApi, withQuery } from './api.ts';
import { jsonResponse } from './test/fixtures.ts';

/** A stand-in for XMLHttpRequest that the test answers by hand. */
class FakeXhr {
  static last: FakeXhr | null = null;
  url = '';
  status = 0;
  responseText = '';
  aborted = false;
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.last = this;
  }
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  send() {}
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  respond(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    this.onload?.();
  }
}

const file = () => new File(['x'], 'a.txt', { type: 'text/plain' });

describe('useApi', () => {
  it('loads, reloads and keeps nothing when there is no path', async () => {
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ n: ++n })));
    const { result, rerender } = renderHook(({ path }: { path: string | null }) => useApi<{ n: number }>(path), { initialProps: { path: '/api/a' as string | null } });
    await waitFor(() => expect(result.current.data).toEqual({ n: 1 }));
    expect(result.current.loading).toBe(false);
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data).toEqual({ n: 2 }));
    rerender({ path: null });
    expect(result.current.data).toEqual({ n: 2 });
  });

  it('starts idle without a path', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useApi(null));
    expect(result.current.loading).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignores the failure of a request it no longer wants', async () => {
    vi.stubGlobal('fetch', vi.fn((path: string, init: RequestInit) => {
      if (path === '/api/slow') {
        return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
      }
      return Promise.resolve(jsonResponse({ ok: true }));
    }));
    const { result, rerender } = renderHook(({ path }: { path: string }) => useApi<{ ok: boolean }>(path), { initialProps: { path: '/api/slow' } });
    expect(result.current.loading).toBe(true);
    rerender({ path: '/api/fast' });
    await waitFor(() => expect(result.current.data).toEqual({ ok: true }));
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('wraps a failure that is not an Error', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject('offline')));
    const { result } = renderHook(() => useApi('/api/a'));
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.error?.message).toBe('Something went wrong');
    expect(errorMessage(new Error('Boom'))).toBe('Boom');
  });
});

describe('request', () => {
  it('reads an empty answer as null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })));
    await expect(request('/api/a')).resolves.toBeNull();
  });
});

describe('paths', () => {
  it('encodes ids and leaves out an empty query', () => {
    expect(recordApi('acme', 'deals', 'a/b')).toBe('/api/o/acme/m/deals/a%2Fb');
    expect(fileUrl('acme', 'f 1')).toBe('/api/o/acme/files/f%201');
    expect(withQuery('/api/x', '')).toBe('/api/x');
    expect(withQuery('/api/x', 'a=1')).toBe('/api/x?a=1');
  });
});

describe('uploadFile', () => {
  it('uploads without a target and reports progress only when it can be computed', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const progress = vi.fn();
    const done = uploadFile('acme', file(), null, progress);
    const xhr = FakeXhr.last!;
    expect(xhr.url).toBe('/api/o/acme/files');
    xhr.upload.onprogress?.({ lengthComputable: false, loaded: 1, total: 2 });
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 0, total: 0 });
    expect(progress).not.toHaveBeenCalled();
    xhr.respond(200, '');
    await expect(done).resolves.toBeNull();
    expect(progress).toHaveBeenCalledWith(1);
  });

  it('sends the browser to sign in on 401', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, href: 'http://localhost/o/acme', assign });
    const done = uploadFile('acme', file(), { module: 'deals', field: 'doc' });
    FakeXhr.last!.respond(401, JSON.stringify({ error: 'Sign in', login: 'https://app.dashapp.cloud/sso' }));
    await expect(done).rejects.toMatchObject({ status: 401, message: 'Sign in' });
    expect(assign).toHaveBeenCalledWith(`https://app.dashapp.cloud/sso?return=${encodeURIComponent('http://localhost/o/acme')}`);
  });

  it('does not redirect on a 401 without a sign-in link', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const plain = uploadFile('acme', file(), null);
    FakeXhr.last!.respond(401, JSON.stringify({ error: 'Sign in' }));
    await expect(plain).rejects.toMatchObject({ status: 401 });
    const garbled = uploadFile('acme', file(), null);
    FakeXhr.last!.respond(401, '<html>');
    await expect(garbled).rejects.toMatchObject({ status: 401, message: 'Request failed (401)' });
    expect(assign).not.toHaveBeenCalled();
  });

  it('says a file is too large when the proxy refuses it', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const proxy = uploadFile('acme', file(), null);
    FakeXhr.last!.respond(413, '<html>Too large</html>');
    await expect(proxy).rejects.toEqual(new ApiError(413, 'This file is too large.'));
    const server = uploadFile('acme', file(), null);
    FakeXhr.last!.respond(413, JSON.stringify({ error: 'Files are at most 10 MB.' }));
    await expect(server).rejects.toMatchObject({ status: 413, message: 'Files are at most 10 MB.' });
  });

  it('fails on a network error and when cancelled', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const offline = uploadFile('acme', file(), null);
    FakeXhr.last!.onerror?.();
    await expect(offline).rejects.toThrow('The upload failed. Check your connection and try again.');

    const controller = new AbortController();
    const cancelled = uploadFile('acme', file(), null, undefined, controller.signal);
    const xhr = FakeXhr.last!;
    controller.abort();
    expect(xhr.aborted).toBe(true);
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError', message: 'The upload was cancelled.' });
  });
});
