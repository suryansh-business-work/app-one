import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { LiveAnswer } from './api.ts';
import { API, show } from './fixtures.ts';
import { Live } from './Live.tsx';

const quiet: LiveAnswer = { at: '2026-12-02T10:00:00Z', activeNow: 0, signedIn: 0, sessions: 0, perMinute: Array.from({ length: 30 }, () => 0), screens: [], channels: [], countries: [], devices: [], feed: [], truncated: false };
const busy: LiveAnswer = {
  ...quiet,
  activeNow: 3,
  signedIn: 1,
  sessions: 4,
  screens: [{ key: '/pricing', count: 2 }],
  channels: [{ key: 'ai', count: 2 }],
  countries: [{ key: 'IN', count: 3 }],
  devices: [{ key: 'mobile', count: 3 }],
  feed: [{ name: 'screen_view', at: '2026-12-02T10:00:00Z', actor: 'd:dev-123456789', userId: null, deviceId: 'dev-123456789', sessionId: 's1', platform: 'web', appVersion: '', screenName: '/pricing', previousScreen: '', elementId: '', elementName: '', elementType: '', durationMs: null }],
};

describe('Live', () => {
  it('shows who is here, where they are and what they do', async () => {
    mockApi({ [`GET ${API}/live`]: busy });
    show(<Live title="Live" />);
    expect(await screen.findByText('Active now')).toBeInTheDocument();
    for (const text of ['/pricing', 'AI assistants', 'India', 'Mobile', 'Visitor dev-1234', 'Opened /pricing']) expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('says when nobody is here, and can be paused', async () => {
    mockApi({ [`GET ${API}/live`]: quiet });
    show(<Live title="Live" />);
    expect(await screen.findByText('Nothing happened in the last half hour.')).toBeInTheDocument();
    expect(screen.getAllByText('Nobody is here right now.')).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await userEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });
});
