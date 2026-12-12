import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TimeSpentAnswer } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { TimeSpent } from './TimeSpent.tsx';

const answer: TimeSpentAnswer = {
  window: window2,
  timeSpent: {
    totalTimeMs: 3_600_000, sessions: 6, activeUsers: 2, activeUserDays: 3, avgPerUserMs: 1_800_000, avgDailyPerUserMs: 1_200_000, avgMonthlyPerUserMs: null,
    avgSessionMs: 600_000, avgDaysActive: 1.5, buckets: window2.buckets, totalSeries: [1_800_000, 1_800_000], avgDailySeries: [900_000, 900_000],
    dailyBands: [{ key: 'under-1m', count: 0 }, { key: '15m-30m', count: 3 }], platforms: [{ key: 'ios', timeMs: 3_600_000 }],
    users: [{ actor: 'u-1', totalTimeMs: 2_400_000, activeDays: 2, sessions: 4, avgDailyMs: 1_200_000, avgSessionMs: 600_000, lastSeenAt: 0 }],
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
    expect(screen.getByText('40 min')).toBeInTheDocument();
  });

  it('says when there are no sessions', async () => {
    mockApi({ [`GET ${API}/time-spent`]: { ...answer, timeSpent: { ...answer.timeSpent, sessions: 0 } } });
    show(<TimeSpent title="Time spent" />);
    expect(await screen.findByText('No sessions in this period.')).toBeInTheDocument();
  });
});
