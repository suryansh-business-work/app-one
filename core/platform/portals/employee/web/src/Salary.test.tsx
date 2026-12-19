import { formatDate, formatMoney } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { definition, member, ME } from './fixtures.ts';
import { Salary } from './Salary.tsx';

const structure = (id: string, effectiveFrom: string, grossMonthly: number, more: object = {}) => record({ title: id, effectiveFrom, grossMonthly, ...more }, { id });
const now = structure('c2', '2026-04-01', 50_000, {
  reason: 'promotion', currency: 'USD', netMonthly: 45_000, annualCtc: 620_000,
  lines: JSON.stringify([
    { label: 'Basic', kind: 'earning', amount: 30_000 },
    { label: 'Incentive', kind: 'earning', amount: 20_000, targetLinked: true },
    { label: 'Provident fund', kind: 'employer', amount: 1_800 },
  ]),
});
const page = () => renderPage(<Salary title="Salary" />, { definition, session: member });

describe('Salary', () => {
  it('shows the structure of now with its lines, the next one and those before', async () => {
    mockApi({ [`GET ${ME}/pay`]: { current: now, next: structure('c3', '2027-04-01', 60_000), past: [structure('c1', '2025-04-01', 40_000)] } });
    page();
    expect(await screen.findByText(`Now · From ${formatDate('2026-04-01')}`)).toBeInTheDocument();
    expect(screen.getByText(`Next · From ${formatDate('2027-04-01')}`)).toBeInTheDocument();
    expect(screen.getByText(`Before · From ${formatDate('2025-04-01')}`)).toBeInTheDocument();
    expect(screen.getByText(formatMoney(50_000, 'USD'))).toBeInTheDocument();
    expect(screen.getByText(formatMoney(60_000))).toBeInTheDocument();
    expect(screen.getByText('Promotion')).toBeInTheDocument();
    expect(screen.getByText('Incentive (depends on targets)')).toBeInTheDocument();
    expect(screen.getByText('Basic')).toBeInTheDocument();
    expect(screen.getByText(formatMoney(1_800, 'USD'))).toBeInTheDocument();
  });

  it('says when HR has not set one, also after a failed load', async () => {
    const api = mockApi({ [`GET ${ME}/pay`]: { status: 500, body: { error: 'The server is down.' } } });
    page();
    expect(await screen.findByText('The server is down.')).toBeInTheDocument();
    api.set(`GET ${ME}/pay`, { current: null, next: null, past: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('HR has not set your salary yet.')).toBeInTheDocument();
  });

  it('shows a first salary that starts later, without a currency of its own', async () => {
    mockApi({ [`GET ${ME}/pay`]: { current: structure('c4', '2026-01-01', 10, { lines: '[{"label":"Basic","kind":"earning","amount":10}]' }), next: null, past: [] } });
    page();
    expect(await screen.findAllByText(formatMoney(10))).toHaveLength(2);
  });
});
