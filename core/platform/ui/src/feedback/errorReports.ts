/**
 * Errors of the portal's own pages, told to the portal's own server (`PortalApp errorsTo`): a page that crashed, an error
 * nobody caught. Off until an address is set. Each different error goes once, a page sends a few at most, and nothing
 * personal leaves the browser: no typed values, emails, long numbers, ids or queries of addresses.
 */
import { useEffect } from 'react';
import { orgApi } from '../api.ts';

/** Errors one open page sends at most. */
const MOST = 10;
/** Not errors of a page: a request the page itself gave up, a browser's note about layout, a script of an extension. */
const NOISE = /^AbortError: |ResizeObserver loop|^Error: Script error\.?$/;

let target: string | null = null;
let sent = new Set<string>();

/** Text without emails, queries of addresses and long numbers. */
export function withoutPeople(text: string): string {
  return text
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s)]*/g, '$1')
    .replace(/[^\s@<>"'(]+@[^\s@<>"')]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\d{6,}/g, '#');
}

/** The page's address without what it is about: `/o/acme/runs/66f1` is `/o/:org/runs/:id`. */
export const pagePattern = (path: string): string =>
  path.replace(/^\/o\/[^/]+/, '/o/:org').replace(/\/[^/]*\d[^/]*/g, '/:id');

/** Tells the portal's server about an error, when it wants to know and has not heard of this one. */
export function reportError(error: unknown, component = ''): void {
  const org = /^\/o\/([^/]+)/.exec(window.location.pathname)?.[1];
  // Anything can be thrown: an error of another window, a word, nothing at all.
  const { name = 'Error', message: said = String(error), stack = '' } = (error ?? {}) as Partial<Error>;
  const message = withoutPeople(String(said));
  const line = `${name}: ${message}`;
  if (!target || !org || sent.size >= MOST || sent.has(line) || NOISE.test(line)) return;
  sent.add(line);
  const report = {
    name, message: message.slice(0, 1000), stack: withoutPeople(stack).slice(0, 8000), component: component.slice(0, 200),
    page: pagePattern(window.location.pathname),
  };
  // An error about an error would only hide the first one.
  void fetch(`${orgApi(org)}/${target}`, {
    method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-portal-request': '1' }, body: JSON.stringify({ errors: [report] }),
  }).catch(() => undefined);
}

/** The component that failed, from React's component stack ("\n    at RunTrend (…)\n    at div"). */
export const failedComponent = (stack: string | null | undefined): string => /at (\w+)/.exec(stack ?? '')?.[1] ?? '';

/** Sends what nobody caught, and what `PanelBoundary` caught, to `path` of the open organization while the app is open. */
export function useErrorReports(path: string | undefined): void {
  useEffect(() => {
    if (!path) return undefined;
    target = path;
    sent = new Set();
    const onError = (event: ErrorEvent) => reportError(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => reportError(event.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      target = null;
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [path]);
}
