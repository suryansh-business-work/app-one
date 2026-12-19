import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { months, squares, YearOf } from './Activity.tsx';
import { ADMIN, owner } from './fixtures.ts';

const PATH = `GET ${ADMIN}/members/asha%40acme.com/activity`;
const page = () => renderPage(<YearOf email="asha@acme.com" />, { session: owner });

describe('The year of a person', () => {
  it('starts every column on a Monday', () => {
    // 2 December 2026 is a Wednesday.
    const all = squares({ from: '2026-12-02', to: '2026-12-04', days: ['2026-12-03'] });
    expect(all).toEqual([null, null, { day: '2026-12-02', here: false }, { day: '2026-12-03', here: true }, { day: '2026-12-04', here: false }]);
    expect(squares({ from: '2026-12-07', to: '2026-12-07', days: [] })).toHaveLength(1);
  });

  it('counts the days of each month, the newest first', () => {
    expect(months(['2026-10-30', '2026-12-01', '2026-12-02'])).toEqual([{ month: '2026-12', count: 2 }, { month: '2026-10', count: 1 }]);
  });

  it('shows the days, in words and by month too', async () => {
    const api = mockApi({ [PATH]: { from: '2025-12-20', to: '2026-12-19', days: ['2026-11-30', '2026-12-18'] } });
    const { container, unmount } = page();
    expect(await screen.findByText(/^Here on 2 days from/)).toBeInTheDocument();
    expect(container.querySelectorAll('[data-here="true"]')).toHaveLength(2);
    expect(within(screen.getByRole('table', { name: 'Days by month' })).getByText('December 2026')).toBeInTheDocument();
    unmount();
    api.set(PATH, { from: '2025-12-20', to: '2026-12-19', days: ['2026-12-18'] });
    page();
    expect(await screen.findByText(/^Here on 1 day from/)).toBeInTheDocument();
  });

  it('shows an empty year and a failed load', async () => {
    const api = mockApi({ [PATH]: { from: '2025-12-20', to: '2026-12-19', days: [] } });
    const { unmount } = page();
    expect(await screen.findByText('Not here in the last year.')).toBeInTheDocument();
    expect(screen.queryByText('By month')).not.toBeInTheDocument();
    unmount();
    api.set(PATH, { status: 500, body: { error: 'Days are down' } });
    page();
    expect(await screen.findByText('Days are down')).toBeInTheDocument();
  });
});
