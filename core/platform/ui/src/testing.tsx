/**
 * Test helpers for portal pages (`@dashapp/platform-ui/testing`): sample sessions and records, a fake API and a
 * renderer that puts a page inside an open organization, as `PortalApp` does. Used by this package's tests and by
 * every portal's `web/` tests (their vitest setup imports `@dashapp/platform-ui/test/setup`).
 */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { ValidationError, type AnySchema, type InferType } from 'yup';
import { PortalContext } from './context.ts';
import { ColorModeProvider, type ColorChoice } from './colorMode.tsx';
import { ConfirmProvider } from './feedback/confirm.tsx';
import { ToastHost } from './feedback/notify.tsx';
import type { FormErrors } from './forms/useSchemaForm.ts';
import { definition as sampleDefinition, jsonResponse, record, session as sampleSession } from './test/fixtures.ts';
import { translateDefinition } from './i18n/definition.ts';
import { LanguageTheme } from './i18n/LanguageTheme.tsx';
import { NO_TEXTS, setUiLanguage, t, type UiLanguage } from './i18n/texts.ts';
import { applySetup, withSetup } from './setup.ts';
import type { OrgRole, PortalDefinition, Session } from './types.ts';

export { jsonResponse, record };

/** What a form's schema makes of the values its inputs hold: `value`, or the first message of every wrong field by its path. */
export function checkForm<S extends AnySchema>(schema: S, values: unknown): { value?: InferType<S>; errors: FormErrors } {
  try {
    return { value: schema.validateSync(values, { abortEarly: false, stripUnknown: true }), errors: {} };
  } catch (failed) {
    const errors: FormErrors = {};
    for (const { path, message } of (failed as ValidationError).inner) errors[path!.replace(/\[(\d+)\]/g, '.$1')] ??= t(message);
    return { errors };
  }
}
export const sampleSessionValue = sampleSession;

/** The sample session, signed in as `email` with `role` in the organization "acme" (which opens `portal`). */
export function sessionAs(portal: string, role: OrgRole = 'admin', email = 'asha@acme.com', admin = false): Session {
  return {
    ...sampleSession,
    user: { email, name: 'Asha Rao', admin },
    portal: { id: portal, name: portal.toUpperCase() },
    orgs: [{ slug: 'acme', name: 'Acme Corp', logo: null, role, portals: [portal] }],
  };
}

type Options = { definition?: PortalDefinition; session?: Session; path?: string; mode?: ColorChoice; reload?: () => void; language?: Partial<UiLanguage> | null };

/**
 * Renders `ui` inside the theme, a router and the organization "acme" of `session`. `language` shows it as someone
 * who reads another language (`{ code: 'hi', texts: { Save: 'सहेजें' } }`).
 */
export function renderPage(ui: ReactElement, { definition = sampleDefinition, session = sampleSession, path = '/o/acme', mode = 'light', reload, language = null }: Options = {}) {
  const org = session.orgs[0]!;
  applySetup(org.setup);
  setUiLanguage(language && { code: 'en', rtl: false, dateFormat: null, timeFormat: null, ...NO_TEXTS, ...language });
  return render(
    <ColorModeProvider initial={mode}>
      <LanguageTheme>
        <ConfirmProvider>
          <MemoryRouter initialEntries={[path]}>
            <PortalContext.Provider value={{ definition: translateDefinition(withSetup(definition, org.setup)), session, org, reload }}>{ui}</PortalContext.Provider>
          </MemoryRouter>
          <ToastHost />
        </ConfirmProvider>
      </LanguageTheme>
    </ColorModeProvider>,
  );
}

export type ApiCall = { method: string; path: string; query: URLSearchParams; body: unknown };
/** An answer: a body (status 200), or `{ status, body }`, or a function of the call (which may take its time). */
export type ApiAnswer = unknown | { status: number; body?: unknown } | ((call: ApiCall) => unknown);
type Routes = Record<string, ApiAnswer>;

const isStatus = (v: unknown): v is { status: number; body?: unknown } =>
  typeof v === 'object' && v !== null && 'status' in v && typeof (v as { status: unknown }).status === 'number' && Object.keys(v).every((k) => k === 'status' || k === 'body');

/**
 * Replaces `fetch` with a fake API. `routes` keys are "METHOD /path" (no query string); a missing route answers 404.
 * Returns the calls made, in order. `set` changes an answer later (after a save, the list shows the new record).
 */
export function mockApi(routes: Routes) {
  const table: Routes = { ...routes };
  const calls: ApiCall[] = [];
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? JSON.parse(init.body) as unknown : init.body ?? null;
    const call: ApiCall = { method, path: url.pathname, query: url.searchParams, body };
    calls.push(call);
    const key = `${method} ${url.pathname}`;
    if (!(key in table)) return jsonResponse({ error: `No mock for ${key}` }, 404);
    let answer = table[key];
    if (typeof answer === 'function') answer = await (answer as (c: ApiCall) => unknown)(call);
    if (answer instanceof Response) return answer;
    if (isStatus(answer)) return jsonResponse(answer.body ?? null, answer.status);
    return jsonResponse(answer);
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    calls,
    set: (key: string, answer: ApiAnswer) => { table[key] = answer; },
    /** The calls to "METHOD /path". */
    to: (key: string) => calls.filter((c) => `${c.method} ${c.path}` === key),
  };
}
