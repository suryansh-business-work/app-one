import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ExpenseDashboard } from './ExpenseDashboard.tsx';
import { admin, definition, FIN, member, settingsAnswer } from './fixtures.ts';
import { RoundOffs } from './RoundOffs.tsx';
import { formatMetric, Startup } from './Startup.tsx';

const metrics = {
  total_revenue: { value: 2000, deltaPct: 33.33, series: [{ label: 'Dec 26', value: 2000 }] },
  mrr: { value: 2000 }, arr: { value: 24000 }, runway_months: { value: 0 }, break_even_status: { value: 1 }, profit_margin_pct: { value: 12.5 },
  total_expenses: { value: 700, series: [{ label: 'Dec 26', value: 700 }] },
};
const startup = { from: '2026-12-01', to: '2026-12-12', metrics, settings: { cashInBank: 0, fixedExpensesMonthly: 0, adSpend: 0, manual: { nps: 42 } } };

describe('Startup', () => {
  it('formats each kind of figure', () => {
    expect(formatMetric({ value: 12.5 }, 'pct')).toBe('12.5%');
    expect(formatMetric({ value: 0 }, 'months')).toBe('No burn');
    expect(formatMetric({ value: 7.5 }, 'months')).toBe('7.5 months');
    expect(formatMetric({ value: 0 }, 'status')).toBe('Below');
    expect(formatMetric(undefined, 'number')).toBe('0');
  });

  it('shows the metrics with their change, and the figures entered by hand', async () => {
    const api = mockApi({ [`GET ${FIN}/startup`]: startup, [`GET ${FIN}/settings`]: settingsAnswer() });
    renderPage(<Startup title="Startup dashboard" />, { session: admin, definition });
    expect(await screen.findByText('+33.33% on the previous period')).toBeInTheDocument();
    expect(screen.getByText('No burn')).toBeInTheDocument();
    expect(screen.getByText('nps: 42')).toBeInTheDocument();
    expect(api.to(`GET ${FIN}/startup`)[0]?.query.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it('checks the hand-entered figures', async () => {
    const api = mockApi({ [`GET ${FIN}/startup`]: startup, [`GET ${FIN}/settings`]: settingsAnswer(), [`PUT ${FIN}/settings`]: settingsAnswer() });
    renderPage(<Startup title="Startup dashboard" />, { session: admin, definition });
    await userEvent.type(await screen.findByLabelText('Other figures (JSON)'), 'not json');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Use a JSON object of numbers, like {"nps": 42}.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/settings`)).toHaveLength(0);
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${FIN}/startup`]: { status: 403, body: { error: 'You are not a member of this organization.' } }, [`GET ${FIN}/settings`]: settingsAnswer() });
    renderPage(<Startup title="Startup dashboard" />, { session: member, definition });
    expect(await screen.findByText('You are not a member of this organization.')).toBeInTheDocument();
  });
});

describe('ExpenseDashboard', () => {
  it('names the breakdowns with the option labels', async () => {
    mockApi({
      [`GET ${FIN}/ledger/dashboard`]: {
        summary: { count: 2, gross: 1500, refunds: 100, net: 1400, byCategory: [] },
        dashboard: {
          count: 2, total: 1500, byStatus: { pending: { count: 1, total: 1000 }, partial: { count: 1, total: 500 } }, totalCompensation: 200,
          pendingCompensation: 1300, currentMonth: 1500, previousMonth: 800, byCategory: [{ key: 'TRANSPORT', total: 1000, count: 1 }],
          byRelatedType: [{ key: 'UNSPECIFIED', total: 1500, count: 2 }], byCompensationMethod: [],
        },
      },
      [`GET ${FIN}/expense-options`]: { category: [{ kind: 'category', key: 'TRANSPORT', label: 'Transport', active: true, sortOrder: 1, id: null, builtIn: true }] },
    });
    renderPage(<ExpenseDashboard title="Expense dashboard" />, { session: admin, definition });
    expect(await screen.findByText('Transport')).toBeInTheDocument();
    expect(screen.getByText('Not set')).toBeInTheDocument();
    expect(screen.getByText('Still owed back')).toBeInTheDocument();
    expect(screen.getAllByText('Nothing in this period.')).toHaveLength(1);
  });
});

describe('RoundOffs', () => {
  it('lists the round-offs and their total', async () => {
    mockApi({ [`GET ${FIN}/round-offs`]: { count: 1, total: 0.4, rows: [{ id: 'p1', day: '2026-12-02', reference: 'PAY-1', customer: 'Kiran', total: 1180, roundOff: 0.4 }] } });
    renderPage(<RoundOffs title="Round-offs" />, { session: admin, definition });
    expect(await screen.findByText('PAY-1')).toBeInTheDocument();
    expect(screen.getByText('Payments rounded')).toBeInTheDocument();
  });

  it('says when nothing was rounded', async () => {
    mockApi({ [`GET ${FIN}/round-offs`]: { count: 0, total: 0, rows: [] } });
    renderPage(<RoundOffs title="Round-offs" />, { session: admin, definition });
    expect(await screen.findByText('No payment was rounded in this period.')).toBeInTheDocument();
  });
});
