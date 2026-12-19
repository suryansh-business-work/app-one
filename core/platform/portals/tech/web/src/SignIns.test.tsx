import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { SignInDetail, SignInPage } from './api.ts';
import { fill, gone, options, pick, press, TECH } from './fixtures.ts';
import { SignIns } from './SignIns.tsx';

const LOG = `${TECH}/sign-ins`;
const at = '2026-12-18T10:00:00Z';
const failed = record({ email: 'ana@example.com', app: 'Web shop', method: 'location', outcome: 'failed', location: 'Pune', ip: '203.0.*.*', attemptedAt: at, exceptionStatus: 'pending', locationError: 'Outside the office' }, { id: 's1' });
const bare = record({ email: 'bo@example.com', method: 'other', outcome: 'passed', exceptionStatus: 'none' }, { id: 's2' });
const list: SignInPage = { items: [failed, bare], total: 60, page: 1, pageSize: 25, stats: { today: 9, failedToday: 2, people: 5, waiting: 1 }, keepDays: 180 };
const one: SignInDetail = { signIn: failed, ip: '203.0.113.7', latitude: 18.52, longitude: 73.85, accuracy: 40.4, others: [bare], seen: [{ id: 'l1', what: 'Looked at one sign-in', by: 'olga@acme.com', at }] };
const open = () => renderPage(<SignIns title="Sign-in log" />, options());

describe('Sign-in log', () => {
  it('lists, filters and pages', async () => {
    const api = mockApi({ [`GET ${LOG}`]: list });
    open();
    const table = await screen.findByRole('table', { name: 'Sign-ins' });
    expect(within(table).getByText('Pune · 203.0.*.*')).toBeInTheDocument();
    expect(within(table).getByText(formatDateTime(at))).toBeInTheDocument();
    expect(screen.getByText(/60 sign-ins. Each is deleted after 180 days/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Go to page 3' }));
    await waitFor(() => expect(api.to(`GET ${LOG}`).at(-1)?.query.get('page')).toBe('3'));
    await pick(document.body, 'Outcome', 'Failed');
    await pick(document.body, 'Check', 'Location');
    fill(document.body, 'From', '2026-12-01');
    fill(document.body, 'To', '2026-12-31');
    fill(document.body, 'Find', ' ana ');
    await waitFor(() => expect(Object.fromEntries(api.to(`GET ${LOG}`).at(-1)!.query)).toEqual({ q: 'ana', outcome: 'failed', method: 'location', from: '2026-12-01', to: '2026-12-31', page: '1' }));
  });

  it('says when nothing fits, and when a member may not open it', async () => {
    const api = mockApi({ [`GET ${LOG}`]: { ...list, items: [], total: 0 } });
    const { unmount } = open();
    expect(await screen.findByText(/No sign-in fits/)).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    unmount();
    api.set(`GET ${LOG}`, { status: 403, body: { error: 'Only owners and admins can do this.' } });
    open();
    expect(await screen.findByText('Only owners and admins can do this.')).toBeInTheDocument();
  });

  it('opens one with the whole address, and goes to another of the person', async () => {
    mockApi({ [`GET ${LOG}`]: list, [`GET ${LOG}/s1`]: one, [`GET ${LOG}/s2`]: { signIn: bare, ip: null, latitude: null, longitude: null, accuracy: null, others: [], seen: [] } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: /Open the sign-in of ana@example.com/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Sign-in' });
    expect(await within(drawer).findByText('203.0.113.7')).toBeInTheDocument();
    expect(within(drawer).getByText('18.52, 73.85 (within 40 m)')).toBeInTheDocument();
    expect(within(drawer).getByText('Looked at one sign-in')).toBeInTheDocument();
    expect(within(drawer).getByText('Waiting')).toBeInTheDocument();
    await press(drawer, 'Open the sign-in of —');
    expect(await within(drawer).findByText('No other sign-in is kept.')).toBeInTheDocument();
    expect(within(drawer).getByText('Nobody looked yet.')).toBeInTheDocument();
    await press(drawer, 'Close');
    await gone();
  });

  it('gives a point without how far off it may be, and shows who looked', async () => {
    mockApi({ [`GET ${LOG}`]: list, [`GET ${LOG}/s1`]: { ...one, accuracy: null }, [`GET ${LOG}/seen`]: { items: one.seen } });
    open();
    await press(document.body, 'Who looked');
    const looks = await screen.findByRole('dialog', { name: 'Who looked at the sign-in log' });
    expect(await within(looks).findByText(`${formatDateTime(at)} · olga@acme.com`)).toBeInTheDocument();
    await press(looks, 'Close');
    await gone();
    await userEvent.click(await screen.findByRole('button', { name: /Open the sign-in of ana@example.com/ }));
    expect(await screen.findByText('18.52, 73.85')).toBeInTheDocument();
  });
});
