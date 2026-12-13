import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Overview } from './api.ts';
import { Dashboard } from './Dashboard.tsx';
import { admin, API, days, group, member, totals } from './fixtures.ts';

const overview = (over: Partial<Overview> = {}): Overview => ({
  rangeDays: 30, since: '2026-11-02T00:00:00Z', until: '2026-12-02T00:00:00Z',
  totals: totals(), previous: totals({ costUsd: 2.5 }),
  change: { calls: 20, costUsd: 30, totalTokens: null, activeUsers: 0, avgDurationMs: -10, errorRatePoints: 1.5 },
  daily: days(), byModel: [group('gpt-4o-mini')], byFeature: [group('f1', { name: 'Support reply' })], byPerson: [group('asha@acme.com')],
  recentErrors: [{ id: 'u1', at: '2026-12-02T10:00:00Z', model: 'gpt-4o-mini', task: 'support.reply', error: 'Provider timed out' }],
  unpricedModels: [],
  monitoring: { scanned: 10, flagged: 2, blocked: 1, failed: 0, byRisk: [{ key: 'pending', count: 0 }, { key: 'low', count: 7 }, { key: 'medium', count: 1 }, { key: 'high', count: 2 }] },
  automation: { runs: 5, completed: 3, failed: 1, inProgress: 1, byStatus: [], byChannel: [], activeFlows: 2, totalFlows: 3 },
  ...over,
});

describe('AI dashboard', () => {
  it('keeps the organization-wide figures from members', () => {
    const api = mockApi({});
    renderPage(<Dashboard title="Dashboard" />, { session: member });
    expect(screen.getByText('Only owners and admins see the AI dashboard')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('shows spend, the change against the period before and where the money goes', async () => {
    mockApi({ [`GET ${API}/overview`]: overview() });
    renderPage(<Dashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByText('$3.25')).toBeInTheDocument();
    expect(screen.getByText('+30% vs the previous period')).toBeInTheDocument();
    expect(screen.getByText('+1.5 points vs the previous period')).toBeInTheDocument();
    expect(screen.getAllByText('No earlier data').length).toBeGreaterThan(0);
    expect(screen.getByRole('table', { name: 'Calls by feature' })).toHaveTextContent('Support reply');
    expect(screen.getByText('Provider timed out')).toBeInTheDocument();
    expect(screen.getByText('High risk: 2')).toBeInTheDocument();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
  });

  it('says when a failure gave no reason and shows unknown risk levels as they are', async () => {
    mockApi({ [`GET ${API}/overview`]: overview({
      recentErrors: [{ id: 'u2', at: '2026-12-02T10:00:00Z', model: 'gpt-4o-mini', task: 'support.reply', error: '' }],
      monitoring: { scanned: 1, flagged: 0, blocked: 0, failed: 0, byRisk: [{ key: 'unknown', count: 1 }] },
    }) });
    renderPage(<Dashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByText('No reason given')).toBeInTheDocument();
    expect(screen.getByText('unknown: 1')).toBeInTheDocument();
  });

  it('warns about models with no price and reloads for another range', async () => {
    const api = mockApi({ [`GET ${API}/overview`]: overview({ unpricedModels: ['mystery-1'] }) });
    renderPage(<Dashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByText(/No price is set for mystery-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '7 days' }));
    expect(api.to(`GET ${API}/overview`).at(-1)?.query.get('days')).toBe('7');
  });

  it('says when there were no calls and offers to try again after a failure', async () => {
    const api = mockApi({ [`GET ${API}/overview`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<Dashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    api.set(`GET ${API}/overview`, overview({ daily: days(1), byModel: [], recentErrors: [] }));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No failed calls in this period.')).toBeInTheDocument();
    expect(screen.getAllByText('No calls in this period.').length).toBeGreaterThan(0);
  });
});
