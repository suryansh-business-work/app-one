import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelBoundary } from '../layout/SideDrawer.tsx';
import { failedComponent, pagePattern, reportError, useErrorReports, withoutPeople } from './errorReports.ts';

const App = ({ to, crash }: Readonly<{ to?: string; crash?: boolean }>) => {
  useErrorReports(to);
  return <PanelBoundary>{crash ? <Broken /> : 'Fine'}</PanelBoundary>;
};
function Broken(): never {
  throw new TypeError('x is undefined for asha@acme.com');
}
const server = vi.fn((_path: string, _init: RequestInit) => Promise.resolve(new Response(null, { status: 202 })));
type Sent = Record<'name' | 'message' | 'stack' | 'component' | 'page', string>;
const told = () => server.mock.calls.map(([path, init]) => ({ path, ...(JSON.parse(String(init.body)) as { errors: [Sent] }).errors[0] }));
const rejected = (reason: unknown) => window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));

beforeEach(() => {
  server.mockClear();
  vi.stubGlobal('fetch', server);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.history.pushState({}, '', '/o/acme/runs/66f1?q=asha');
});
afterEach(() => window.history.pushState({}, '', '/'));

describe('error reports', () => {
  it('stay off without an address', () => {
    render(<App crash />);
    reportError(new Error('Lost'));
    expect(server).not.toHaveBeenCalled();
  });

  it('tell the server of a crashed panel, once and without personal values', () => {
    const view = render(<App to="own-errors" />);
    view.rerender(<App to="own-errors" crash />);
    const [first, ...more] = told();
    expect(first).toMatchObject({ path: '/api/o/acme/own-errors', name: 'TypeError', message: 'x is undefined for [email]', component: 'Broken', page: '/o/:org/runs/:id' });
    expect(more).toEqual([]);
    expect(server.mock.calls[0]![1]).toMatchObject({ method: 'POST', keepalive: true, headers: { 'x-portal-request': '1' } });
    expect(JSON.stringify(told())).not.toMatch(/asha@|q=asha/);
  });

  it('tell it of what nobody caught, ten at most, until the app is closed', async () => {
    const view = render(<App to="own-errors" />);
    server.mockImplementationOnce(() => Promise.reject(new Error('Offline')));
    window.dispatchEvent(new ErrorEvent('error', { error: new RangeError('Too long'), message: 'Too long' }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'No error object' }));
    rejected('Just words');
    rejected(undefined);
    rejected(new DOMException('The user left', 'AbortError'));
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }));
    await Promise.resolve();
    expect(told().map((e) => `${e.name}: ${e.message}`)).toEqual(['RangeError: Too long', 'Error: No error object', 'Error: Just words', 'Error: undefined']);
    for (const word of 'abcdefghijkl') reportError(new Error(word));
    expect(server).toHaveBeenCalledTimes(10);
    view.unmount();
    reportError(new Error('After'));
    expect(server).toHaveBeenCalledTimes(10);
  });

  it('wait until an organization is open', () => {
    window.history.pushState({}, '', '/');
    render(<App to="own-errors" />);
    reportError(new Error('Early'));
    expect(server).not.toHaveBeenCalled();
  });

  it('send an error without a stack too', () => {
    render(<App to="own-errors" />);
    reportError(Object.assign(new Error('Bare'), { stack: undefined }));
    expect(told()[0]).toMatchObject({ message: 'Bare', stack: '', component: '' });
  });

  it('clean texts and addresses', () => {
    expect(withoutPeople('GET https://a.co/x?email=a@b.co#1 of asha@acme.com, order 123456789, row 12')).toBe('GET https://a.co/x of [email], order #, row 12');
    expect(pagePattern('/o/acme/leads/66f1/edit')).toBe('/o/:org/leads/:id/edit');
    expect(failedComponent('\n    at RunTrend (x.js:1)\n    at div')).toBe('RunTrend');
    expect(failedComponent(null)).toBe('');
  });
});
