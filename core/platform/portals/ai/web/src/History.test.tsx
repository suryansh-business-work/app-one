import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { History as Data, Subscriptions } from './api.ts';
import { admin, API, days, group, member, totals } from './fixtures.ts';
import { History } from './History.tsx';

const history: Data = {
  rangeDays: 30, totals: totals(), daily: days(), byPerson: [group('asha@acme.com')], byChannel: [group('web')], byApp: [group('crm')],
  byDevice: [group('iPhone')], byFeature: [group('f1', { name: 'Support reply' })], byModel: [group('gpt-4o-mini')],
};
const subs: Subscriptions = { rangeDays: 30, totals: totals({ costUsd: 1.1 }), daily: days(), byPerson: [], byModel: [] };

describe('Usage history', () => {
  it('is for owners and admins', () => {
    mockApi({});
    renderPage(<History title="History" />, { session: member });
    expect(screen.getByText('Only owners and admins see usage history')).toBeInTheDocument();
  });

  it('breaks usage down and filters by person and channel', async () => {
    const api = mockApi({ [`GET ${API}/limits/history`]: history });
    renderPage(<History title="History" />, { session: admin });
    expect(await screen.findByRole('table', { name: 'History by channel' })).toHaveTextContent('Web');
    expect(screen.getByRole('table', { name: 'History by feature' })).toHaveTextContent('Support reply');
    await userEvent.type(screen.getByLabelText('Person'), 'asha@acme.com');
    await waitFor(() => expect(api.to(`GET ${API}/limits/history`).at(-1)?.query.get('person')).toBe('asha@acme.com'));
  });

  it('shows the own-subscription calls, counted but never limited', async () => {
    mockApi({ [`GET ${API}/limits/history`]: history, [`GET ${API}/limits/subscriptions`]: subs });
    renderPage(<History title="History" />, { session: admin });
    await userEvent.click(await screen.findByRole('tab', { name: 'Own subscriptions' }));
    expect(await screen.findByText('$1.10')).toBeInTheDocument();
    expect(screen.getAllByText('Nobody used their own AI app in this period.')).toHaveLength(2);
  });

  it('filters by channel and app, and shows unknown channels as they are', async () => {
    const api = mockApi({ [`GET ${API}/limits/history`]: { ...history, byChannel: [group('kiosk', { name: '' })] } });
    renderPage(<History title="History" />, { session: admin });
    expect(await screen.findByRole('table', { name: 'History by channel' })).toHaveTextContent('kiosk');
    await userEvent.click(screen.getByRole('combobox', { name: 'Channel' }));
    await userEvent.click(screen.getByRole('option', { name: 'Mobile app' }));
    await waitFor(() => expect(api.to(`GET ${API}/limits/history`).at(-1)?.query.get('channel')).toBe('mobile'));
    await userEvent.type(screen.getByLabelText('App'), 'crm');
    await waitFor(() => expect(api.to(`GET ${API}/limits/history`).at(-1)?.query.get('app')).toBe('crm'));
  });

  it('shows a failed load of the own-subscription calls', async () => {
    mockApi({ [`GET ${API}/limits/history`]: history, [`GET ${API}/limits/subscriptions`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<History title="History" />, { session: admin });
    await userEvent.click(await screen.findByRole('tab', { name: 'Own subscriptions' }));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${API}/limits/history`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<History title="History" />, { session: admin });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
