import { mockApi, renderPage, sampleSessionValue, sessionAs } from '@dashapp/platform-ui/testing';
import { useTheme } from '@mui/material/styles';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accentFor, accentVariables, COLOR_THEMES, CrmTheme, DEFAULT_THEME, hasSubpath, OWNS_SUBPATHS, PageNotFound, pickColorTheme, ProfilePage,
  readColorTheme, saveColorTheme, THEME_BOARD, THEME_KEY, useColorTheme, withCrmShell,
} from './CrmShell.tsx';

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function Primary() {
  return <output data-testid="primary">{useTheme().palette.primary.main}</output>;
}

function Picked() {
  return <output data-testid="picked">{useColorTheme()}</output>;
}

const root = () => document.documentElement.style;

beforeEach(() => {
  window.localStorage.clear();
  mockApi({ 'GET /api/orgs/acme/crm/calls/active': { call: null } });
});

afterEach(() => {
  for (const k of ['--dash-accent', '--dash-accent-text', '--dash-accent-soft', '--dash-on-accent']) root().removeProperty(k);
});

describe('colour theme storage', () => {
  it('reads a known theme, falls back for unknown or blocked storage, and saves or clears the choice', () => {
    expect(readColorTheme()).toBe(DEFAULT_THEME);
    window.localStorage.setItem(THEME_KEY, 'teal');
    expect(readColorTheme()).toBe('teal');
    // The name an earlier release kept.
    window.localStorage.setItem(THEME_KEY, 'duncitRed');
    expect(readColorTheme()).toBe('red');
    window.localStorage.setItem(THEME_KEY, 'nope');
    expect(readColorTheme()).toBe(DEFAULT_THEME);

    saveColorTheme('berry');
    expect(window.localStorage.getItem(THEME_KEY)).toBe('berry');
    saveColorTheme(DEFAULT_THEME);
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull();

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(readColorTheme()).toBe(DEFAULT_THEME);
    expect(() => saveColorTheme('teal')).not.toThrow();
  });

  it('answers the accent of a theme per mode, and none for DashApp or an unknown theme', () => {
    expect(accentFor('indigo', 'light')).toBe('#3140c4');
    expect(accentFor('indigo', 'dark')).toBe('#5c68d6');
    expect(accentFor('dashapp', 'light')).toBeNull();
    expect(accentFor('missing', 'dark')).toBeNull();
    expect(accentVariables('#102030', 'light')['--dash-accent-soft']).toBe('rgb(16 32 48 / 0.08)');
    expect(accentVariables('#102030', 'dark')).toEqual({
      '--dash-accent': '#102030', '--dash-accent-text': '#102030', '--dash-accent-soft': 'rgb(16 32 48 / 0.14)', '--dash-on-accent': '#ffffff',
    });
    expect(COLOR_THEMES).toHaveLength(10);
  });

  it('follows a choice made in another tab and ignores other storage keys', () => {
    renderPage(<Picked />);
    expect(screen.getByTestId('picked')).toHaveTextContent('dashapp');
    window.localStorage.setItem(THEME_KEY, 'ocean');
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'other' })); });
    expect(screen.getByTestId('picked')).toHaveTextContent('dashapp');
    window.localStorage.setItem(THEME_KEY, 'coral');
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY })); });
    expect(screen.getByTestId('picked')).toHaveTextContent('coral');
  });

  it('uses the DashApp theme when rendered on a server', () => {
    window.localStorage.setItem(THEME_KEY, 'teal');
    expect(renderToString(<Picked />)).toContain('dashapp');
  });
});

describe('CrmTheme', () => {
  it('puts the picked accent on the page and MUI primary, and clears it for DashApp', () => {
    window.localStorage.setItem(THEME_KEY, 'violet');
    renderPage(<CrmTheme><Primary /></CrmTheme>);
    expect(screen.getByTestId('primary')).toHaveTextContent('#693bba');
    expect(root().getPropertyValue('--dash-accent')).toBe('#693bba');
    act(() => saveColorTheme(DEFAULT_THEME));
    expect(root().getPropertyValue('--dash-accent')).toBe('');
    expect(screen.getByTestId('primary')).not.toHaveTextContent('#693bba');
  });

  it('uses the dark accent in dark mode', () => {
    window.localStorage.setItem(THEME_KEY, 'violet');
    renderPage(<CrmTheme><Primary /></CrmTheme>, { mode: 'dark' });
    expect(screen.getByTestId('primary')).toHaveTextContent('#8860cd');
    expect(root().getPropertyValue('--dash-accent-soft')).toBe('rgb(136 96 205 / 0.14)');
  });
});

describe('the theme on the account', () => {
  const BOARD = `/api/o/acme/layouts/${THEME_BOARD}`;
  const kept = (theme: string | null) => ({ board: THEME_BOARD, layout: theme && { theme }, updatedAt: null });
  const Page = withCrmShell('home', () => <Picked />);
  const show = (email: string) => renderPage(<Page title="Home" />, { session: sessionAs('crm', 'member', email) });

  it('takes the theme the person kept, once per page load', async () => {
    const api = mockApi({ [`GET ${BOARD}`]: kept('teal') });
    const first = show('one@acme.com');
    await waitFor(() => expect(screen.getByTestId('picked')).toHaveTextContent('teal'));
    first.unmount();
    show('one@acme.com');
    expect(api.to(`GET ${BOARD}`)).toHaveLength(1);
  });

  it('keeps the browser theme when the account has none, or an unknown one', async () => {
    window.localStorage.setItem(THEME_KEY, 'coral');
    const api = mockApi({ [`GET ${BOARD}`]: kept(null) });
    show('two@acme.com').unmount();
    await waitFor(() => expect(api.to(`GET ${BOARD}`)).toHaveLength(1));
    api.set(`GET ${BOARD}`, kept('nope'));
    show('three@acme.com');
    await waitFor(() => expect(api.to(`GET ${BOARD}`)).toHaveLength(2));
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    expect(screen.getByTestId('picked')).toHaveTextContent('coral');
  });

  it('asks again on the next page after a failed read', async () => {
    const api = mockApi({ [`GET ${BOARD}`]: { status: 500, body: { error: 'Down' } } });
    const first = show('four@acme.com');
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    first.unmount();
    api.set(`GET ${BOARD}`, kept('berry'));
    show('four@acme.com');
    await waitFor(() => expect(screen.getByTestId('picked')).toHaveTextContent('berry'));
  });

  it('does not let a late answer undo a pick, and says when a pick could not be saved', async () => {
    const api = mockApi({ [`GET ${BOARD}`]: kept('teal'), [`PUT ${BOARD}`]: kept('ocean') });
    show('five@acme.com');
    await act(async () => { await pickColorTheme('acme', 'ocean'); });
    expect(api.to(`PUT ${BOARD}`)[0]!.body).toEqual({ layout: { theme: 'ocean' } });
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    expect(screen.getByTestId('picked')).toHaveTextContent('ocean');
    api.set(`PUT ${BOARD}`, { status: 500, body: { error: 'Down' } });
    await act(async () => { await pickColorTheme('acme', 'indigo'); });
    expect(await screen.findByText(/could not be saved to your account/)).toBeInTheDocument();
    expect(screen.getByTestId('picked')).toHaveTextContent('indigo');
  });
});

describe('page frame', () => {
  it('knows when an address goes past its section', () => {
    expect(hasSubpath('/o/acme/reminders/x', '/o/acme/reminders')).toBe(true);
    expect(hasSubpath('/o/acme/reminders/', '/o/acme/reminders')).toBe(false);
    expect(hasSubpath('/o/acme/reminders', '/o/acme/reminders')).toBe(false);
    expect(OWNS_SUBPATHS.has('leads')).toBe(true);
  });

  it('shows the page, or "Page not found" with a way back for an unknown address', () => {
    const Page = withCrmShell('reminders', ({ title }) => <h1>{title} page</h1>);
    expect(Page.displayName).toBe('CrmPage(reminders)');
    renderPage(<><Page title="Reminders" /><Where /></>, { path: '/o/acme/reminders/nothing' });
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Reminders' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/o/acme/reminders');
    expect(screen.getByRole('heading', { name: 'Reminders page' })).toBeInTheDocument();
  });

  it('lets sections that own their sub-addresses show the page', () => {
    const Page = withCrmShell('leads', ({ title }) => <h1>{title} page</h1>);
    renderPage(<Page title="Leads" />, { path: '/o/acme/leads/l1' });
    expect(screen.getByRole('heading', { name: 'Leads page' })).toBeInTheDocument();
  });

  it('PageNotFound goes back where it is told', () => {
    renderPage(<><PageNotFound backTo="/o/acme" backLabel="Home" /><Where /></>, { path: '/o/acme/x' });
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/o\/acme$/);
  });
});

describe('ProfilePage', () => {
  it('shows who you are, picks a colour theme and signs out', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    window.sessionStorage.setItem('crm.callTarget', '{}');
    renderPage(<ProfilePage title="My profile" />);
    expect(screen.getByRole('heading', { name: 'Asha Rao' })).toBeInTheDocument();
    expect(screen.getByText('asha@acme.com')).toBeInTheDocument();
    expect(screen.getByText('Admin of Acme Corp')).toBeInTheDocument();
    expect(screen.queryByText('DashApp team')).not.toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Colour theme' });
    expect(within(group).getByRole('button', { name: 'DashApp' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(group).getByRole('button', { name: 'Emerald' }));
    expect(within(group).getByRole('button', { name: 'Emerald' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: 'DashApp' })).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem(THEME_KEY)).toBe('emerald');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(window.sessionStorage.getItem('crm.callTarget')).toBeNull();
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull();
    expect(assign).toHaveBeenCalledWith(sampleSessionValue.logout);
  });

  it('falls back to the email and raw role, marks the DashApp team, and signs out when storage is blocked', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const base = sessionAs('crm', 'admin', 'ravi@acme.com', true);
    const session = { ...base, user: { ...base.user, name: '' }, orgs: [{ ...base.orgs[0]!, role: 'guest' as never }] };
    renderPage(<ProfilePage title="My profile" />, { session, mode: 'dark' });
    expect(screen.getByRole('heading', { name: 'ravi@acme.com' })).toBeInTheDocument();
    expect(screen.getByText(/^guest of /)).toBeInTheDocument();
    expect(screen.getByText('DashApp team')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Violet' })).toBeInTheDocument();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(assign).toHaveBeenCalledWith(session.logout);
  });
});
