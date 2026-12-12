import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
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
    mockApi({ [`GET ${ME}/records/payslips`]: { items: [slip] } });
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
    await userEvent.click(screen.getByRole('button', { name: 'All payslips' }));
    expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
  });
});
