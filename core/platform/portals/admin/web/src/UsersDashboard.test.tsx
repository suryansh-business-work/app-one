import type { Member } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { member, owner } from './fixtures.ts';
import { figures, UsersDashboard } from './UsersDashboard.tsx';

const PATH = '/api/o/acme/members';
const people: Member[] = [
  { email: 'owner@acme.com', role: 'owner', portals: ['crm', 'hr', 'finance'] },
  { email: 'meera@acme.com', role: 'admin', portals: ['hr'] },
  { email: 'asha@acme.com', role: 'member', portals: ['hr', 'crm'] },
  { email: 'new@acme.com', role: 'member', portals: [] },
];
const page = (session = owner) => renderPage(<UsersDashboard title="Members dashboard" />, { session });

describe('Members dashboard', () => {
  it('counts by role and by portal', () => {
    expect(figures(people, ['crm', 'hr', 'finance', 'tech'])).toEqual({
      total: 4,
      roles: { owner: 1, admin: 1, member: 2 },
      portals: [{ id: 'hr', count: 3 }, { id: 'crm', count: 2 }, { id: 'finance', count: 1 }],
      withoutPortals: 1,
    });
    expect(figures([], ['crm']).portals).toEqual([]);
  });

  it('shows the figures and the people', async () => {
    mockApi({ [`GET ${PATH}`]: { items: people } });
    page(member);
    expect(await screen.findByText('3 of 4')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Members' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(within(table).getByText('CRM, HR, Finance')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Super-admin' })).toHaveAttribute('href', 'https://app.dashapp.cloud/');
  });

  it('searches and filters by role', async () => {
    mockApi({ [`GET ${PATH}`]: { items: people } });
    page();
    const table = await screen.findByRole('table', { name: 'Members' });
    await userEvent.type(screen.getByLabelText('Search by email'), 'ASHA');
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
    await userEvent.clear(screen.getByLabelText('Search by email'));
    await userEvent.click(screen.getByLabelText('Role'));
    await userEvent.click(await screen.findByRole('option', { name: 'Admin' }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Members' })).getAllByRole('row')).toHaveLength(2));
    await userEvent.type(screen.getByLabelText('Search by email'), 'nobody');
    expect(await screen.findByText('Nobody matches.')).toBeInTheDocument();
  });

  it('shows the empty and the failed states', async () => {
    mockApi({ [`GET ${PATH}`]: { items: [] } });
    const { unmount } = page();
    expect(await screen.findByText('No members yet.')).toBeInTheDocument();
    expect(screen.getByText('Nobody opens a portal yet.')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'Members are down' } } });
    page();
    expect(await screen.findByText('Members are down')).toBeInTheDocument();
  });
});

describe('Members dashboard, more cases', () => {
  const odd = [{ email: 'guest@acme.com', role: 'guest', portals: ['legacy'] }] as unknown as Member[];

  it('counts a role it does not know', () => {
    expect(figures(odd, ['crm']).roles).toEqual({ owner: 0, admin: 0, member: 0, guest: 1 });
  });

  it('shows unknown roles and portals as they are, and an empty answer as no members', async () => {
    mockApi({ [`GET ${PATH}`]: { items: odd } });
    const { unmount } = page();
    const table = await screen.findByRole('table', { name: 'Members' });
    expect(within(table).getByText('guest')).toBeInTheDocument();
    expect(within(table).getByText('legacy')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${PATH}`]: null });
    page();
    expect(await screen.findByText('No members yet.')).toBeInTheDocument();
  });
});
