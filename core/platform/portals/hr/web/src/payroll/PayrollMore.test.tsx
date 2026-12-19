/** Payroll beyond the main paths: sparse runs and salaries, dialogs closed without saving, failed actions. */
import { formatDate, formatMoney } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HR, admin } from '../fixtures.ts';
import { plan, planned } from './fixtures.ts';
import { Payroll } from './Payroll.tsx';

const SLOW = 30_000;
const RUN = `${HR}/payroll/runs/run1`;
const open = (path = '/o/acme') => renderPage(<Payroll title="Payroll runs" />, { ...admin, path });
const draft = record({ month: '2026-12', status: 'draft' }, { id: 'run1' });
const noBank = record({ run: 'run1', employeeName: 'Ravi Kumar', issues: ['no-bank'], payOn: '2026-12-30' }, { id: 'l2' });
const negative = record({ run: 'run1', employeeName: 'Meera Shah', issues: ['negative-net'] }, { id: 'l3' });
/** A salary with nothing worked out yet: no days, no breakdown, one deduction without a note, on hold. */
const sparse = record({
  run: 'run1', employeeName: 'Asha Rao', held: true, holdReason: 'Documents pending', net: 5000,
  adjustments: JSON.stringify([{ label: 'Laptop damage', kind: 'deduction', amount: 2000, by: 'asha@acme.com', at: '2026-12-10T09:00:00Z' }]),
}, { id: 'l1' });
const drawer = () => screen.getByRole('dialog', { name: 'Salary of Asha Rao' });
const valueOf = (scope: HTMLElement, term: string) => within(scope).getByText(term, { selector: 'dt' }).nextElementSibling?.textContent;

describe('Payroll run list, more', () => {
  it('shows held salaries and missing values, and opens a run from its row', async () => {
    const withHeld = record({ month: '2026-11', status: 'released', employees: 4, held: 1, net: 1000, payOn: '2026-11-30' }, { id: 'run0' });
    const heldOnly = record({ month: '2026-10', status: 'released', held: 1 }, { id: 'run9' });
    mockApi({ [`GET ${HR}/payroll/runs`]: { runs: [draft, withHeld, heldOnly], dueMonths: [] }, [`GET ${RUN}`]: { run: draft, lines: [] } });
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('0')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('4 (1 held)')).toBeInTheDocument();
    expect(within(rows[3]!).getByText('0 (1 held)')).toBeInTheDocument();
    await userEvent.click(within(rows[1]!).getByText('December 2026'));
    expect(await screen.findByText('Payroll for December 2026')).toBeInTheDocument();
  });

  it('prepares a due month from the reminder, or closes the form without preparing', async () => {
    const api = mockApi({ [`GET ${HR}/payroll/runs`]: { runs: [], dueMonths: ['2027-01', '2027-02'] }, [`GET ${HR}/payroll/plan`]: plan('2027-01') });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Prepare' }));
    expect(within(screen.getByRole('dialog')).getByLabelText(/^Month/)).toHaveValue('2027-01');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${HR}/payroll/runs`)).toHaveLength(0);
  });
});

describe('Payroll run, more', () => {
  afterEach(() => vi.restoreAllMocks());

  it('counts several blocking salaries and falls back to the lines for a run with no totals or history', async () => {
    mockApi({ [`GET ${RUN}`]: { run: draft, lines: [noBank, negative] } });
    open('/o/acme?run=run1');
    expect(await screen.findByText('2 salaries have an issue that blocks payment. Fix or hold them before approving.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    const summary = screen.getByText('Summary').closest('div')!.parentElement!;
    expect(valueOf(summary, 'Employees')).toBe('2');
    expect(valueOf(summary, 'On hold')).toBe('0');
    expect(valueOf(summary, 'Pay date')).toBe('—');
    expect(screen.getByText('Nothing has happened to this run yet.')).toBeInTheDocument();
    const row = screen.getByText('Ravi Kumar').closest('tr')!;
    expect(within(row).getAllByRole('cell')[1]).toHaveTextContent(/^$/);
    expect(within(row).getByText('No bank account')).toBeInTheDocument();
  });

  it('shows a returned run’s notes in its history and closes the send-back form without sending', async () => {
    const approved = record({
      month: '2026-12', status: 'approved', returnNote: 'Fix PF',
      history: JSON.stringify([
        { at: '2026-12-10T09:00:00Z', by: 'asha@acme.com', action: 'returned', note: 'Fix PF' },
        { at: '2026-12-11T09:00:00Z', by: 'asha@acme.com', action: 'approved' },
      ]),
    }, { id: 'run1' });
    const api = mockApi({ [`GET ${RUN}`]: { run: approved, lines: [] } });
    open('/o/acme?run=run1');
    expect(await screen.findByText(/asha@acme.com, .* — Fix PF/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send back to draft' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${RUN}/return`)).toHaveLength(0);
  });
});

describe('A salary with little worked out, more', () => {
  afterEach(() => vi.restoreAllMocks());
  const routes = () => ({ [`GET ${RUN}`]: { run: draft, lines: [sparse, noBank] } });
  const openSalary = async () => {
    open('/o/acme?run=run1');
    await userEvent.click(await screen.findByText('Asha Rao'));
  };

  it('shows zero days, a deduction without a note and the hold, and closes', async () => {
    mockApi(routes());
    await openSalary();
    expect(within(drawer()).getByText('0 of 0 days paid, 0 unpaid')).toBeInTheDocument();
    expect(within(drawer()).getByText('On hold: Documents pending')).toBeInTheDocument();
    expect(within(drawer()).getByText(`Laptop damage: -${formatMoney(2000)}`)).toBeInTheDocument();
    expect(within(drawer()).queryByText('Earnings')).not.toBeInTheDocument();
    expect(within(drawer()).getByText('Total employer cost')).toBeInTheDocument();
    await userEvent.click(within(drawer()).getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'Salary of Asha Rao' })).not.toBeInTheDocument());
  });

  it('says when a salary has no adjustments', async () => {
    mockApi(routes());
    open('/o/acme?run=run1');
    await userEvent.click(await screen.findByText('Ravi Kumar'));
    const ravi = screen.getByRole('dialog', { name: 'Salary of Ravi Kumar' });
    expect(within(ravi).getByText('No one-off adjustments.')).toBeInTheDocument();
    expect(within(ravi).getByRole('button', { name: 'Hold salary' })).toBeInTheDocument();
    await userEvent.click(within(ravi).getByRole('button', { name: 'Preview payslip' }));
    const slip = screen.getByRole('dialog', { name: /Payslip/ });
    expect(valueOf(slip, 'Pay date')).toBe(formatDate('2026-12-30'));
    expect(within(slip).getAllByText(formatMoney(0)).length).toBeGreaterThan(0);
  });

  it('shows why removing an adjustment failed', async () => {
    mockApi({ ...routes(), [`DELETE ${HR}/payroll/lines/l1/adjustments/0`]: { status: 409, body: { error: 'The run changed; reload it' } } });
    await openSalary();
    await userEvent.click(within(drawer()).getByRole('button', { name: 'Remove the adjustment Laptop damage' }));
    expect(await within(drawer()).findByText('The run changed; reload it')).toBeInTheDocument();
  });

  it('closes the adjustment and hold forms without saving', async () => {
    const api = mockApi({ ...routes(), [`GET ${RUN}`]: { run: draft, lines: [{ ...sparse, values: { ...sparse.values, held: false } }] } });
    await openSalary();
    await userEvent.click(within(drawer()).getByRole('button', { name: 'Add adjustment' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Add adjustment' })).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add adjustment' })).not.toBeInTheDocument());
    await userEvent.click(within(drawer()).getByRole('button', { name: 'Hold salary' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Hold the salary of Asha Rao' })).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'Hold the salary of Asha Rao' })).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  }, SLOW);

  it('previews the payslip of a held salary, prints it, asks for its PDF and closes it', async () => {
    mockApi({ ...routes(), [`GET ${HR}/payroll/lines/l1/payslip`]: { status: 422, body: { error: 'No PDF of this one' } } });
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await openSalary();
    await userEvent.click(within(drawer()).getByRole('button', { name: 'Preview payslip' }));
    const slip = screen.getByRole('dialog', { name: /Payslip/ });
    expect(valueOf(slip, 'Pay date')).toBe('—');
    expect(valueOf(slip, 'Days paid')).toBe('0 of 0');
    expect(valueOf(slip, 'Unpaid days')).toBe('0');
    expect(within(slip).getByText('Laptop damage')).toBeInTheDocument();
    expect(within(slip).getByText(`This salary is on hold: Documents pending (${formatMoney(5000)} not paid yet).`)).toBeInTheDocument();
    await userEvent.click(within(slip).getByRole('button', { name: 'Print' }));
    await userEvent.click(within(slip).getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('No PDF of this one')).toBeInTheDocument();
    expect(print).toHaveBeenCalled();
    await userEvent.click(within(slip).getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: /Payslip/ })).not.toBeInTheDocument());
  });

  it('says why a month is not open yet', async () => {
    mockApi({ [`GET ${HR}/payroll/runs`]: { runs: [], dueMonths: ['2999-01'] }, [`GET ${HR}/payroll/plan`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { month: 'The payroll of January 2999 opens on 2999-01-25' } } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Prepare' }));
    expect(await screen.findByText('The payroll of January 2999 opens on 2999-01-25')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Prepare' })).toBeDisabled();
  });

  it('shows who can be paid, and pays only the chosen ones', async () => {
    const people = [planned('e1', 'Asha Rao', { net: 1000.1, gross: 1200, issues: ['no-bank'] }), planned('e2', 'Ravi Kumar', { net: 2000.2, gross: 2500, employeeCode: null }), planned('e3', 'Ines Gomez', { status: 'not-in-payroll', net: null, gross: null }), planned('e4', 'Old Run', { status: 'already-run', net: null, gross: null })];
    const api = mockApi({
      [`GET ${HR}/payroll/runs`]: { runs: [], dueMonths: ['2026-12'] }, [`GET ${HR}/payroll/plan`]: { month: '2026-12', currency: 'INR', people },
      [`POST ${HR}/payroll/runs`]: { status: 422, body: { error: 'Ravi Kumar cannot be paid in this run. Reload the plan', fields: {} } },
    });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Prepare' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText('2 of 2')).toBeInTheDocument();
    expect(dialog.getByText('Not paid in payroll')).toBeInTheDocument();
    expect(dialog.getByText('No bank account')).toBeInTheDocument();
    expect(dialog.getByRole('checkbox', { name: 'Pay Ines Gomez' })).toBeDisabled();
    const all = dialog.getByRole('checkbox', { name: 'Pay everyone who is ready' });
    await userEvent.click(all);
    expect(dialog.getByRole('button', { name: 'Prepare' })).toBeDisabled();
    await userEvent.click(all);
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Pay Asha Rao' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Pay Ravi Kumar' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Pay Ravi Kumar' }));
    expect(dialog.getByText('1 of 2')).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Prepare' }));
    expect(await dialog.findByText('Ravi Kumar cannot be paid in this run. Reload the plan')).toBeInTheDocument();
    expect(api.to(`POST ${HR}/payroll/runs`)[0]!.body).toEqual({ month: '2026-12', employees: ['e2'] });
  });

  it('says when the plan has nobody or cannot be read', async () => {
    const api = mockApi({ [`GET ${HR}/payroll/runs`]: { runs: [], dueMonths: ['2026-12'] }, [`GET ${HR}/payroll/plan`]: { month: '2026-12', currency: 'INR', people: [] } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Prepare' }));
    expect(await screen.findByText('Nobody works in this month.')).toBeInTheDocument();
    api.set(`GET ${HR}/payroll/plan`, { status: 500, body: { error: 'The plan is unavailable' } });
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/^Month/), { target: { value: '2026-11' } });
    expect(await screen.findByText('The plan is unavailable')).toBeInTheDocument();
  });

  it('names whose figures changed and holds approval back until the run is recomputed', async () => {
    const api = mockApi({ [`GET ${RUN}`]: { run: draft, lines: [], stale: ['Asha Rao', 'B', 'C', 'D', 'E', 'F', 'G'] }, [`POST ${RUN}/recompute`]: { run: draft, lines: [] } });
    open('/o/acme?run=run1');
    expect(await screen.findByText(/changed since this run was worked out, for Asha Rao, B, C, D, E and 2 more. Recompute it before approving./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    api.set(`GET ${RUN}`, { run: draft, lines: [], stale: ['Asha Rao'] });
    await userEvent.click(screen.getByRole('button', { name: 'Recompute' }));
    expect(await screen.findByText(/worked out, for Asha Rao. Recompute/)).toBeInTheDocument();
    api.set(`GET ${RUN}`, { run: draft, lines: [], stale: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Recompute' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled());
  });

  it('finds salaries by name, code or department, and shows only those with an issue, blocked or on hold', async () => {
    const reviewed = record({ run: 'run1', employeeName: 'Dev Patel', employeeCode: 'EMP-0009', department: 'Design', issues: ['pending-leave'] }, { id: 'l9' });
    mockApi({ ...routes(), [`GET ${RUN}`]: { run: draft, lines: [sparse, noBank, reviewed] } });
    open('/o/acme?run=run1');
    const names = () => screen.queryAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent);
    const show = async (option: string) => {
      await userEvent.click(screen.getByLabelText('Show'));
      await userEvent.click(await screen.findByRole('option', { name: option }));
    };
    expect(await screen.findByText('Design')).toBeInTheDocument();
    await show('With an issue');
    expect(names()).toEqual(['Ravi Kumar', 'Dev PatelEMP-0009']);
    await show('Blocked');
    expect(names()).toEqual(['Ravi Kumar']);
    await show('On hold');
    expect(names()).toEqual(['Asha Rao']);
    await show('Everyone');
    const search = screen.getByLabelText('Search by name, code or department');
    await userEvent.type(search, 'design');
    expect(names()).toEqual(['Dev PatelEMP-0009']);
    await userEvent.type(search, 'ers');
    expect(screen.getByText('No salary matches.')).toBeInTheDocument();
  }, SLOW);
});
