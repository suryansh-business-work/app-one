import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { EventItem, SessionItem } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { describeEvent, Sessions } from './Sessions.tsx';

const ev = (over: Partial<EventItem>): EventItem => ({ name: 'screen_view', at: '2026-12-02T10:00:00Z', actor: 'u-1', userId: 'u-1', deviceId: 'd1', sessionId: 's1', platform: 'web', appVersion: '', screenName: '', previousScreen: '', elementId: '', elementName: '', elementType: '', durationMs: null, ...over });
const session: SessionItem = { sessionId: 's1', userId: null, deviceId: 'dev-123456789', actor: 'd:dev-123456789', platform: 'ios', appVersion: '2.1', osVersion: '', deviceType: '', startedAt: '2026-12-02T10:00:00Z', endedAt: '2026-12-02T10:05:00Z', timeMs: 300_000, events: 4, screenViews: 2, clicks: 1, errors: 0, frustrations: 0, entryScreen: 'Home', exitScreen: 'Checkout' };

describe('describeEvent', () => {
  it('words screens, clicks and other events', () => {
    expect(describeEvent(ev({ screenName: 'Checkout', previousScreen: 'Home' }))).toBe('Opened Checkout from Home');
    expect(describeEvent(ev({ name: 'element_click', elementName: 'Pay', screenName: 'Checkout' }))).toBe('Clicked Pay on Checkout');
    expect(describeEvent(ev({ name: 'sign_up' }))).toBe('sign up');
    expect(describeEvent(ev({}))).toBe('Opened a screen');
    expect(describeEvent(ev({ name: 'element_click', elementId: 'pay-button' }))).toBe('Clicked pay-button');
    expect(describeEvent(ev({ name: 'element_click' }))).toBe('Clicked an element');
  });
});

describe('Sessions', () => {
  it('lists sessions and follows one screen by screen', async () => {
    mockApi({
      [`GET ${API}/sessions`]: { window: window2, total: 1, sessions: [session] },
      [`GET ${API}/sessions/s1`]: { session, events: [ev({ screenName: 'Home' }), ev({ name: 'element_click', elementName: 'Pay', screenName: 'Home' })] },
    });
    show(<Sessions title="Sessions" />);
    expect(await screen.findByText('Visitor dev-1234')).toBeInTheDocument();
    expect(screen.getByText('Home → Checkout')).toBeInTheDocument();
    expect(screen.getByText('5 min')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Open the session started/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Clicked Pay on Home')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says when there are none', async () => {
    mockApi({ [`GET ${API}/sessions`]: { window: window2, total: 0, sessions: [] } });
    show(<Sessions title="Sessions" />);
    expect(await screen.findByText('No sessions in this period.')).toBeInTheDocument();
  });

  it('says how many sessions it left out, and writes dashes for what a session did not send', async () => {
    const bare = { ...session, platform: '', appVersion: '', entryScreen: '', exitScreen: '' };
    mockApi({
      [`GET ${API}/sessions`]: { window: window2, total: 1200, sessions: [bare] },
      [`GET ${API}/sessions/s1`]: { session: bare, events: [] },
    });
    show(<Sessions title="Sessions" />);
    expect(await screen.findByText(/^The newest 1 of 1.200 sessions$/)).toBeInTheDocument();
    expect(screen.getByText('— → —')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '—' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Open the session started/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Platform')).toBeInTheDocument();
    expect(within(dialog).getAllByText('—').length).toBeGreaterThan(0);
  });
});
