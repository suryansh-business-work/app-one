import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { FeatureDetail, FeaturesDashboard as Dash } from './api.ts';
import { FeaturesDashboard } from './FeaturesDashboard.tsx';
import { admin, API, days, feature, group, member } from './fixtures.ts';

const dash = (over: Partial<Dash> = {}): Dash => ({
  rangeDays: 30,
  totals: { featuresTotal: 2, featuresEnabled: 1, featuresUsed: 1, calls: 40, failedCalls: 2, skippedCalls: 1, totalTokens: 4000, costUsd: 0.00036, avgDurationMs: 700, unpricedCalls: 3 },
  areas: [{ area: 'support', features: 2, enabled: 1, calls: 40, failedCalls: 2, totalTokens: 4000, costUsd: 0.00036, avgDurationMs: 700 }],
  daily: days(),
  features: [feature(), feature({ id: 'f2', key: 'hr.summary', name: 'HR summary', area: 'hr', enabled: false, calls: 0, costUsd: 0 })],
  ...over,
});
const detail: FeatureDetail = {
  rangeDays: 30, feature: feature(), daily: days(), byModel: [group('gpt-4o-mini')],
  recent: [{ id: 'u1', at: '2026-12-02T10:00:00Z', status: 'failed', model: 'gpt-4o-mini', person: 'asha@acme.com', tokens: 10, costUsd: 0, durationMs: 100, error: 'timeout' }],
};

describe('AI features dashboard', () => {
  it('is for owners and admins', () => {
    mockApi({});
    renderPage(<FeaturesDashboard title="Dashboard" />, { session: member });
    expect(screen.getByText('Only owners and admins see AI features')).toBeInTheDocument();
  });

  it('lists every feature with its totals, areas and fractions of a cent', async () => {
    mockApi({ [`GET ${API}/features/dashboard`]: dash() });
    renderPage(<FeaturesDashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByText('1 on, 1 used')).toBeInTheDocument();
    expect(screen.getByText('3 calls have no price')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Features' });
    expect(within(table).getAllByText('$0.000360')).toHaveLength(1);
    expect(within(table).getByRole('switch', { name: 'HR summary on' })).not.toBeChecked();
    expect(screen.getByRole('table', { name: 'Features by area' })).toHaveTextContent('Support');
  });

  it('asks before switching a feature off, says what people miss, and sends the switch', async () => {
    const api = mockApi({
      [`GET ${API}/features/dashboard`]: dash(),
      [`POST ${API}/features/f1/switch`]: record({ enabled: false }, { id: 'f1' }),
    });
    renderPage(<FeaturesDashboard title="Dashboard" />, { session: admin });
    await userEvent.click(await screen.findByRole('switch', { name: 'Support reply on' }));
    const dialog = screen.getByRole('dialog', { name: 'Switch off Support reply?' });
    expect(within(dialog).getByText('While it is off: Replies are written by hand.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Switch off' }));
    expect(api.to(`POST ${API}/features/f1/switch`)[0]?.body).toEqual({ enabled: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to(`GET ${API}/features/dashboard`).length).toBeGreaterThan(1);
  });

  it('opens a feature with its prompts and latest calls', async () => {
    mockApi({ [`GET ${API}/features/dashboard`]: dash(), [`GET ${API}/features/f1`]: detail });
    renderPage(<FeaturesDashboard title="Dashboard" />, { session: admin });
    await userEvent.click(await screen.findByRole('button', { name: 'Support reply' }));
    expect(await screen.findByText('Reply system prompt (system, edited)')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Latest calls' })).toHaveTextContent('Failed');
    await userEvent.click(screen.getByRole('button', { name: 'Back to all features' }));
    expect(screen.getByRole('table', { name: 'Features' })).toBeInTheDocument();
  });

  it('says when there are no features yet', async () => {
    mockApi({ [`GET ${API}/features/dashboard`]: dash({ features: [], areas: [] }) });
    renderPage(<FeaturesDashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByText('No AI features yet. Add them under AI features › Features.')).toBeInTheDocument();
  });
});
