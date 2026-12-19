import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Costs, Growth, Revenue, Testing, WorkingTime } from './Dashboards.tsx';
import { API, M, board, emptyPage, member, show, tile, window2 } from './fixtures.ts';

vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

describe('Revenue', () => {
  it('shows the tiles, a ranked table and the payments', async () => {
    mockApi({
      [`GET ${API}/board/revenue`]: {
        window: window2,
        board: board([tile('revenue-collected', 'Collected', 1500, 1000, 'currency'), tile('revenue-refund-rate', 'Refund rate', 20, 10, 'percent', false)], {
          table: { title: 'Top customers', columns: [['Collected', 'currency'], ['Payments', 'number']], rows: [['Asha', [1000, 1]]] },
          trends: [{ key: 'daily', title: 'Day by day', format: 'currency', buckets: window2.buckets, series: [{ key: 'in', label: 'Collected', values: [500, 1000] }] }],
          breakdowns: [{ key: 'method', title: 'By method', format: 'currency', slices: [{ key: 'upi', label: 'UPI', value: 1500 }] }],
        }),
      },
      [`GET ${API}/notes`]: { window: window2, notes: [{ id: 'n1', text: 'New prices', date: '2026-12-01', details: '' }] },
      [`GET ${M}/revenue`]: emptyPage,
    });
    show(<Revenue title="Revenue" />);
    expect(await screen.findByLabelText('Collected')).toHaveTextContent('+50% vs the period before');
    expect(screen.getByLabelText('Refund rate')).toHaveTextContent('+100% vs the period before');
    expect(screen.getByText('Top customers')).toBeInTheDocument();
    expect(screen.getByText('Asha')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Payments' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set target: Collected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Behind it: Collected' })).toBeInTheDocument();
    for (const frame of ['Day by day', 'By method']) expect(screen.getByRole('button', { name: `${frame} options` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Customise' })).toBeInTheDocument();
    expect(await screen.findByText(/New prices/)).toBeInTheDocument();
  });
});

describe('Growth', () => {
  it('explains the events it needs when there are no sign-ups', async () => {
    mockApi({ [`GET ${API}/board/growth`]: { window: window2, board: board([tile('growth-signups', 'Sign-ups', 0, 0)]) } });
    show(<Growth title="Growth funnel" />);
    expect(await screen.findByText(/Send a sign_up event/)).toBeInTheDocument();
  });
});

describe('WorkingTime', () => {
  it('shows the hours of the team, and what is not known as a dash', async () => {
    mockApi({ [`GET ${API}/board/tracker`]: { window: window2, board: board([tile('tracker-hours', 'Hours worked', 12, null), tile('tracker-target', 'Of the target worked', null, null, 'percent')]) }, [`GET ${API}/notes`]: { window: window2, notes: [] } });
    show(<WorkingTime title="Working time" />);
    expect(await screen.findByLabelText('Hours worked')).toHaveTextContent('12');
    expect(screen.getByLabelText('Of the target worked')).not.toHaveTextContent('0');
  });

  it('is for owners and admins', () => {
    mockApi({});
    show(<WorkingTime title="Working time" />, member);
    expect(screen.getByText(/for the organization’s owners and admins/)).toBeInTheDocument();
  });
});

describe('Costs', () => {
  it('shows the error and the provider costs', async () => {
    mockApi({ [`GET ${API}/board/costs`]: { status: 500, body: { error: 'Something went wrong' } }, [`GET ${M}/costs`]: emptyPage });
    show(<Costs title="Costs" />);
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Provider costs' })).toBeInTheDocument();
  });
});

describe('Testing', () => {
  it('reads one suite at a time', async () => {
    const api = mockApi({
      [`GET ${API}/board/testing`]: { window: window2, board: board([tile('testing-coverage', 'Line coverage', 81.5, null, 'percent')]) },
      [`GET ${M}/test-runs`]: emptyPage,
    });
    show(<Testing title="Testing" />);
    expect(await screen.findByLabelText('Line coverage')).toHaveTextContent('81.5%');
    expect(api.calls.find((c) => c.path.endsWith('/board/testing'))?.query.has('suite')).toBe(false);
    await userEvent.click(screen.getByRole('tab', { name: 'Stress' }));
    expect(api.to(`GET ${API}/board/testing`).at(-1)?.query.get('suite')).toBe('stress');
  });
});
