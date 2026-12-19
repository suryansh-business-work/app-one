import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { TimeSpentAnswer } from './api.ts';
import { API, eventList, profile, show, window2 } from './fixtures.ts';
import { TimeSpent } from './TimeSpent.tsx';

// jsdom has no canvas for a chart to draw itself again on; its figures are tested through the table beside it.
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

const answer: TimeSpentAnswer = {
  window: window2,
  timeSpent: {
    totalTimeMs: 3_600_000, sessions: 6, activeUsers: 2, activeUserDays: 3, avgPerUserMs: 1_800_000, avgDailyPerUserMs: 1_200_000, avgMonthlyPerUserMs: null,
    avgSessionMs: 600_000, avgDaysActive: 1.5, buckets: window2.buckets, totalSeries: [1_800_000, 1_800_000], avgDailySeries: [900_000, 900_000],
    dailyBands: [{ key: 'under-1m', count: 0 }, { key: '15m-30m', count: 3 }], platforms: [{ key: 'ios', timeMs: 3_600_000 }],
    users: [{ actor: 'u-1', totalTimeMs: 2_400_000, activeDays: 2, sessions: 4, avgDailyMs: 1_200_000, avgMonthlyMs: 2_400_000, avgSessionMs: 600_000, lastSeenAt: 0 }],
  },
};

describe('TimeSpent', () => {
  it('shows the totals, averages and the people who spent the most', async () => {
    mockApi({ [`GET ${API}/time-spent`]: answer });
    show(<TimeSpent title="Time spent" />);
    expect(await screen.findByText('1 h')).toBeInTheDocument();
    expect(screen.getByText('6 sessions')).toBeInTheDocument();
    expect(screen.getByText('Active 1.5 days on average')).toBeInTheDocument();
    expect(screen.getByText('u-1')).toBeInTheDocument();
    expect(screen.getAllByText('40 min')).toHaveLength(2);
  });

  it('opens a person', async () => {
    mockApi({ [`GET ${API}/time-spent`]: answer, [`GET ${API}/users/u-1`]: profile, [`GET ${API}/event-list`]: eventList([]) });
    show(<TimeSpent title="Time spent" />);
    await userEvent.click(await screen.findByRole('cell', { name: 'u-1' }));
    const dialog = await screen.findByRole('dialog', { name: 'u-1' });
    expect(await within(dialog).findByText('Email · newsletter')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says when there are no sessions', async () => {
    mockApi({ [`GET ${API}/time-spent`]: { ...answer, timeSpent: { ...answer.timeSpent, sessions: 0 } } });
    show(<TimeSpent title="Time spent" />);
    expect(await screen.findByText('No sessions in this period.')).toBeInTheDocument();
  });

  it('leaves out the days-active hint without a figure, and names unknown bands and platforms as sent', async () => {
    mockApi({ [`GET ${API}/time-spent`]: { ...answer, timeSpent: { ...answer.timeSpent, avgDaysActive: null, dailyBands: [{ key: 'over-2h', count: 2 }], platforms: [{ key: '', timeMs: 60_000 }] } } });
    show(<TimeSpent title="Time spent" />);
    expect(await screen.findByText('1 h')).toBeInTheDocument();
    expect(screen.queryByText(/days on average/)).not.toBeInTheDocument();
    const bands = screen.getByRole('heading', { name: 'People by daily time' }).closest<HTMLElement>('.MuiCard-root')!;
    await userEvent.click(within(bands).getByRole('button', { name: 'Table' }));
    expect(within(bands).getByRole('cell', { name: 'over-2h' })).toBeInTheDocument();
    const platforms = screen.getByRole('heading', { name: 'Time by platform (minutes)' }).closest<HTMLElement>('.MuiCard-root')!;
    await userEvent.click(within(platforms).getByRole('button', { name: 'Table' }));
    expect(within(platforms).getByRole('cell', { name: 'Not given' })).toBeInTheDocument();
  });
});
