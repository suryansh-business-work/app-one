import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { EventItem, EventsAnswer } from './api.ts';
import { Events } from './Events.tsx';
import { API, show, window2 } from './fixtures.ts';

const sent: EventItem = { name: 'purchase', at: '2026-12-02T10:00:00Z', actor: 'u-1', userId: 'u-1', deviceId: 'd1', sessionId: 's-42', platform: 'web', appVersion: '', screenName: 'Checkout', previousScreen: '', elementId: '', elementName: '', elementType: '', durationMs: null };
const list: EventsAnswer = {
  window: window2,
  events: [{ name: 'screen_view', count: 9, people: 3, lastAt: '2026-12-02T10:00:00Z' }, { name: 'purchase', count: 2, people: 2, lastAt: '2026-12-02T10:00:00Z' }],
  series: null,
  recent: [],
  truncated: false,
};

describe('Events', () => {
  it('lists event names and finds one', async () => {
    mockApi({ [`GET ${API}/events`]: list });
    show(<Events title="Events" />);
    expect(await screen.findByRole('button', { name: 'screen_view' })).toBeInTheDocument();
    expect(screen.getByText('Choose an event to see its trend and latest sends.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find an event'), 'purch');
    expect(screen.queryByRole('button', { name: 'screen_view' })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Find an event'));
    await userEvent.type(screen.getByLabelText('Find an event'), 'nothing');
    expect(screen.getByText('No event matches.')).toBeInTheDocument();
  });

  it('opens one event: its trend and latest sends', async () => {
    const api = mockApi({ [`GET ${API}/events`]: (c: { query: URLSearchParams }) => (c.query.get('name') ? { ...list, series: { buckets: window2.buckets, counts: [1, 1], people: [1, 1] }, recent: [sent] } : list) });
    show(<Events title="Events" />);
    await userEvent.click(await screen.findByRole('button', { name: 'purchase' }));
    expect(await screen.findByText('Latest purchase')).toBeInTheDocument();
    expect(screen.getByText('s-42')).toBeInTheDocument();
    expect(api.calls.at(-1)?.query.get('name')).toBe('purchase');
  });

  it('says when a period has no events', async () => {
    mockApi({ [`GET ${API}/events`]: { ...list, events: [] } });
    show(<Events title="Events" />);
    expect(await screen.findByText('No events in this period.')).toBeInTheDocument();
  });

  it('writes a dash for a send with no platform or screen', async () => {
    mockApi({ [`GET ${API}/events`]: (c: { query: URLSearchParams }) => (c.query.get('name') ? { ...list, recent: [{ ...sent, platform: '', screenName: '' }] } : list) });
    show(<Events title="Events" />);
    await userEvent.click(await screen.findByRole('button', { name: 'purchase' }));
    expect(await screen.findByText('Latest purchase')).toBeInTheDocument();
    expect(screen.getAllByRole('cell', { name: '—' })).toHaveLength(2);
  });
});
