import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ProfileAnswer, UsersAnswer } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { Users } from './Users.tsx';

const users: UsersAnswer = {
  window: window2,
  total: 1,
  users: [{ actor: 'u-1', signedIn: true, events: 5, sessions: 1, firstSeenAt: '2026-12-01T10:00:00Z', lastSeenAt: '2026-12-02T10:00:00Z', lastPlatform: 'web' }],
  truncated: false,
};
const profile: ProfileAnswer = {
  actor: 'u-1',
  signedIn: true,
  appTime: { todayMs: 0, thisMonthMs: 600_000, lifetimeMs: 600_000, lifetimeSessions: 1, lifetimeActiveDays: 1, avgPerActiveDayMs: 600_000, avgSessionMs: 600_000, firstDay: '2026-12-02', daily: [{ date: '2026-12-02', timeMs: 600_000, sessions: 1 }], platforms: [] },
  sessions: [],
  events: [{ name: 'purchase', at: '2026-12-02T10:00:00Z', actor: 'u-1', userId: 'u-1', deviceId: 'd', sessionId: 's', platform: 'web', appVersion: '', screenName: '', previousScreen: '', elementId: '', elementName: '', elementType: '', durationMs: null }],
};

describe('Users', () => {
  it('searches people and opens a profile', async () => {
    const api = mockApi({ [`GET ${API}/users`]: users, [`GET ${API}/users/u-1`]: profile });
    show(<Users title="Users" />);
    await userEvent.type(screen.getByLabelText('Find a person by id'), 'u-');
    await waitFor(() => expect(api.calls.at(-1)?.query.get('q')).toBe('u-'));
    await userEvent.click(await screen.findByRole('button', { name: 'u-1' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('2026-12-02')).toBeInTheDocument();
    expect(within(dialog).getByText('purchase')).toBeInTheDocument();
    expect(api.to(`GET ${API}/users/u-1`)[0]?.query.has('offset')).toBe(true);
  });

  it('says when nobody matches', async () => {
    mockApi({ [`GET ${API}/users`]: { ...users, total: 0, users: [] } });
    show(<Users title="Users" />);
    expect(await screen.findByText('Nobody in this period.')).toBeInTheDocument();
  });
});
