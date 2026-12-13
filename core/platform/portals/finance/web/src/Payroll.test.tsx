import { dates } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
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
});
