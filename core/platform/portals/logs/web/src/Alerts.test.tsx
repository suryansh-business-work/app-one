import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Alerts, limitText } from './Alerts.tsx';
import type { AlertNow } from './api.ts';
import { API, asMember, asOwner, liveEvents } from './fixtures.ts';

const NOW = `GET ${API}/alerts/now`;
const RULES = `GET ${API}/m/alert-rules`;
const rule = (more: Partial<AlertNow>): AlertNow => ({
  id: 'r1', name: 'Crashes', what: 'Error logs of shop', severity: 'critical', state: 'watching', minutes: 5, rise: false, threshold: 10,
  count: 3, usual: null, raisedAt: null, channel: 'slack', to: '#ops', ...more,
});
const none = { items: [], total: 0, page: 1, pageSize: 25 };

describe('Alerts', () => {
  it('shows what every rule counts now, and sends a test', async () => {
    const api = mockApi({
      [RULES]: none, [`POST ${API}/alerts/r1/test`]: { to: '#ops' },
      [NOW]: { items: [rule({}), rule({ id: 'r2', name: 'More than usual', state: 'quiet', rise: true, threshold: 50, minutes: 60, usual: 4, raisedAt: '2026-12-12T09:00:00Z', to: '' }), rule({ id: 'r3', name: 'Old', state: 'off' })] },
    });
    renderPage(<Alerts title="Alert rules" />, asOwner);
    const table = await screen.findByRole('table', { name: 'Right now' });
    for (const text of ['Watching', 'Quiet for now', 'Off', '10 in 5 minutes', '50% more than usual in 1 hour', 'Usually 4', 'Never', 'Nobody yet']) expect(table).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'Send a test of More than usual' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send a test of Crashes' }));
    expect(await screen.findByText('A test is on its way to #ops.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/alerts/r1/test`)).toHaveLength(1);
  });

  it('says why a test could not be sent', async () => {
    mockApi({ [RULES]: none, [NOW]: { items: [rule({})] }, [`POST ${API}/alerts/r1/test`]: { status: 400, body: { error: 'Choose who hears of it first.' } } });
    renderPage(<Alerts title="Alert rules" />, asOwner);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a test of Crashes' }));
    expect(await screen.findByText('Choose who hears of it first.')).toBeInTheDocument();
  });

  it('counts again when a rule changes, and offers members no test', async () => {
    const say = liveEvents();
    const api = mockApi({ [RULES]: none, [NOW]: { items: [] } });
    renderPage(<Alerts title="Alert rules" />, asMember);
    expect(await screen.findByText('No rule yet. Add the first one below.')).toBeInTheDocument();
    say('record', { module: 'telemetry' });
    expect(api.to(NOW)).toHaveLength(1);
    api.set(NOW, { items: [rule({})] });
    say('record', { module: 'alert-rules' });
    expect(await screen.findByRole('table', { name: 'Right now' })).toHaveTextContent('Crashes');
    expect(screen.queryByRole('button', { name: 'Send a test of Crashes' })).not.toBeInTheDocument();
  });

  it('says when the counts cannot be read, and tries again', async () => {
    const api = mockApi({ [RULES]: none, [NOW]: { status: 500, body: { error: 'Not now' } } });
    renderPage(<Alerts title="Alert rules" />, asOwner);
    expect(await screen.findByText('Not now')).toBeInTheDocument();
    api.set(NOW, { items: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.queryByText('Not now')).not.toBeInTheDocument());
  });

  it('words the spans', () => {
    expect(limitText({ rise: false, threshold: 1000, minutes: 1440 })).toBe('1,000 in 1 day');
  });
});
