import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Balance, BalanceRows } from '../api.ts';
import { HR, M, admin, asha, member, page, ravi } from '../fixtures.ts';
import { Balances } from './Balances.tsx';

const casual: Balance = { code: 'casual', name: 'Casual', paid: true, granted: 12, carried: 2, adjusted: 1, taken: 3, pending: 1, available: 11, closing: 12 };
const rows = (year = 2026): BalanceRows => ({
  year, from: `${year}-01-01`, to: `${year}-12-31`,
  rows: [{ employee: { id: 'e1', name: 'Asha Rao', email: 'asha@acme.com', employeeCode: 'EMP-0001' }, balances: [casual] }],
});
const open = () => renderPage(<Balances title="Balances" />, admin);

describe('Leave balances', () => {
  it('shows each employee’s balances for the leave year', async () => {
    mockApi({ [`GET ${HR}/leave/balances`]: rows() });
    open();
    expect(await screen.findByText('Asha Rao (EMP-0001)')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Leave balances' });
    const cells = within(within(table).getAllByRole('row')[1]!).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['Casual', '12', '2', '1', '3', '1', '11']);
  });

  it('moves between leave years', async () => {
    const api = mockApi({ [`GET ${HR}/leave/balances`]: (call: { query: URLSearchParams }) => rows(Number(call.query.get('year') ?? 2026)) });
    open();
    await screen.findByText('Asha Rao (EMP-0001)');
    await userEvent.click(screen.getByRole('button', { name: 'Previous year' }));
    await vi.waitFor(() => expect(api.to(`GET ${HR}/leave/balances`).at(-1)!.query.get('year')).toBe('2025'));
  });

  it('adjusts a balance with exactly what was entered', async () => {
    const api = mockApi({
      [`GET ${HR}/leave/balances`]: rows(),
      [`GET ${M('employees')}`]: page([asha, ravi]),
      [`POST ${HR}/leave/adjustments`]: { adjustment: {} },
    });
    open();
    await screen.findByText('Asha Rao (EMP-0001)');
    await userEvent.click(screen.getByRole('button', { name: 'Adjust balance' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Adjust a leave balance for 2026')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Adjust' }));
    expect(within(dialog).getByText('Choose the employee')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose a leave type')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a number')).toBeInTheDocument();
    expect(within(dialog).getByText('Say why the balance changes')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Employee'));
    await userEvent.click(await screen.findByRole('option', { name: /^Ravi Kumar/ }));
    await userEvent.click(within(dialog).getByLabelText('Leave type'));
    await userEvent.click(screen.getByRole('option', { name: 'Earned' }));
    await userEvent.type(within(dialog).getByLabelText('Days'), '0.3');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Carry over');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Adjust' }));
    expect(within(dialog).getByText('Use steps of half a day')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Days'));
    await userEvent.type(within(dialog).getByLabelText('Days'), '-1.5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Adjust' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/leave/adjustments`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/leave/adjustments`)[0]!.body).toEqual({ employeeId: 'e2', leaveType: 'earned', leaveYear: 2026, days: -1.5, note: 'Carry over' });
  });

  it('says when there are no employees, and shows errors', async () => {
    const api = mockApi({ [`GET ${HR}/leave/balances`]: { ...rows(), rows: [] } });
    open();
    expect(await screen.findByText('No employees yet.')).toBeInTheDocument();
    api.set(`GET ${HR}/leave/balances`, { status: 500, body: { error: 'Balances are unavailable' } });
    await userEvent.click(screen.getByRole('button', { name: 'Next year' }));
    expect(await screen.findByText('Balances are unavailable')).toBeInTheDocument();
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<Balances title="Balances" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('offers only paid leave types in use, and picks the only one', async () => {
    const types = page([
      record({ name: 'Casual leave', code: 'casual', paid: true, active: true }), record({ name: 'Unpaid', code: 'unpaid', paid: false, active: true }),
      record({ name: 'Old leave', code: 'old', paid: true, active: false }),
    ]);
    const api = mockApi({
      [`GET ${HR}/leave/balances`]: rows(), [`GET ${M('employees')}`]: page([asha]), [`GET ${M('leave-types')}`]: types, [`POST ${HR}/leave/adjustments`]: { adjustment: {} },
    });
    open();
    await screen.findByText('Asha Rao (EMP-0001)');
    await userEvent.click(screen.getByRole('button', { name: 'Adjust balance' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Casual leave')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Employee'));
    await userEvent.click(await screen.findByRole('option', { name: /^Asha Rao/ }));
    await userEvent.type(within(dialog).getByLabelText('Days'), '1');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Worked a holiday');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Adjust' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/leave/adjustments`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/leave/adjustments`)[0]!.body).toMatchObject({ employeeId: 'e1', leaveType: 'casual', days: 1 });
  });
});
