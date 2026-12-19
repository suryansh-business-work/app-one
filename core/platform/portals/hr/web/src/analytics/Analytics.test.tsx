import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Analytics as Answer } from '../api.ts';
import { HR, admin, member } from '../fixtures.ts';
import { Analytics } from './Analytics.tsx';

// jsdom has no canvas; the charts' titles, takeaways and tables are what the tests read.
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

const PATH = `GET ${HR}/analytics`;
const answer = (patch: Partial<Answer> = {}): Answer => ({
  days: 90, from: '2026-09-21', to: '2026-12-19', previousFrom: '2026-06-23', previousTo: '2026-09-20',
  current: { headcount: 12, joiners: 3, leavers: 1, attrition: 0.1, leaveRequests: 8, leaveDays: 11.5, approvalRate: 0.75, decisionDays: 1.5, bankRequests: 1 },
  previous: { headcount: 10, joiners: 3, leavers: 2, attrition: 0.2, leaveRequests: 4, leaveDays: 10, approvalRate: null, decisionDays: 2, bankRequests: 0 },
  waiting: { onNotice: 2, leave: 4, bank: 1 },
  months: [{ month: '2026-11', joiners: 1, leavers: 0, headcount: 11, leaveDays: 3 }, { month: '2026-12', joiners: 2, leavers: 1, headcount: 12, leaveDays: 4.5 }],
  departments: [{ name: 'Sales', headcount: 8, joiners: 2, leavers: 0 }, { name: '', headcount: 4, joiners: 1, leavers: 1 }],
  byType: [{ key: 'full-time', count: 9 }, { key: '', count: 3 }], byTenure: [{ key: 'under-6-months', count: 12 }],
  leaveByStatus: [{ key: 'approved', count: 6 }, { key: 'rejected', count: 2 }], leaveDaysByType: [{ key: 'casual', days: 11.5 }], bankByStatus: [{ key: 'withdrawn', count: 1 }],
  ...patch,
});
const open = (path?: string) => renderPage(<Analytics title="Analytics" />, { ...admin, path });
const stat = (name: string) => screen.getByText(name).parentElement!;

describe('HR analytics', () => {
  it('compares the period with the one before', async () => {
    const api = mockApi({ [PATH]: answer() });
    open();
    expect(await screen.findByText(/compared with/)).toBeInTheDocument();
    expect(api.to(PATH)[0]!.query.get('days')).toBe('90');
    expect(stat('Head count')).toHaveTextContent('12+2 on the 90 days before');
    expect(stat('Days to decide leave')).toHaveTextContent('1.5-0.5 on the 90 days before');
    expect(stat('Attrition')).toHaveTextContent('10%-10 points on the 90 days before');
    // Nothing was decided in the days before, so there is nothing to compare with.
    expect(stat('Leave approved').textContent).toBe('Leave approved75%');
    const period = within(screen.getByRole('group', { name: 'In this period' }));
    expect(period.getByText('Joined').parentElement).toHaveTextContent('3Same as the 90 days before');
    const now = within(screen.getByRole('group', { name: 'Right now' }));
    expect(now.getByText('Leave waiting').parentElement).toHaveTextContent('4');
  });

  it('shows the months, the departments and who the team is made of', async () => {
    mockApi({ [PATH]: answer() });
    open();
    const departments = within(await screen.findByRole('table', { name: 'Departments' }));
    expect(departments.getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['Sales820', 'No department411']);
    expect(screen.getByText('Head count by month')).toBeInTheDocument();
    expect(screen.getByText('Joined and left by month')).toBeInTheDocument();
    expect(screen.getByText('Leave taken by month')).toBeInTheDocument();
    expect(screen.getByText('Full-time is the largest part, 75% of 12.')).toBeInTheDocument();
    expect(screen.getByText('Under 6 months is the largest part, 100% of 12.')).toBeInTheDocument();
    expect(screen.getByText('Approved is the largest part, 75% of 8.')).toBeInTheDocument();
    expect(screen.getByText('Casual is the largest part, 100% of 11.5.')).toBeInTheDocument();
    expect(screen.getByText('Taken back is the largest part, 100% of 1.')).toBeInTheDocument();
  });

  it('keeps the period in the address and ignores one it does not know', async () => {
    const api = mockApi({ [PATH]: answer() });
    open('/o/acme?days=7');
    await screen.findByText(/compared with/);
    expect(api.to(PATH)[0]!.query.get('days')).toBe('90');
    await userEvent.click(screen.getByLabelText('Period'));
    await userEvent.click(await screen.findByRole('option', { name: 'Last 365 days' }));
    await vi.waitFor(() => expect(api.to(PATH).at(-1)!.query.get('days')).toBe('365'));
  });

  it('says when there is nobody yet, and when it cannot load', async () => {
    const api = mockApi({ [PATH]: answer({ months: [{ month: '2026-12', joiners: 0, leavers: 0, headcount: 0, leaveDays: 0 }] }) });
    const view = open();
    expect(await screen.findByText(/The figures start with the first employee/)).toBeInTheDocument();
    view.unmount();
    api.set(PATH, { status: 500, body: { error: 'Analytics are unavailable' } });
    open();
    expect(await screen.findByText('Analytics are unavailable')).toBeInTheDocument();
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<Analytics title="Analytics" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
