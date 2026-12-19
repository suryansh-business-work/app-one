import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Person } from './api.ts';
import { ADMIN, member, owner } from './fixtures.ts';
import { figures, UsersDashboard } from './UsersDashboard.tsx';

const PATH = `GET ${ADMIN}/members`;
const person = (email: string, role: string, over: Partial<Person> = {}): Person => ({ email, name: email, role, status: 'active', jobTitle: null, photo: null, department: null, location: null, portals: [], issues: [], ...over });
const design = { id: 'd1', title: 'Design', deleted: false };
const people = [
  person('owner@acme.com', 'owner', { department: design }),
  person('asha@acme.com', 'member', { department: design, portals: ['hr'] }),
  person('new@acme.com', 'member', { issues: ['no-portal'] }),
  person('gone@acme.com', 'admin', { status: 'suspended' }),
  person('soon@acme.com', 'member', { status: 'invited' }),
];
const page = (session = owner) =>
  renderPage(
    <Routes>
      <Route path="/o/acme/members" element={<p>The members page</p>} />
      <Route path="*" element={<UsersDashboard title="Members dashboard" />} />
    </Routes>,
    { session },
  );

describe('Members dashboard', () => {
  it('counts the people who are in', () => {
    expect(figures(people, [{ id: 'crm', name: 'CRM' }, { id: 'hr', name: 'HR' }])).toEqual({
      total: 3, owners: 1, admins: 0, withoutPortals: 1, suspended: 1, invited: 1, attention: 1,
      portals: [{ label: 'HR', count: 2 }, { label: 'CRM', count: 1 }],
      departments: [{ label: 'Design', count: 2 }, { label: 'No department', count: 1 }],
    });
  });

  it('shows owners and admins the figures, and opens the members', async () => {
    mockApi({ [PATH]: { items: people } });
    page();
    expect(await screen.findByRole('progressbar', { name: 'Portal access: HR' })).toBeInTheDocument();
    expect(screen.getAllByText('2 of 3')).toHaveLength(2);
    expect(screen.getByText('Needs attention')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Who comes and goes' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open members' }));
    expect(screen.getByText('The members page')).toBeInTheDocument();
  });

  it('shows plain members who is here, without access figures', async () => {
    mockApi({ [PATH]: { items: people.map(({ portals: _p, issues: _i, ...short }) => short) } });
    page(member);
    expect(await screen.findByRole('progressbar', { name: 'Departments: Design' })).toBeInTheDocument();
    expect(screen.queryByText('Portal access')).not.toBeInTheDocument();
    expect(screen.queryByText('Suspended')).not.toBeInTheDocument();
    expect(screen.queryByText('Who comes and goes')).not.toBeInTheDocument();
  });

  it('shows the empty and the failed states', async () => {
    mockApi({ [PATH]: { items: [] } });
    const { unmount } = page();
    expect(await screen.findAllByText('No members yet.')).toHaveLength(2);
    unmount();
    mockApi({ [PATH]: { status: 500, body: { error: 'Members are down' } } });
    page();
    expect(await screen.findByText('Members are down')).toBeInTheDocument();
  });
});
