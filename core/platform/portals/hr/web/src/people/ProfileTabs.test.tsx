/** The profile's tabs with fuller and emptier records than Profile.test.tsx: every value shown or left blank. */
import { dates, formatDate, formatDateTime, formatMoney } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Balance, Profile as ProfileData, Rec } from '../api.ts';
import { HR, M, admin, asha, details, page, settings } from '../fixtures.ts';
import { Profile } from './Profile.tsx';

const PROFILE = `${HR}/employees/e1/profile`;
const base = (employee: Rec = asha, patch: Partial<ProfileData> = {}): ProfileData => ({
  employee, history: [], compensation: [], current: null, balances: null, adjustments: [], leave: [], targets: [], lines: [],
  manager: null, reports: [], seats: [], details, ...patch,
});
const routes = (p: ProfileData) => ({ [`GET ${PROFILE}`]: p, [`GET ${HR}/settings`]: { settings }, [`GET ${M('employees')}`]: page([asha]) });
const open = (canAct = true) => renderPage(<Profile org="acme" id="e1" canAct={canAct} onBack={() => undefined} />, admin);
/** The value shown next to a label in a key-value list. */
const valueOf = (term: string) => screen.getByText(term, { selector: 'dt' }).nextElementSibling?.textContent;
const tab = async (name: string) => userEvent.click(await screen.findByRole('tab', { name }));

describe('Employee profile tabs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows personal details, direct reports and an exit the person may come back from', async () => {
    const leaving = record({
      ...asha.values, status: 'on-notice', dateOfBirth: '1995-04-10', exitDate: '2026-12-31', resignationDate: '2026-12-01',
      exitType: 'resignation', exitReason: 'Moving city', eligibleForRehire: true,
    }, { id: 'e1' });
    mockApi(routes(base(leaving, { reports: [{ id: 'e2', name: 'Ravi Kumar', jobTitle: 'Sales lead' }, { id: 'e3', name: 'Meera Shah', jobTitle: null }] })));
    open();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('Sales lead')).toBeInTheDocument();
    expect(screen.getByText('Meera Shah')).toBeInTheDocument();
    expect(valueOf('Date of birth')).toBe(formatDate('1995-04-10'));
    expect(valueOf('Resignation date')).toBe(formatDate('2026-12-01'));
    expect(valueOf('Exit type')).toBe('Resignation');
    expect(valueOf('Reason')).toBe('Moving city');
    expect(valueOf('Eligible for rehire')).toBe('Yes');
  });

  it('shows every personal detail and links to their seat on the org chart', async () => {
    const full = record({ ...asha.values, gender: 'female', permanentAddress: '12 Lake Road', emergencyContact: 'Anil Rao (father), 9876543210' }, { id: 'e1' });
    mockApi(routes(base(full, { seats: [{ id: 's1', title: 'Head of sales', structure: { id: 't1', name: 'Sales team' } }] })));
    open();
    expect(await screen.findByText('Sales team')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Head of sales' })).toHaveAttribute('href', '/o/acme/org-chart?structure=t1&seat=s1');
    expect(valueOf('Gender')).toBe('Female');
    expect(valueOf('Permanent address')).toBe('12 Lake Road');
    expect(valueOf('Emergency contact')).toBe('Anil Rao (father), 9876543210');
  });

  it('says No when the person may not be rehired, and leaves an unknown resignation date blank', async () => {
    const left = record({ ...asha.values, status: 'exited', exitDate: '2026-06-30', exitType: 'termination', eligibleForRehire: false }, { id: 'e1' });
    mockApi(routes(base(left)));
    open();
    expect(await screen.findByText('Exit')).toBeInTheDocument();
    expect(valueOf('Eligible for rehire')).toBe('No');
    expect(valueOf('Resignation date')).toBe('—');
  });

  it('shows the job with no manager, the probation end and no notice period', async () => {
    const onProbation = record({ ...asha.values, probationEndDate: '2025-07-06', noticePeriodDays: null }, { id: 'e1' });
    mockApi(routes(base(onProbation)));
    open();
    await tab('Job');
    expect(valueOf('Reports to')).toBe('—');
    expect(valueOf('Probation ends')).toBe(formatDate('2025-07-06'));
    expect(valueOf('Notice period (days)')).toBe('—');
  });

  it('says when no pay is recorded and lists the salaries paid, held or not', async () => {
    const paid = record({ employee: 'e1', month: '2026-10', net: 52000, held: false }, { id: 'l1' });
    const held = record({ employee: 'e1', month: '2026-11', net: 52000, held: true }, { id: 'l2' });
    mockApi(routes(base(asha, { lines: [paid, held] })));
    open();
    await tab('Pay');
    expect(screen.getAllByText('No pay recorded yet.')).toHaveLength(2);
    expect(screen.getByText('Salaries paid')).toBeInTheDocument();
    expect(screen.getByText(`Net ${formatMoney(52000)}`)).toBeInTheDocument();
    expect(screen.getByText(`Net ${formatMoney(52000)} · On hold`)).toBeInTheDocument();
  });

  it('marks target-linked pay lines and keeps a revision when the withdrawal is not confirmed', async () => {
    const next = `${Number(dates.todayKey().slice(0, 4)) + 1}-01-01`;
    const upcoming = record({
      employee: 'e1', effectiveFrom: next, reason: 'revision',
      lines: JSON.stringify([{ label: 'Incentive', kind: 'earning', amount: 5000, targetLinked: true }]),
    }, { id: 'c2' });
    const api = mockApi(routes(base(asha, { compensation: [upcoming] })));
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    open();
    await tab('Pay');
    expect(screen.getByText(`Incentive · Earning · ${formatMoney(5000)} · Target-linked`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(api.to(`DELETE ${HR}/compensation/c2`)).toHaveLength(0);
  });

  it('shows why a withdrawal failed', async () => {
    const next = `${Number(dates.todayKey().slice(0, 4)) + 1}-01-01`;
    const upcoming = record({ employee: 'e1', effectiveFrom: next, reason: 'revision', lines: '' }, { id: 'c2' });
    mockApi({ ...routes(base(asha, { compensation: [upcoming] })), [`DELETE ${HR}/compensation/c2`]: { status: 409, body: { error: 'This revision is already in a payroll run.' } } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    open();
    await tab('Pay');
    await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('This revision is already in a payroll run.')).toBeInTheDocument();
  });

  it('hides the withdraw action from someone who cannot act', async () => {
    const next = `${Number(dates.todayKey().slice(0, 4)) + 1}-01-01`;
    const upcoming = record({ employee: 'e1', effectiveFrom: next, reason: 'revision', lines: '[]' }, { id: 'c2' });
    mockApi(routes(base(asha, { compensation: [upcoming] })));
    open(false);
    await tab('Pay');
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Actions for Asha Rao')).not.toBeInTheDocument();
  });

  it('shows an empty leave tab when there are no balances, adjustments or requests', async () => {
    mockApi(routes(base()));
    open();
    await tab('Leave');
    expect(screen.getByText('Leave balances')).toBeInTheDocument();
    expect(screen.getByText('No leave types to show.')).toBeInTheDocument();
    expect(screen.getByText('No adjustments this year.')).toBeInTheDocument();
    expect(screen.getByText('No leave has been asked for yet.')).toBeInTheDocument();
  });

  it('lists balances, adjustments in both directions and leave requests', async () => {
    const balances: Balance[] = [
      { code: 'casual', name: 'Casual', paid: true, granted: 12, carried: 2, adjusted: 1, taken: 3, pending: 1, available: 10, closing: 11 },
      { code: 'unpaid', name: 'Unpaid', paid: false, granted: 0, carried: 0, adjusted: 0, taken: 2, pending: 0, available: null, closing: 0 },
    ];
    const one = record({ employee: 'e1', leaveType: 'casual', days: 1, note: 'Worked a holiday' }, { id: 'a1' });
    const minus = record({ employee: 'e1', leaveType: 'sick', days: -2, note: 'Correction' }, { id: 'a2' });
    const none = record({ employee: 'e1', leaveType: 'earned', note: 'Nothing' }, { id: 'a3' });
    const asked = record({ employee: 'e1', leaveType: 'casual', status: 'approved', startDate: '2026-12-01', endDate: '2026-12-02', days: 2 }, { id: 'r1' });
    const noDays = record({ employee: 'e1', leaveType: 'sick', status: 'pending', startDate: '2026-12-10', endDate: '2026-12-10' }, { id: 'r2' });
    mockApi(routes(base(asha, { balances: { year: 2026, from: '2026-01-01', to: '2026-12-31', balances }, adjustments: [one, minus, none], leave: [asked, noDays] })));
    open();
    await tab('Leave');
    expect(screen.getByText(`Leave balances ${formatDate('2026-01-01')} to ${formatDate('2026-12-31')}`)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Leave balances' });
    expect(within(table).getByText('Casual')).toBeInTheDocument();
    expect(within(table).getByText('Unpaid (unpaid)')).toBeInTheDocument();
    expect(within(table).getByText('—')).toBeInTheDocument();
    expect(screen.getByText('1 day of Casual added')).toBeInTheDocument();
    expect(screen.getByText('2 days of Sick taken away')).toBeInTheDocument();
    expect(screen.getByText('0 days of Earned taken away')).toBeInTheDocument();
    expect(screen.getByText(`Worked a holiday (asha@acme.com, ${formatDateTime('2026-12-01T10:00:00Z')})`)).toBeInTheDocument();
    expect(screen.getByText('Casual · 2 days')).toBeInTheDocument();
    expect(screen.getByText('Sick · days')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(within(table).getByText('Waiting')).toBeInTheDocument();
    expect(screen.getAllByText('Waiting')).toHaveLength(2);
  });

  it('says when there are no targets, and shows reviewed, commented and bare ones', async () => {
    const reviewed = record({ title: 'Close 10 deals', month: '2026-10', status: 'reviewed', completionPercent: 80 }, { id: 't1' });
    const commented = record({ title: 'Ship the app', month: '2026-11', status: 'submitted', selfComment: 'Done early' }, { id: 't2' });
    const bare = record({ title: 'Hire two', month: '2026-12', status: 'open' }, { id: 't3' });
    mockApi(routes(base()));
    const { unmount } = open();
    await tab('Targets');
    expect(screen.getByText('No monthly targets yet.')).toBeInTheDocument();
    unmount();
    mockApi(routes(base(asha, { targets: [reviewed, commented, bare] })));
    open();
    await tab('Targets');
    expect(screen.getByText(`Close 10 deals · ${dates.formatMonth('2026-10')}`)).toBeInTheDocument();
    expect(screen.getByText('Reviewed at 80%')).toBeInTheDocument();
    expect(screen.getByText('Done early')).toBeInTheDocument();
    expect(screen.getByText(`Hire two · ${dates.formatMonth('2026-12')}`)).toBeInTheDocument();
    expect(screen.getByText('open')).toBeInTheDocument();
  });

  it('shows each change in the history with its summary, date, reason and details', async () => {
    const hired = record({ kind: 'hired', summary: 'Hired' }, { id: 'h1' });
    const changed = record({
      kind: 'job-changed', summary: 'Promoted to lead', effectiveDate: '2026-11-01', reason: 'Strong year',
      details: JSON.stringify([
        { field: 'jobTitle', label: 'Job title', from: 'Engineer', to: 'Lead' },
        { field: 'department', label: 'Department', from: null, to: '' },
        { field: 'noticePeriodDays', label: 'Notice', to: 60 },
        { field: 'tags', label: 'Tags', from: ['a'], to: { b: 1 } },
      ]),
    }, { id: 'h2' });
    mockApi(routes(base(asha, { history: [hired, changed] })));
    open();
    await tab('History');
    const list = screen.getByRole('list', { name: 'History' });
    expect(within(list).getByText('Hired')).toBeInTheDocument();
    expect(within(list).getByText('Job changed — Promoted to lead')).toBeInTheDocument();
    expect(within(list).getByText(/Effective/)).toHaveTextContent(`Effective ${formatDate('2026-11-01')}`);
    expect(within(list).getByText(/Strong year/)).toBeInTheDocument();
    expect(within(list).getByText('Job title: Engineer → Lead')).toBeInTheDocument();
    expect(within(list).getByText('Department: Not set → Not set')).toBeInTheDocument();
    expect(within(list).getByText('Notice: Not set → 60')).toBeInTheDocument();
    expect(within(list).getByText('Tags: ["a"] → {"b":1}')).toBeInTheDocument();
  });

  it('adjusts leave for this year when no balances are loaded, and closes a dialog without saving', async () => {
    const api = mockApi(routes(base()));
    open();
    await userEvent.click(within(await screen.findByLabelText('Actions for Asha Rao')).getByRole('button', { name: 'Adjust leave' }));
    expect(within(screen.getByRole('dialog')).getByText(`Adjust a leave balance for ${dates.todayKey().slice(0, 4)}`)).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${HR}/leave/adjustments`)).toHaveLength(0);
  });
});
