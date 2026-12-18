import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { History as Data, OwnTools, Subscriptions, ToolGroup } from './api.ts';
import { API, days, FAILED, group, member, show, totals } from './fixtures.ts';
import { History } from './History.tsx';

const history: Data = {
  rangeDays: 30, totals: totals(), daily: days(), byPerson: [group('asha@acme.com')], byChannel: [group('web')], byApp: [group('crm')],
  byDevice: [group('iPhone')], byFeature: [group('f1', { name: 'Support reply' })], byModel: [group('gpt-4o-mini')],
};
const used = (key: string): ToolGroup => ({ key, calls: 6, failedCalls: 1, people: 2, lastAt: '2026-12-02T10:00:00Z' });
const tools = (over: Partial<OwnTools> = {}): OwnTools => ({
  calls: 6, failedCalls: 1, writes: 2, people: 2, daily: [{ date: '2026-12-01', calls: 6 }], byPerson: [used('asha@acme.com')], byApp: [used('crm')], byClient: [used('Claude')], byTool: [used('crm: find_leads')], ...over,
});
const none = tools({ calls: 0, daily: [], byPerson: [], byApp: [], byClient: [], byTool: [] });
const subs: Subscriptions = { rangeDays: 30, totals: totals({ costUsd: 1.1 }), daily: days(), byPerson: [], byModel: [], tools: tools() };

describe('Usage history', () => {
  it('is for owners and admins', () => {
    mockApi({});
    show(<History title="History" />, { session: member });
    expect(screen.getByText('Only owners and admins see usage history')).toBeInTheDocument();
  });

  it('breaks usage down and filters by person and channel', async () => {
    const api = mockApi({ [`GET ${API}/limits/history`]: history });
    show(<History title="History" />);
    expect(await screen.findByRole('table', { name: 'History by channel' })).toHaveTextContent('Web');
    expect(screen.getByRole('table', { name: 'History by feature' })).toHaveTextContent('Support reply');
    await userEvent.type(screen.getByLabelText('Person'), 'asha@acme.com');
    await waitFor(() => expect(api.to(`GET ${API}/limits/history`).at(-1)?.query.get('person')).toBe('asha@acme.com'));
  });

  it('shows the own-subscription calls, counted but never limited', async () => {
    mockApi({ [`GET ${API}/limits/history`]: history, [`GET ${API}/limits/subscriptions`]: subs });
    show(<History title="History" />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Own AI apps' }));
    expect(await screen.findByText('$1.10')).toBeInTheDocument();
    expect(screen.getAllByText('Nobody reported model usage of their own AI app in this period.')).toHaveLength(2);
    expect(screen.getByRole('table', { name: 'Tool calls by tool' })).toHaveTextContent('crm: find_leads');
    expect(within(screen.getByRole('list', { name: 'Tool calls per day' })).getByText('2026-12-01: 6 calls')).toBeInTheDocument();
  });

  it('says when no AI app used a tool', async () => {
    mockApi({ [`GET ${API}/limits/subscriptions`]: { ...subs, tools: none } });
    show(<History title="History" />, { query: '?selectedtab=own' });
    expect(await screen.findAllByText('No AI app used a tool in this period.')).toHaveLength(5);
  });

  it('filters by channel and app, and shows unknown channels as they are', async () => {
    const api = mockApi({ [`GET ${API}/limits/history`]: { ...history, byChannel: [group('kiosk', { name: '' })] } });
    show(<History title="History" />);
    expect(await screen.findByRole('table', { name: 'History by channel' })).toHaveTextContent('kiosk');
    await userEvent.click(screen.getByRole('combobox', { name: 'Channel' }));
    await userEvent.click(screen.getByRole('option', { name: 'Mobile app' }));
    await waitFor(() => expect(api.to(`GET ${API}/limits/history`).at(-1)?.query.get('channel')).toBe('mobile'));
    await userEvent.type(screen.getByLabelText('App'), 'crm');
    await waitFor(() => expect(api.to(`GET ${API}/limits/history`).at(-1)?.query.get('app')).toBe('crm'));
  });

  it('shows a failed load of the own-subscription calls', async () => {
    mockApi({ [`GET ${API}/limits/history`]: history, [`GET ${API}/limits/subscriptions`]: FAILED });
    show(<History title="History" />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Own AI apps' }));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${API}/limits/history`]: FAILED });
    show(<History title="History" />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
