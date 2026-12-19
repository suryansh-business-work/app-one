import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { member, ME } from './fixtures.ts';
import { Payslips } from './Payslips.tsx';

const slip = record({
  month: '2026-11', employee: 'asha@acme.com', employeeName: 'Asha Rao', employeeCode: 'EMP-0042', payOn: '2026-11-30',
  daysInMonth: 30, payableDays: 28.5, lopDays: 1.5, gross: 38000, deductions: 1800, net: 36200,
  breakdown: JSON.stringify([
    { label: 'Basic', kind: 'earning', amount: 28500 },
    { label: 'Incentive', kind: 'earning', amount: 9500, targetLinked: true, percent: 100 },
    { label: 'PF', kind: 'deduction', amount: 1800 },
  ]),
  adjustments: JSON.stringify([{ label: 'Travel', kind: 'earning', amount: 500, note: 'Client visit' }]),
}, { id: 's1' });
const page = () => renderPage(<Payslips title="Payslips" />, { session: member });

describe('Payslips', () => {
  it('says so before the first one', async () => {
    mockApi({ [`GET ${ME}/records/payslips`]: { items: [] } });
    page();
    expect(await screen.findByText(/No payslips yet/)).toBeInTheDocument();
  });

  it('lists them and opens one in full, ready to print', async () => {
    mockApi({ [`GET ${ME}/records/payslips`]: { items: [slip] }, [`GET ${ME}/payslips/s1/pdf`]: { status: 422, body: { error: 'No PDF of this one' } } });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'View' }));
    expect(screen.getByRole('heading', { name: /Payslip/ })).toBeInTheDocument();
    expect(screen.getByText('Basic')).toBeInTheDocument();
    expect(screen.getByText('Incentive (100% of target)')).toBeInTheDocument();
    expect(screen.getByText('PF')).toBeInTheDocument();
    expect(screen.getByText('Travel (added)')).toBeInTheDocument();
    expect(screen.getByText('Client visit')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('No PDF of this one')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'All payslips' }));
    expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
  });

  it('shows the payment: its state, when it was made and the bank reference', async () => {
    const paidAt = '2026-11-30T09:00:00Z';
    const paid = record({ ...slip.values, payStatus: 'paid', paidAt, payReference: 'UTR-7' }, { id: 's4' });
    const failed = record({ ...slip.values, month: '2026-10', payStatus: 'failed' }, { id: 's5' });
    mockApi({ [`GET ${ME}/records/payslips`]: { items: [paid, failed] } });
    page();
    expect(await screen.findByText('Payment failed')).toBeInTheDocument();
    await userEvent.click(within(screen.getByText('Paid').closest('tr')!).getByRole('button', { name: 'View' }));
    expect(screen.getByText(formatDateTime(paidAt))).toBeInTheDocument();
    expect(screen.getByText('UTR-7')).toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    const api = mockApi({ [`GET ${ME}/records/payslips`]: { status: 500, body: { error: 'The server is down.' } } });
    page();
    expect(await screen.findByText('The server is down.')).toBeInTheDocument();
    api.set(`GET ${ME}/records/payslips`, { items: [slip] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'View' })).toBeInTheDocument();
  });

  it('shows a deduction adjustment as taken off', async () => {
    const withDeduction = record({ ...slip.values, adjustments: JSON.stringify([{ label: 'Advance', kind: 'deduction', amount: 1000 }]) }, { id: 's3' });
    mockApi({ [`GET ${ME}/records/payslips`]: { items: [withDeduction] } });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'View' }));
    expect(screen.getByText('Advance (taken off)')).toBeInTheDocument();
    expect(screen.queryByText(/HR sent no line-by-line breakdown/)).not.toBeInTheDocument();
  });

  it('shows dashes for what HR left out, and says when there is no breakdown', async () => {
    const bare = record({ month: '2026-10', employee: 'asha@acme.com', gross: 30000, deductions: 0, net: 30000 }, { id: 's2' });
    mockApi({ [`GET ${ME}/records/payslips`]: { items: [bare] } });
    page();
    const row = (await screen.findByRole('button', { name: 'View' })).closest('tr')!;
    expect(within(row).getAllByText('—')).toHaveLength(3);
    await userEvent.click(within(row).getByRole('button', { name: 'View' }));
    expect(screen.getByText('HR sent no line-by-line breakdown for this month.')).toBeInTheDocument();
    expect(screen.queryByText('Earnings')).not.toBeInTheDocument();
    expect(screen.queryByText('Adjustments')).not.toBeInTheDocument();
  });
});
