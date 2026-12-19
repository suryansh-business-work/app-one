/** What the tests of the renderer share: a fake API by route, and a screen shown as a portal shows it. */
import { ColorModeProvider } from '@dashapp/platform-ui';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { SduiScreen, type Fetcher, type SduiScreenProps } from '../render.tsx';
import type { Json } from '../schema.ts';

export type Answer = { ok?: boolean; status?: number; data: unknown };
export type Routes = Record<string, unknown>;

export const SCREENS = '/api/o/acme/client/screens';

/** Answers `METHOD /path` or `/path` (any query): a body, or a function of the method, the body and the whole URL. */
export function fetcherOf(routes: Routes) {
  return vi.fn<Fetcher>(async (method, url, body) => {
    const path = url.split('?')[0]!;
    const r = routes[`${method} ${path}`] ?? routes[path];
    if (r === undefined) return { ok: false, status: 404, data: { error: `No ${method} ${url}` } };
    if (typeof r === 'function') {
      const a = await (r as (m: string, b: Json | undefined, url: string) => Answer | Promise<Answer>)(method, body, url);
      return { ok: a.ok ?? true, status: a.status ?? 200, data: a.data as Json };
    }
    return { ok: true, status: 200, data: r as Json };
  });
}

export const screenOf = (root: unknown, state: Record<string, unknown> = {}, on: Record<string, unknown> = {}, title = 'S'): Json =>
  ({ schema: 1, id: 's', title, state, root, on }) as unknown as Json;

type Props = Partial<SduiScreenProps>;

/** Shows the screen at `route`; `open` goes to another one, as the address of the browser does. */
export function show(route: string, routes: Routes, props: Props = {}, mode: 'light' | 'dark' = 'dark') {
  const fetcher = fetcherOf(routes);
  const navigate = vi.fn<(route: string) => void>();
  const at = (to: string) => (
    <ColorModeProvider initial={mode}>
      <SduiScreen screensUrl={SCREENS} route={to} fetcher={fetcher} navigate={navigate} {...props} />
    </ColorModeProvider>
  );
  const view = render(at(route));
  return { fetcher, navigate, view, open: (to: string) => view.rerender(at(to)) };
}

/** Shows one node (or several) as the only screen, with `state` and more `routes`. */
export function showNode(root: unknown, state: Record<string, unknown> = {}, routes: Routes = {}, props: Props = {}) {
  return show('s', { [`${SCREENS}/s`]: screenOf(root, state), ...routes }, props);
}
