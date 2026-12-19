import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HR, admin, member } from '../fixtures.ts';
import { plan } from './fixtures.ts';
import { Payroll } from './Payroll.tsx';
import { blockingLines, matching } from './parts.tsx';

const RUN = `${HR}/payroll/runs/run1`;
const draft = record({ month: '2026-12', status: 'draft', employees: 2, held: 0, gross: 160000, deductions: 3600, net: 156400, employer: 3600, payOn: '2026-12-30',
  history: JSON.stringify([{ at: '2026-12-10T09:00:00Z', by: 'asha@acme.com', action: 'drafted' }]) }, { id: 'run1' });
const approved = record({ ...draft.values, status: 'approved', approvedBy: 'asha@acme.com' }, { id: 'run1' });
const good = record({
  run: 'run1', employeeName: 'Asha Rao', employeeCode: 'EMP-0001', payableDays: 31, daysInMonth: 31, lopDays: 0, gross: 100000, deductions: 1800, net: 98200, employer: 1800,
  issues: ['target-not-reviewed'],
  breakdown: JSON.stringify([{ label: 'Basic', kind: 'earning', amount: 90000 }, { label: 'Incentive', kind: 'earning', amount: 10000, targetLinked: true, percent: 50 }, { label: 'PF', kind: 'deduction', amount: 1800 }, { label: 'Employer PF', kind: 'employer', amount: 1800 }]),
  adjustments: JSON.stringify([{ label: 'Festival bonus', kind: 'earning', amount: 5000, note: 'Diwali', by: 'asha@acme.com', at: '2026-12-10T09:00:00Z' }]),
}, { id: 'l1' });
const blocked = record({ run: 'run1', employeeName: 'Ravi Kumar', employeeCode: 'EMP-0002', payableDays: 31, lopDays: 0, gross: 60000, deductions: 1800, net: 58200, issues: ['no-bank'] }, { id: 'l2' });

const open = (path = '/o/acme') => renderPage(<Payroll title="Payroll runs" />, { ...admin, path });

describe('Payroll runs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('counts as blocking only unheld salaries with a blocking issue', () => {
    expect(blockingLines([good, blocked]).map((l) => l.id)).toEqual(['l2']);
    expect(blockingLines([{ ...blocked, values: { ...blocked.values, held: true } }])).toEqual([]);
  });

  it('lists runs and says which months are due', async () => {
    mockApi({ [`GET ${HR}/payroll/runs`]: { runs: [draft], dueMonths: ['2027-01'] } });
    open();
    expect(await screen.findByText(/Time to prepare payroll for January 2027/)).toBeInTheDocument();
    const row = screen.getAllByRole('row')[1]!;
    expect(within(row).getByText('December 2026')).toBeInTheDocument();
    expect(within(row).getByText('Draft')).toBeInTheDocument();
  });

  it('prepares a month and opens the new run', async () => {
    const api = mockApi({
      [`GET ${HR}/payroll/runs`]: { runs: [], dueMonths: [] },
      [`POST ${HR}/payroll/runs`]: { status: 201, body: { run: draft, lines: [] } },
      [`GET ${RUN}`]: { run: draft, lines: [] },
      [`GET ${HR}/payroll/plan`]: (call: { query: URLSearchParams }) => plan(call.query.get('month')!),
    });
    open();
    expect(await screen.findByText('No payroll has been prepared yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Prepare payroll' }));
    const dialog = screen.getByRole('dialog');
    const month = within(dialog).getByLabelText(/^Month/);
    await userEvent.clear(month);
    expect(within(dialog).getByRole('button', { name: 'Prepare' })).toBeDisabled();
    fireEvent.change(month, { target: { value: '2026-12' } });
    expect(await within(dialog).findByText('1 of 1')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Prepare' }));
    expect(await screen.findByText('Payroll for December 2026')).toBeInTheDocument();
    expect(api.to(`POST ${HR}/payroll/runs`)[0]!.body).toEqual({ month: '2026-12' });
    expect(screen.getByText('Nobody is in this run.')).toBeInTheDocument();
  });

  it('blocks approval while a salary has a blocking issue', async () => {
    mockApi({ [`GET ${RUN}`]: { run: draft, lines: [good, blocked] } });
    open('/o/acme?run=run1');
    expect(await screen.findByText('1 salary has an issue that blocks payment. Fix or hold it before approving.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByText('No bank account')).toBeInTheDocument();
    expect(screen.getByText('Prepared')).toBeInTheDocument();
  });

  it('recomputes, approves and deletes a draft', async () => {
    const api = mockApi({
      [`GET ${RUN}`]: { run: draft, lines: [good] },
      [`POST ${RUN}/recompute`]: { run: draft, lines: [good] },
      [`POST ${RUN}/approve`]: { run: approved, lines: [good] },
      [`DELETE ${RUN}`]: { status: 204 },
      [`GET ${HR}/payroll/runs`]: { runs: [], dueMonths: [] },
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    open('/o/acme?run=run1');
    await userEvent.click(await screen.findByRole('button', { name: 'Recompute' }));
    await vi.waitFor(() => expect(api.to(`POST ${RUN}/recompute`)).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await vi.waitFor(() => expect(api.to(`POST ${RUN}/approve`)).toHaveLength(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(api.to(`DELETE ${RUN}`)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(api.to(`DELETE ${RUN}`)).toHaveLength(1));
    expect(await screen.findByText('No payroll has been prepared yet.')).toBeInTheDocument();
  });

  it('releases an approved run or sends it back with a note', async () => {
    const api = mockApi({
      [`GET ${RUN}`]: { run: approved, lines: [good] },
      [`POST ${RUN}/return`]: { run: draft, lines: [good] },
      [`POST ${RUN}/release`]: { status: 409, body: { error: 'Approve the run before releasing it' } },
    });
    open('/o/acme?run=run1');
    expect(await screen.findByText(/Approved. Release it to pay the salaries/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Release' }));
    expect(await screen.findByText('Approve the run before releasing it')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send back to draft' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(within(dialog).getByText('Say what needs to change')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What needs to change'), 'Fix Ravi’s bank');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    await vi.waitFor(() => expect(api.to(`POST ${RUN}/return`)).toHaveLength(1));
    expect(api.to(`POST ${RUN}/return`)[0]!.body).toEqual({ note: 'Fix Ravi’s bank' });
  });

  it('opens a salary: breakdown, adjustments, hold and payslip', async () => {
    const api = mockApi({
      [`GET ${RUN}`]: { run: draft, lines: [good] },
      [`POST ${HR}/payroll/lines/l1/adjustments`]: { run: draft, line: good },
      [`DELETE ${HR}/payroll/lines/l1/adjustments/0`]: { run: draft, line: good },
      [`POST ${HR}/payroll/lines/l1/hold`]: { run: draft, line: good },
    });
    open('/o/acme?run=run1');
    await userEvent.click(await screen.findByText('EMP-0001'));
    const drawer = screen.getByRole('dialog', { name: 'Salary of Asha Rao' });
    expect(within(drawer).getByText('31 of 31 days paid, 0 unpaid')).toBeInTheDocument();
    expect(within(drawer).getByText(/50% of target/)).toBeInTheDocument();
    expect(within(drawer).getByText(/Festival bonus: \+/)).toBeInTheDocument();

    await userEvent.click(within(drawer).getByRole('button', { name: 'Remove the adjustment Festival bonus' }));
    await vi.waitFor(() => expect(api.to(`DELETE ${HR}/payroll/lines/l1/adjustments/0`)).toHaveLength(1));

    await userEvent.click(within(drawer).getByRole('button', { name: 'Add adjustment' }));
    let dialog = screen.getByRole('dialog', { name: 'Add adjustment' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(within(dialog).getByText('Name the adjustment')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter an amount above zero')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Label'), 'Laptop damage');
    await userEvent.click(within(dialog).getByLabelText('Type'));
    await userEvent.click(screen.getByRole('option', { name: 'Deduction' }));
    await userEvent.type(within(dialog).getByLabelText('Amount'), '2500.50');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/payroll/lines/l1/adjustments`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/payroll/lines/l1/adjustments`)[0]!.body).toEqual({ label: 'Laptop damage', kind: 'deduction', amount: 2500.5 });

    await userEvent.click(within(drawer).getByRole('button', { name: 'Hold salary' }));
    dialog = screen.getByRole('dialog', { name: 'Hold the salary of Asha Rao' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hold salary' }));
    expect(within(dialog).getByText('Say why this salary is held')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Absconding');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hold salary' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/payroll/lines/l1/hold`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/payroll/lines/l1/hold`)[0]!.body).toEqual({ reason: 'Absconding' });
    // The drawer is hidden from assistive tech until the hold dialog has finished closing.
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'Hold the salary of Asha Rao' })).not.toBeInTheDocument());

    // The drawer stays aria-hidden until the closing dialog has finished its exit.
    await userEvent.click(await within(drawer).findByRole('button', { name: 'Preview payslip' }, { timeout: 5000 }));
    expect(await screen.findByRole('button', { name: 'Print' })).toBeInTheDocument();
  });

  it('releases a hold', async () => {
    const held = record({ ...good.values, held: true, holdReason: 'Absconding' }, { id: 'l1' });
    const api = mockApi({ [`GET ${RUN}`]: { run: draft, lines: [held] }, [`POST ${HR}/payroll/lines/l1/unhold`]: { run: draft, line: good } });
    open('/o/acme?run=run1');
    await userEvent.click(await screen.findByText('EMP-0001'));
    expect(screen.getByText('On hold: Absconding')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Release hold' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/payroll/lines/l1/unhold`)).toHaveLength(1));

  });

  it('shows a released run without actions', async () => {
    mockApi({ [`GET ${RUN}`]: { run: { ...draft, values: { ...draft.values, status: 'released' } }, lines: [good] } });
    open('/o/acme?run=run1');
    expect(await screen.findByText(/Released: the payslips are on the Employee portal/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('EMP-0001'));
    expect(screen.queryByRole('button', { name: 'Add adjustment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove the adjustment/ })).not.toBeInTheDocument();
  });

  it('shows how Finance paid each salary', async () => {
    const at = '2026-12-31T10:00:00Z';
    const line = (id: string, name: string, pay: Record<string, unknown>) => ({ ...good, id, values: { ...good.values, employeeName: name, employeeCode: name, issues: [], ...pay } });
    const lines = [
      line('p1', 'Asha', { payStatus: 'paid', paidAt: at, payReference: 'UTR-7' }), line('p2', 'Ravi', { payStatus: 'failed', payNote: 'Account closed' }),
      line('p3', 'Olga', { payStatus: 'failed' }), line('p4', 'Mina', { payStatus: 'waiting' }),
    ];
    const run = { ...draft, values: { ...draft.values, status: 'released', paidAt: at, payReference: 'BATCH-7' } };
    mockApi({ [`GET ${RUN}`]: { run, lines } });
    open('/o/acme?run=run1');
    expect(await screen.findByText(/Finance paid every salary/)).toBeInTheDocument();
    expect(screen.getByText(`${formatDateTime(at)} · BATCH-7`)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Salaries' });
    expect(within(table).getAllByText(/^(Paid|Payment failed|To pay)$/).map((x) => x.textContent)).toEqual(['Paid', 'Payment failed', 'Payment failed', 'To pay']);
    await userEvent.click(within(table).getAllByText('Asha')[0]!);
    expect(screen.getByText(`Paid ${formatDateTime(at)} · UTR-7`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(within(table).getAllByText('Ravi')[0]!);
    expect(screen.getByText('Finance could not pay it: Account closed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(within(table).getAllByText('Olga')[0]!);
    expect(screen.getByText('Finance could not pay it: no reason given.')).toBeInTheDocument();
    expect(matching(lines, '', 'unpaid').map((l) => l.id)).toEqual(['p2', 'p3', 'p4']);
  });

  it('shows load errors', async () => {
    mockApi({ [`GET ${HR}/payroll/runs`]: { status: 500, body: { error: 'Payroll is unavailable' } } });
    open();
    expect(await screen.findByText('Payroll is unavailable')).toBeInTheDocument();
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<Payroll title="Payroll runs" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
