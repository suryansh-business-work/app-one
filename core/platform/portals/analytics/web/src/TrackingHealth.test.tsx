import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { EventName, HealthAnswer, SourceHealth } from './api.ts';
import { API, member, show, toast, window2 } from './fixtures.ts';
import { TrackingHealth } from './TrackingHealth.tsx';

const source = (over: Partial<SourceHealth>): SourceHealth => ({ id: 'a', name: 'Shop', kind: 'website', state: 'ok', lastAt: '2026-12-02T10:00:00Z', versions: [], accepted: 50, duplicates: 1, left: { robot: 3, asked: 4 }, refused: {}, ...over });
const health: HealthAnswer = {
  window: window2,
  collecting: true,
  total: { accepted: 50, duplicates: 1, left: { robot: 3, asked: 4, newer_reason: 1 }, refused: { domain: 2 } },
  measured: true,
  days: window2.buckets,
  accepted: [20, 30],
  left: [4, 4],
  refused: [2, 0],
  sources: [
    source({ versions: [{ version: '2.1', sessions: 5, events: 40, errors: 6, lastAt: '2026-12-02T10:00:00Z' }, { version: '', sessions: 1, events: 10, errors: 0, lastAt: '2026-12-01T10:00:00Z' }] }),
    source({ id: 'b', name: 'App', kind: 'mobile app', state: 'waiting', lastAt: null, accepted: 0, left: {} }),
  ],
};
const names: EventName[] = [
  { name: 'purchase', description: '', firstAt: '2026-11-02T10:00:00Z', lastAt: '2026-12-02T10:00:00Z', count: 12, goal: true, excluded: false },
  { name: 'heartbeat', description: 'Sent every minute', firstAt: '2026-11-02T10:00:00Z', lastAt: '2026-12-02T10:00:00Z', count: 0, goal: false, excluded: true },
];
const HEALTH = `GET ${API}/tracking-health`;
const NAMES = `GET ${API}/event-names`;

describe('TrackingHealth', () => {
  it('counts what was kept, left out and turned away, and says why', async () => {
    mockApi({ [HEALTH]: health, [NAMES]: { names } });
    show(<TrackingHealth title="Tracking health" />);
    const why = within(await screen.findByRole('table', { name: 'Why events were left out' }));
    expect(why.getAllByRole('row').map((r) => r.textContent)).toEqual(['The visitor’s browser asks not to be tracked4', 'Sent by a robot3', 'newer_reason1']);
    expect(screen.getByText('Sent from another website')).toBeInTheDocument();
    const sources = within(screen.getByRole('table', { name: 'Sources' }));
    expect(within(sources.getByRole('row', { name: /Shop/ })).getByText('Sending')).toBeInTheDocument();
    expect(within(sources.getByRole('row', { name: /App/ })).getByText('Nothing received yet')).toBeInTheDocument();
    const versions = within(screen.getByRole('table', { name: 'App versions' }));
    expect(versions.getByText('2.1')).toBeInTheDocument();
    expect(versions.getByText('Not given')).toBeInTheDocument();
  });

  it('says no data rather than zero, and when tracking is off or has no source', async () => {
    mockApi({ [HEALTH]: { ...health, collecting: false, measured: false, sources: [] }, [NAMES]: { names: [] } });
    show(<TrackingHealth title="Tracking health" />);
    expect(await screen.findByText('No data yet: nothing was received in this period.')).toBeInTheDocument();
    expect(screen.getByText(/Tracking is turned off: nothing new is kept/)).toBeInTheDocument();
    expect(screen.getByText(/No sources yet/)).toBeInTheDocument();
    expect(screen.queryByText('Kept')).not.toBeInTheDocument();
    expect(await screen.findByText('No events received yet.')).toBeInTheDocument();
  });

  it('describes an event for everybody', async () => {
    const api = mockApi({ [HEALTH]: health, [NAMES]: { names }, [`PUT ${API}/event-names/purchase`]: { name: 'purchase', description: 'An order is paid' } });
    show(<TrackingHealth title="Tracking health" />);
    expect(await screen.findByText('Goal')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Left out' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Describe purchase' }));
    const words = screen.getByLabelText('Description');
    await userEvent.click(words);
    await userEvent.paste('x'.repeat(301));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Use at most 300 characters')).toBeInTheDocument();
    await userEvent.clear(words);
    await userEvent.type(words, 'An order is paid');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await toast('Description saved.');
    expect(api.to(`PUT ${API}/event-names/purchase`)[0]?.body).toEqual({ description: 'An order is paid' });
    await waitFor(() => expect(api.to(NAMES)).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Describe heartbeat' }));
    expect(screen.getByLabelText('Description')).toHaveValue('Sent every minute');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lets members read the register only', async () => {
    mockApi({ [HEALTH]: health, [NAMES]: { names } });
    show(<TrackingHealth title="Tracking health" />, member);
    expect(await screen.findByText('Sent every minute')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Describe/ })).not.toBeInTheDocument();
  });
});
