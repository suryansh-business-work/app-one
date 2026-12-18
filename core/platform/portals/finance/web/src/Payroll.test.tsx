import { dates } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, byStatus, definition, FIN, M, member } from './fixtures.ts';
import { Payroll } from './Payroll.tsx';

const run = record({ month: '2026-12', status: 'awaiting-release', employees: 12, held: 1, gross: 900000, deductions: 90000, net: 810000, employer: 30000 }, { id: 'r1' });
const page = (session = admin) => renderPage(<Payroll title="Payroll" />, { session, definition });
const routes = (over: Record<string, unknown> = {}) => ({ [`GET ${M('payroll')}`]: byStatus({ 'awaiting-release': [run] }), ...over });

describe('Payroll', () => {
  it('says where runs come from when none waits', async () => {
    mockApi({ [`GET ${M('payroll')}`]: byStatus({}) });
    page();
    expect(await screen.findByText('No payroll run is waiting. Runs appear here when HR approves them.')).toBeInTheDocument();
  });

  it('releases a run on a date within 60 days', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/payroll/r1/release`]: { record: run } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Release' }));
    const dialog = screen.getByRole('dialog');
    const payOn = within(dialog).getByLabelText('Pay on');
    await userEvent.clear(payOn);
    await userEvent.type(payOn, dates.addDays(dates.todayKey(), 61));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Release' }));
    expect(await within(dialog).findByText('Pick a date within 60 days.')).toBeInTheDocument();
    await userEvent.clear(payOn);
    await userEvent.type(payOn, dates.todayKey());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Release' }));
    await screen.findByRole('table', { name: 'Awaiting release' });
    expect(api.to(`POST ${FIN}/payroll/r1/release`)[0]?.body).toEqual({ payOn: dates.todayKey(), note: '', today: dates.todayKey() });
  });

  it('opens a run from the list, also one being paid', async () => {
    const going = record({ month: '2026-11', status: 'released', payOn: '2026-11-30', employees: 2, net: 10 }, { id: 'r5' });
    const zero = { count: 0, net: 0 };
    const detail = (r: typeof run) => ({ run: r, salaries: [], totals: { waiting: zero, processing: zero, paid: zero, failed: zero, held: zero }, money: true });
    const api = mockApi({
      [`GET ${M('payroll')}`]: byStatus({ 'awaiting-release': [run], released: [going] }), [`GET ${FIN}/payroll/r1`]: detail(run), [`GET ${FIN}/payroll/r5`]: detail(going),
      [`POST ${FIN}/payroll/r5/paid`]: { record: going },
    });
    page();
    await userEvent.click(within(await screen.findByRole('table', { name: 'Awaiting release' })).getByRole('button', { name: 'Salaries' }));
    const first = await screen.findByRole('dialog', { name: 'Payroll for 2026-12' });
    await userEvent.click(within(first).getByRole('button', { name: 'Release' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Release payroll for 2026-12' })).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Payroll for 2026-12' })).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(await screen.findByRole('table', { name: 'Released, to pay' })).getByRole('button', { name: 'Salaries' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark the whole run paid' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark payroll for 2026-11 paid' });
    await userEvent.type(within(dialog).getByLabelText('Bank reference (UTR)'), 'UTR-5');
    const before = api.to(`GET ${M('payroll')}`).length;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
    await waitFor(() => expect(api.to(`GET ${M('payroll')}`).length).toBeGreaterThan(before));
  }, 30_000);

  it('sends a run back only with what to fix', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/payroll/r1/return`]: { record: run } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Send back' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(await within(dialog).findByText('Tell HR what to fix.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What HR should fix'), 'Two held salaries are wrong');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    await screen.findByRole('table', { name: 'Awaiting release' });
    expect(api.to(`POST ${FIN}/payroll/r1/return`)[0]?.body).toEqual({ note: 'Two held salaries are wrong' });
  });

  it('shows members the runs without the actions', async () => {
    mockApi(routes());
    page(member);
    const table = await screen.findByRole('table', { name: 'Awaiting release' });
    expect(within(table).getByText('2026-12')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
  });

  it('shows a load error with a retry', async () => {
    mockApi({ [`GET ${M('payroll')}`]: { status: 500, body: { error: 'Database unavailable' } } });
    page();
    expect((await screen.findAllByText('Database unavailable')).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Try again' }).length).toBeGreaterThan(0);
  });

  it('starts on a planned pay date still ahead, shows a run with no counts, and Cancel closes', async () => {
    const later = dates.addDays(dates.todayKey(), 5);
    const bare = record({ month: '2027-01', status: 'awaiting-release', payOn: later, net: 0 }, { id: 'r2' });
    const api = mockApi({ [`GET ${M('payroll')}`]: byStatus({ 'awaiting-release': [bare] }) });
    page();
    const table = await screen.findByRole('table', { name: 'Awaiting release' });
    const row = within(table).getByText('2027-01').closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent('—');
    expect(cells[2]).toHaveTextContent('0');
    await userEvent.click(within(row).getByRole('button', { name: 'Release' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/for 0 people\.$/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Pay on')).toHaveValue(later);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
