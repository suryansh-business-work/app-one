import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Costs, Growth, Revenue, Testing } from './Dashboards.tsx';
import { API, M, board, emptyPage, show, tile, window2 } from './fixtures.ts';

describe('Revenue', () => {
  it('shows the tiles, a ranked table and the payments', async () => {
    mockApi({
      [`GET ${API}/board/revenue`]: {
        window: window2,
        board: board([tile('revenue-collected', 'Collected', 1500, 1000, 'currency'), tile('revenue-refund-rate', 'Refund rate', 20, 10, 'percent', false)], {
          table: { title: 'Top customers', columns: [['Collected', 'currency'], ['Payments', 'number']], rows: [['Asha', [1000, 1]]] },
        }),
      },
      [`GET ${M}/revenue`]: emptyPage,
    });
    show(<Revenue title="Revenue" />);
    expect(await screen.findByLabelText('Collected')).toHaveTextContent('+50% vs the period before');
    expect(screen.getByLabelText('Refund rate')).toHaveTextContent('+100% vs the period before');
    expect(screen.getByText('Top customers')).toBeInTheDocument();
    expect(screen.getByText('Asha')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Payments' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set target: Collected' })).toBeInTheDocument();
  });
});

describe('Growth', () => {
  it('explains the events it needs when there are no sign-ups', async () => {
    mockApi({ [`GET ${API}/board/growth`]: { window: window2, board: board([tile('growth-signups', 'Sign-ups', 0, 0)]) } });
    show(<Growth title="Growth funnel" />);
    expect(await screen.findByText(/Send a sign_up event/)).toBeInTheDocument();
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
