import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import TablePagination from '@mui/material/TablePagination';
import TextField from '@mui/material/TextField';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
// @ts-expect-error Node's own types are not installed: only this test runs a script.
import { execFileSync } from 'node:child_process';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalApp } from '../PortalApp.tsx';
import { UserMenu } from '../shell/UserMenu.tsx';
import { definition, session as sample } from '../test/fixtures.ts';
import { mockApi, renderPage } from '../testing.tsx';
import type { Session, SessionLanguages } from '../types.ts';

const english = { code: 'en', name: 'English', nativeName: 'English', rtl: false };
const hindi = { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', rtl: false };
const arabic = { code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true };
const i18n = (more: Partial<SessionLanguages> = {}): SessionLanguages => ({
  default: 'en', languages: [english, hindi, arabic], locale: 'hi', chosen: 'hi', version: '3.1', dateFormat: null, timeFormat: null, ...more,
});
const sessionWith = (languages: SessionLanguages | null): Session => ({ ...sample, orgs: [{ ...sample.orgs[0]!, i18n: languages }, sample.orgs[1]!] });
const summary = { kpis: [], charts: [] };
const texts = { locale: 'hi', texts: { Deals: 'सौदे', 'Sign out': 'साइन आउट' }, places: {} };

function open(languages: SessionLanguages | null, more: Record<string, unknown> = {}, path = '/o/acme') {
  window.history.replaceState(null, '', path);
  const api = mockApi({ 'GET /api/session': sessionWith(languages), 'GET /api/o/acme/summary': summary, 'GET /api/o/acme/i18n/hi': texts, ...more });
  return { api, ...render(<PortalApp definition={definition} />) };
}

beforeEach(() => window.localStorage.clear());

describe('opening an organization in the language of the person', () => {
  it('loads the texts first, marks the page, and keeps them in the browser', async () => {
    const { api, unmount } = open(i18n());
    expect(await screen.findByRole('link', { name: 'सौदे' })).toBeInTheDocument();
    expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['hi', 'ltr']);
    unmount();
    expect(document.documentElement.lang).toBe('en');

    render(<PortalApp definition={definition} />);
    expect(await screen.findByRole('link', { name: 'सौदे' })).toBeInTheDocument();
    expect(api.to('GET /api/o/acme/i18n/hi')).toHaveLength(1);
  });

  it('loads them again when Localization published new ones', async () => {
    window.localStorage.setItem('dashapp.texts.acme.crm', JSON.stringify({ key: 'hi@2.1', texts: { Deals: 'पुराने' }, places: {} }));
    open(i18n());
    expect(await screen.findByRole('link', { name: 'सौदे' })).toBeInTheDocument();
  });

  it('opens in English when they cannot load, and when the browser keeps nothing', async () => {
    window.localStorage.setItem('dashapp.texts.acme.crm', 'not json');
    open(i18n(), { 'GET /api/o/acme/i18n/hi': { status: 500, body: { error: 'x' } } });
    expect(await screen.findByRole('link', { name: 'Deals' })).toBeInTheDocument();
  });

  it('works while the storage is full', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    open(i18n());
    expect(await screen.findByRole('link', { name: 'सौदे' })).toBeInTheDocument();
  });

  it('forgets a load that nobody waits for', async () => {
    let answer = (_: Response) => {};
    const { unmount } = open(i18n(), {});
    unmount();
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (!url.includes('/i18n/')) return Promise.resolve(new Response(JSON.stringify(url === '/api/session' ? sessionWith(i18n()) : summary)));
      return new Promise<Response>((resolve, reject) => { answer = resolve; init.signal!.addEventListener('abort', () => reject(new DOMException('gone', 'AbortError'))); });
    }));
    const again = render(<PortalApp definition={definition} />);
    expect(await screen.findByLabelText('Loading your language')).toBeInTheDocument();
    again.unmount();
    await act(async () => answer(new Response('{}')));
    expect(window.localStorage.getItem('dashapp.texts.acme.crm')).toBeNull();
  });

  it('asks for nothing where no text is published, but uses the formats', async () => {
    const { api } = open(i18n({ locale: 'en', chosen: null, version: '', languages: [english], dateFormat: 'yyyy-MM-dd' }));
    expect(await screen.findByRole('link', { name: 'Deals' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.includes('/i18n/'))).toBe(false);
  });

  it('writes from right to left for a language that does', async () => {
    open(i18n({ locale: 'ar', version: '' }));
    await screen.findByRole('link', { name: 'Deals' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.querySelector('[class*="rtl-"]')).not.toBeNull();
  });
});

describe('the words MUI brings', () => {
  const ui = (
    <>
      <TablePagination component="div" count={30} page={1} rowsPerPage={10} onPageChange={() => {}} showFirstButton showLastButton />
      <Autocomplete options={['a']} defaultValue="a" renderInput={(p) => <TextField {...p} label="Pick" />} />
      <Alert onClose={() => {}}>Hello</Alert>
      <Box sx={{ ml: 2 }}>Box</Box>
    </>
  );

  it('are translated', () => {
    renderPage(ui, { language: { code: 'hi', texts: { 'Rows per page:': 'प्रति पृष्ठ', '{{from}}–{{to}} of {{count}}': '{{count}} में से {{from}}–{{to}}', 'Go to next page': 'आगे', Open: 'खोलें', Close: 'बंद करें' } } });
    expect(screen.getByText('प्रति पृष्ठ')).toBeInTheDocument();
    expect(screen.getByText('30 में से 11–20')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'आगे' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to first page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'खोलें' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'बंद करें' })).toBeInTheDocument();
  });

  it('stay MUI\'s own without a language', () => {
    renderPage(ui);
    expect(screen.getByText('11–20 of 30')).toBeInTheDocument();
  });
});

describe('the language of the person', () => {
  const openMenu = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'AR, Account: Asha Rao' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Language: / }));
    return within(await screen.findByRole('menu', { name: 'Language' }));
  };
  const show = (languages: SessionLanguages, reload?: () => void) => {
    const session = sessionWith(languages);
    renderPage(<UserMenu session={session} org={session.orgs[0]} />, { session, reload });
  };

  it('is chosen in the account menu, for every portal', async () => {
    const api = mockApi({ 'PUT /api/o/acme/language': { locale: 'hi', chosen: 'hi' } });
    const reload = vi.fn();
    show(i18n({ locale: 'en', chosen: null }), reload);
    const menu = await openMenu();
    expect(menu.getByRole('menuitemradio', { name: /As the organization\s*English/ })).toBeChecked();
    await userEvent.click(menu.getByRole('menuitemradio', { name: /हिन्दी/ }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(api.calls[0]).toMatchObject({ method: 'PUT', body: { language: 'hi' } });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('goes back to the one of the organization', async () => {
    const api = mockApi({ 'PUT /api/o/acme/language': { locale: 'en', chosen: null } });
    show(i18n({ locale: 'fr', default: 'fr' }));
    const menu = await openMenu();
    await userEvent.click(menu.getByRole('menuitemradio', { name: /As the organization/ }));
    await waitFor(() => expect(api.calls[0]).toMatchObject({ body: { language: null } }));
  });

  it('says why it could not be changed', async () => {
    mockApi({ 'PUT /api/o/acme/language': { status: 400, body: { error: 'Choose one of the organization\'s languages.' } } });
    show(i18n());
    const menu = await openMenu();
    await userEvent.click(menu.getByRole('menuitemradio', { name: /العربية/ }));
    expect(await screen.findByText('Could not change the language: Choose one of the organization\'s languages.')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('is not offered where there is one language', async () => {
    show(i18n({ languages: [english] }));
    await userEvent.click(screen.getByRole('button', { name: 'AR, Account: Asha Rao' }));
    expect(screen.queryByRole('menuitem', { name: /Language/ })).not.toBeInTheDocument();
  });
});

it('the translators have every shared text (else run: node ui/scripts/texts.mjs)', () => {
  const said = execFileSync('node', ['scripts/texts.mjs', '--check'], { encoding: 'utf8' });
  expect(said).toContain('up to date');
}, 60_000);
