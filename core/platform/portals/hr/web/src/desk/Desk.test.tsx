import { formatDate } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Overview } from '../api.ts';
import { HR, admin, member } from '../fixtures.ts';
import { Desk } from './Desk.tsx';

const overview = (patch: Partial<Overview> = {}): Overview => ({
  counts: { headcount: 12, onboarding: 1, active: 10, onNotice: 1, exited: 3, pendingLeave: 2, pendingBank: 1, draftRuns: 1 },
  upcomingExits: [{ id: 'e9', name: 'Meera Shah', jobTitle: 'Designer', date: '2026-12-31' }],
  upcomingJoiners: [],
  probationEnding: [],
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
    expect(screen.getByRole('link', { name: 'Leave' })).toHaveAttribute('href', '/o/acme/leave');
    expect(screen.getByRole('link', { name: 'Bank changes' })).toHaveAttribute('href', '/o/acme/bank-requests');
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
});
