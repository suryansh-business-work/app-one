/** Sharing a team by link: making, copying and revoking links, and the page a link opens. */
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HR, admin } from '../fixtures.ts';
import { dialog, digits, pick, press, routes, team } from './fixtures.ts';
import { OrgChart } from './OrgChart.tsx';
import { PublicChart, sharedToken } from './PublicChart.tsx';
import type { Share } from './ShareDialog.tsx';

const SHARES = `${HR}/org/teams/t1/shares`;
const URL = 'https://hr.example.com/s/abc';
const share = (more: Partial<Share> = {}): Share => ({
  id: 'l1', label: 'Board', pay: false, scorecard: true, status: 'active', url: null, createdBy: 'asha@acme.com', createdAt: '2026-12-01T09:00:00Z', expiresAt: null, ...more,
});
const writeText = vi.fn();
afterEach(() => { writeText.mockReset(); });

const openDialog = async () => {
  renderPage(<OrgChart title="Org chart" />, admin);
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);
  await user.click(await screen.findByRole('button', { name: 'Share' }));
  return user;
};

describe('Share a team', () => {
  it('makes a link with what it shows, and copies it while it is there', async () => {
    const api = mockApi({ ...routes(), [`GET ${SHARES}`]: { shares: [] }, [`POST ${SHARES}`]: share({ url: URL, pay: true }) });
    const user = await openDialog();
    expect(await screen.findByText('No links yet.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Who it is for'), 'Board');
    expect(screen.queryByText(/can read what each seat pays/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Show pay' }));
    expect(screen.getByText(/can read what each seat pays/)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Show scorecards/ }));
    await pick(screen.getByLabelText('Works for'), 'Until it is revoked');
    api.set(`GET ${SHARES}`, { shares: [share()] });
    await press(dialog(), 'Make a link');
    const link = await screen.findByLabelText('The link');
    expect(link).toHaveValue(URL);
    expect(api.to(`POST ${SHARES}`)[0]!.body).toEqual({ label: 'Board', pay: true, scorecard: true, expiresInDays: null });
    expect(await screen.findByText('Board')).toBeInTheDocument();
    await user.click(link);
    await press(dialog(), 'Copy');
    expect(await screen.findByText('Link copied.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(URL);
    writeText.mockRejectedValue(new Error('no'));
    await press(dialog(), 'Copy');
    expect(await screen.findByText('Could not copy it. Select the link and copy it.')).toBeInTheDocument();
  }, 30_000);

  it('does not make a link with a name that is too long', async () => {
    const api = mockApi({ ...routes(), [`GET ${SHARES}`]: { shares: [] } });
    await openDialog();
    fireEvent.change(screen.getByLabelText('Who it is for'), { target: { value: 'x'.repeat(81) } });
    await press(dialog(), 'Make a link');
    expect(await screen.findByText('Use at most 80 characters')).toBeInTheDocument();
    expect(api.to(`POST ${SHARES}`)).toHaveLength(0);
  });

  it('lists the links and revokes one', async () => {
    const api = mockApi({
      ...routes(), [`GET ${SHARES}`]: { shares: [share({ expiresAt: '2027-01-01T09:00:00Z', pay: true }), share({ id: 'l2', label: '', scorecard: false, status: 'expired' }), share({ id: 'l3', label: '' }), share({ id: 'l4', label: 'Odd', status: 'used' })] },
      [`DELETE ${HR}/org/shares/l1`]: { status: 500, body: { error: 'Try again' } }, [`DELETE ${HR}/org/shares/l3`]: { id: 'l3', status: 'revoked' },
    });
    const user = await openDialog();
    const rows = within(await screen.findByRole('list', { name: 'Links' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/Seats and names, pay, scorecards · made .* by asha@acme.com · until /);
    expect(rows[1]).toHaveTextContent(/Link without a name.*no end date.*Expired/);
    expect(rows[3]).toHaveTextContent('used');
    await user.click(screen.getByRole('button', { name: 'Revoke Board' }));
    expect(await screen.findByText('Try again')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Revoke the link without a name' }));
    expect(await screen.findByText('The link no longer works.')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${SHARES}`)).toHaveLength(2));
    await press(dialog(), 'Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps a label short', async () => {
    const api = mockApi({ ...routes([], [record({ name: 'Sales team' }, { id: team.id })]), [`GET ${SHARES}`]: { shares: [] }, [`POST ${SHARES}`]: { status: 422, body: { error: 'Some values are not valid', fields: { label: 'At most 80 characters' } } } });
    await openDialog();
    await press(dialog(), 'Make a link');
    expect(await screen.findByText('At most 80 characters')).toBeInTheDocument();
    expect(api.to(`POST ${SHARES}`)[0]!.body).toEqual({ label: '', pay: false, scorecard: false, expiresInDays: 30 });
  });
});

const seat = (id: string, more: Record<string, unknown> = {}) => ({
  id, parent: null, title: `Seat ${id}`, kind: 'role', status: 'vacant', person: null, incomingName: null, department: null, employment: null, responsibilities: null, sortOrder: null, ...more,
});
const PAGE = '/api/t/abc';

describe('The shared page', () => {
  it('opens only a share address', () => {
    expect(sharedToken('/s/abc-1_2')).toBe('abc-1_2');
    expect(sharedToken('/o/acme/org-chart')).toBeNull();
  });

  it('shows the team, and one seat when asked', async () => {
    mockApi({ [`GET ${PAGE}`]: { org: { name: 'Acme', logo: '/api/t/abc/logo' }, page: { team: { name: 'Sales team', description: 'Who sells' }, pay: false, currency: 'INR', seats: [
      seat('a', { title: 'Head', kind: 'head', status: 'filled', person: 'Asha Rao', department: 'Sales', employment: 'Full-time', responsibilities: 'Runs it', sortOrder: 1 }),
      seat('b', { title: 'Rep', parent: 'a', incomingName: 'Nia Roy' }), seat('c', { parent: 'a' }), seat('d', { status: 'filled' }),
    ] } } });
    render(<PublicChart token="abc" />);
    expect(await screen.findByRole('heading', { name: 'Sales team' })).toBeInTheDocument();
    expect(screen.getByText('Acme')).toBeInTheDocument();
    expect(screen.getByText('Role · Nia Roy is joining')).toBeInTheDocument();
    expect(screen.getByText('Role · Open seat')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Team' })).getByText('Open seats').nextSibling).toHaveTextContent('2');
    expect(screen.queryByText(/Monthly cost/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Head' }));
    const region = screen.getByRole('region', { name: 'Seat' });
    expect(within(region).getByText('Asha Rao')).toBeInTheDocument();
    expect(within(region).getByText('Runs it')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Rep' }));
    expect(within(screen.getByRole('region', { name: 'Seat' })).getByText('Head')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Seat' })).not.toBeInTheDocument();
  });

  it('shows pay and scorecards when the link has them', async () => {
    const payLines = JSON.stringify([{ label: 'Basic', kind: 'fixed', every: 'month', amount: 50000, min: 0, max: 60000, note: 'On target' }]);
    const kras = JSON.stringify([{ title: 'Revenue', weight: 100, kpis: [{ name: 'Deals won', every: 'month', weight: 100, target: 4, unit: 'deals' }] }]);
    mockApi({ [`GET ${PAGE}`]: { org: { name: 'Acme', logo: null }, page: { team: { name: 'Sales team', description: null }, pay: true, currency: 'USD', seats: [
      seat('a', { title: 'Head', status: 'filled', monthlyCost: 50000, payLines, kras }), seat('b', { monthlyCost: null }),
    ] } } });
    render(<PublicChart token="abc" />);
    const group = await screen.findByRole('group', { name: 'Team' });
    expect(digits(within(group).getByText('Monthly cost of filled seats').nextSibling)).toMatch(/^50000(00)?$/);
    await userEvent.click(screen.getByRole('button', { name: 'Head' }));
    expect(screen.getByRole('list', { name: 'Pay' })).toHaveTextContent(/Basic.*\$/);
    expect(screen.getByRole('list', { name: 'KPIs of Revenue' })).toHaveTextContent('Deals won');
    expect(screen.getByText(/Target 4 deals/)).toBeInTheDocument();
  });

  it('says when the link does not work, or the page cannot be read', async () => {
    const api = mockApi({ [`GET ${PAGE}`]: { status: 410, body: { error: 'This link has expired.', status: 'expired' } } });
    const { unmount } = render(<PublicChart token="abc" />);
    expect(await screen.findByText(/does not work any more/)).toBeInTheDocument();
    unmount();
    api.set(`GET ${PAGE}`, { status: 429, body: { error: 'Too many requests' } });
    render(<PublicChart token="abc" />);
    expect(await screen.findByText(/could not be opened/)).toBeInTheDocument();
  });
});
