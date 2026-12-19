import { formatDate } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Overview } from '../api.ts';
import { HR, admin, member } from '../fixtures.ts';
import { Desk } from './Desk.tsx';

const overview = (patch: Partial<Overview> = {}): Overview => ({
  counts: { headcount: 12, onboarding: 1, active: 10, onNotice: 1, exited: 3, pendingLeave: 2, pendingBank: 1, draftRuns: 1, joinedThisMonth: 7, exitedThisMonth: 4 },
  departments: [{ name: 'Sales', count: 9 }, { name: '', count: 3 }],
  unrecorded: [],
  upcomingExits: [{ id: 'e9', name: 'Meera Shah', jobTitle: 'Designer', date: '2026-12-31' }],
  upcomingJoiners: [],
  probationEnding: [],
  birthdays: [],
  anniversaries: [],
  work: {
    reviewsOpen: 0, reviewsLate: 0, trainingsOpen: 0, trainingsLate: 0, checklistsOpen: 0, stepsLate: 0, ending: [],
    attendance: { marks: [{ value: 'present', label: 'Present', count: 0 }, { value: 'remote', label: 'Working remotely', count: 0 }], unmarked: 11 },
  },
  holidays: [{ id: 'h1', name: 'Christmas', date: '2026-12-25' }, { id: 'h2', name: 'New Year', date: '2027-01-01', optional: true }],
  payroll: { id: 'run1', month: '2026-12', status: 'draft', payOn: '2026-12-30', net: 450000, blocking: 2 },
  dueMonths: [],
  ...patch,
});

describe('HR desk', () => {
  it('shows counts, waiting requests, the payroll and who is leaving', async () => {
    mockApi({ [`GET ${HR}/overview`]: overview() });
    renderPage(<Desk title="Desk" />, admin);
    expect(await screen.findByText('Requests are waiting for a decision.')).toBeInTheDocument();
    expect(screen.getByText('10 active, 1 onboarding')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Leave' })).toHaveAttribute('href', '/o/acme/leave?status=pending');
    expect(screen.getByRole('link', { name: 'Bank changes' })).toHaveAttribute('href', '/o/acme/bank-requests?status=pending');
    expect(screen.getByText('2 blocking')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /December 2026/ })).toHaveAttribute('href', '/o/acme/payroll?run=run1');
    expect(screen.getByRole('link', { name: 'Meera Shah' })).toHaveAttribute('href', '/o/acme/people?employee=e9');
    expect(screen.getByText('Nobody joins in the next 30 days.')).toBeInTheDocument();
    expect(screen.getByText('Christmas')).toBeInTheDocument();
    expect(screen.getByText(`${formatDate('2026-12-25')}`)).toBeInTheDocument();
    expect(screen.getByText(`${formatDate('2027-01-01')} · Optional`)).toBeInTheDocument();
  });

  it('says when nothing waits and payroll is due', async () => {
    mockApi({ [`GET ${HR}/overview`]: overview({ counts: { ...overview().counts, pendingLeave: 0, pendingBank: 0 }, payroll: null, dueMonths: ['2026-12'], holidays: [] }) });
    renderPage(<Desk title="Desk" />, admin);
    expect(await screen.findByText('No payroll has been prepared yet.')).toBeInTheDocument();
    expect(screen.getByText(/Time to prepare payroll for December 2026/)).toBeInTheDocument();
    expect(screen.queryByText('Requests are waiting for a decision.')).not.toBeInTheDocument();
    expect(screen.getByText('No holidays coming up.')).toBeInTheDocument();
  });

  it('shows the error and retries', async () => {
    const api = mockApi({ [`GET ${HR}/overview`]: { status: 500, body: { error: 'The HR desk is down' } } });
    renderPage(<Desk title="Desk" />, admin);
    expect(await screen.findByText('The HR desk is down')).toBeInTheDocument();
    // The shared kit's Problem names the button "Try again"; wait for it rather than assume it rendered with the text.
    const retry = await screen.findByRole('button', { name: 'Try again' });
    api.set(`GET ${HR}/overview`, overview());
    fireEvent.click(retry);
    expect(await screen.findByText('Requests are waiting for a decision.')).toBeInTheDocument();
  });

  it('is not for members, and asks nothing of the API', async () => {
    const api = mockApi({});
    renderPage(<Desk title="Desk" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('counts this month’s moves and people by department', async () => {
    mockApi({ [`GET ${HR}/overview`]: overview() });
    renderPage(<Desk title="Desk" />, admin);
    expect((await screen.findByText('Joined this month')).parentElement).toHaveTextContent('7');
    expect(screen.getByText('Left this month').parentElement).toHaveTextContent('4');
    const rows = within(screen.getByRole('list', { name: 'People by department' })).getAllByRole('listitem').map((r) => r.textContent);
    expect(rows).toEqual(['Sales9', 'No department3']);
    expect(screen.queryByText(/without an employee record/)).not.toBeInTheDocument();
  });

  it('shows who is here today, open people work and the days that come round', async () => {
    const work = {
      reviewsOpen: 4, reviewsLate: 1, trainingsOpen: 3, trainingsLate: 0, checklistsOpen: 2, stepsLate: 5,
      ending: [{ id: 'd1', title: 'Work permit', employee: 'ravi@acme.com', date: '2026-12-28' }],
      attendance: { marks: [{ value: 'present', label: 'Present', count: 8 }, { value: 'absent', label: 'Absent', count: 0 }], unmarked: 3 },
    };
    const person = { id: 'e1', name: 'Asha Rao', jobTitle: 'Engineer', date: '2026-12-30' };
    mockApi({ [`GET ${HR}/overview`]: overview({ work, birthdays: [{ ...person, years: 31 }], anniversaries: [{ ...person, years: 2 }, { ...person, id: 'e2', name: 'Ravi Kumar', years: 1 }] }) });
    renderPage(<Desk title="Desk" />, admin);
    fireEvent.click(await screen.findByRole('button', { name: 'Table' }));
    expect(within(screen.getByRole('table', { name: 'By mark' })).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['Present8', 'No mark yet3']);
    expect(screen.getByText(/^4 \(1 late\)/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See trainings' })).toHaveAttribute('href', '/o/acme/trainings');
    expect(screen.getByText(`ravi@acme.com · ${formatDate('2026-12-28')}`)).toBeInTheDocument();
    // A birthday says the day, never the age.
    expect(screen.queryByText(/31 years/)).not.toBeInTheDocument();
    expect(screen.getByText(`2 years · ${formatDate('2026-12-30')}`)).toBeInTheDocument();
    expect(screen.getByText(`1 year · ${formatDate('2026-12-30')}`)).toBeInTheDocument();
  });

  it('says when nobody works here yet, and links members without a record to the hire form', async () => {
    const api = mockApi({ [`GET ${HR}/overview`]: overview({ departments: [], unrecorded: ['nia@acme.com'] }) });
    const { unmount } = renderPage(<Desk title="Desk" />, admin);
    expect(await screen.findByText('Nobody works here yet.')).toBeInTheDocument();
    expect(screen.getByText(/A member uses the Employee portal without an employee record. Add one:/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'nia@acme.com' })).toHaveAttribute('href', '/o/acme/people?hire=1&email=nia%40acme.com');
    unmount();
    api.set(`GET ${HR}/overview`, overview({ unrecorded: ['a@x.io', 'b@x.io', 'c@x.io', 'd@x.io', 'e@x.io', 'f@x.io', 'g@x.io'] }));
    renderPage(<Desk title="Desk" />, admin);
    expect(await screen.findByText(/7 members use the Employee portal/)).toHaveTextContent('a@x.io, b@x.io, c@x.io, d@x.io, e@x.io and 2 more');
    expect(screen.queryByRole('link', { name: 'f@x.io' })).not.toBeInTheDocument();
  });
});
