/** Leave pages beyond the main paths: unnamed employees, single days, ordering and dialogs closed without saving. */
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { BalanceRows } from '../api.ts';
import { HR, M, admin, page, ravi } from '../fixtures.ts';
import { Balances } from './Balances.tsx';
import { LeaveRequests, pendingFirst } from './LeaveRequests.tsx';

const oneDay = record({ employee: 'meera@acme.com', leaveType: 'casual', startDate: '2026-12-10', endDate: '2026-12-10', days: 1, status: 'pending' }, { id: 'l3' });
const noDays = record({ employee: 'dev@acme.com', employeeName: 'Dev Patel', leaveType: 'sick', startDate: '2026-12-15', endDate: '2026-12-16', status: 'pending' }, { id: 'l4' });

describe('Leave requests, more', () => {
  it('puts the latest of the waiting requests first', () => {
    expect(pendingFirst([oneDay, noDays]).map((r) => r.id)).toEqual(['l4', 'l3']);
  });

  it('names an employee by email when the name is missing, counts a single day and leaves unknown days blank', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([oneDay, noDays]) });
    renderPage(<LeaveRequests title="Leave requests" />, admin);
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getAllByRole('cell')[3]).toHaveTextContent(/^$/);
    expect(within(rows[2]!).getByText('meera@acme.com')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('1 day')).toBeInTheDocument();
    await userEvent.click(within(screen.getByLabelText('Actions for the request from meera@acme.com')).getByRole('button', { name: 'Approve' }));
    expect(within(screen.getByRole('dialog')).getByText('Approve 1 day of Casual for meera@acme.com')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

describe('Leave balances, more', () => {
  it('titles an employee without a code by name, and closes the adjust form without saving', async () => {
    const rows: BalanceRows = { year: 2026, from: '2026-01-01', to: '2026-12-31', rows: [{ employee: { id: 'e2', name: 'Ravi Kumar', email: 'ravi@acme.com' }, balances: [] }] };
    const api = mockApi({ [`GET ${HR}/leave/balances`]: rows, [`GET ${M('employees')}`]: page([ravi]) });
    renderPage(<Balances title="Balances" />, admin);
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('No leave types to show.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Adjust balance' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
