import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Alerts, statusOf } from './Alerts.tsx';
import { API, M, emptyPage, member, show } from './fixtures.ts';

const big = record({ name: 'Big day', tile: 'revenue-collected', condition: 'above', threshold: 500, days: '7', recipients: ['asha@acme.com'], active: true }, { id: 'a1' });
const paused = record({ name: 'Quiet', tile: 'costs-total', condition: 'rises-by', threshold: 20, days: '30', active: false }, { id: 'a2' });

describe('statusOf', () => {
  it('names each state', () => {
    expect(statusOf(undefined, true).label).toBe('Not checked yet');
    expect(statusOf({ checkedAt: null, notifiedAt: null, status: 'triggered', value: 1, change: null, error: null }, true)).toEqual({ label: 'Tripped', tone: 'bad' });
    expect(statusOf({ checkedAt: null, notifiedAt: null, status: 'ok', value: 1, change: null, error: null }, false).label).toBe('Paused');
  });
});

describe('Alerts', () => {
  it('lists alerts with what they watch and their state, and checks one by hand', async () => {
    const api = mockApi({
      [`GET ${M}/alerts`]: { ...emptyPage, items: [big, paused], total: 2 },
      [`GET ${API}/alerts/state`]: { a1: { checkedAt: null, notifiedAt: null, status: 'error', value: null, change: null, error: 'no-comparison' } },
      [`POST ${API}/alerts/a1/check`]: { status: 'triggered', value: 1000, change: null, error: null, notified: true },
    });
    show(<Alerts title="Alerts" />);
    expect((await screen.findAllByText(/Revenue: collected is above 500/)).length).toBeGreaterThan(0);
    expect(screen.getByText('Cannot check')).toBeInTheDocument();
    expect(screen.getByText('There is no earlier figure to compare with.')).toBeInTheDocument();
    expect(screen.getByText('Paused')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Check now' })[0]!);
    expect(await screen.findByText('Big day tripped and its recipients were mailed.')).toBeInTheDocument();
    expect(api.to(`GET ${API}/alerts/state`).length).toBeGreaterThan(1);
  });

  it('lets only owners and admins check by hand', async () => {
    mockApi({ [`GET ${M}/alerts`]: { ...emptyPage, items: [big], total: 1 }, [`GET ${API}/alerts/state`]: {} });
    show(<Alerts title="Alerts" />, member);
    expect(await screen.findByText('Not checked yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check now' })).not.toBeInTheDocument();
  });

  it('says when there are none', async () => {
    mockApi({ [`GET ${M}/alerts`]: emptyPage, [`GET ${API}/alerts/state`]: {} });
    show(<Alerts title="Alerts" />);
    expect(await screen.findByText('No alerts yet. Add one below.')).toBeInTheDocument();
  });
});
