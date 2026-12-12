import { mockApi, record, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { LimitsOverview, MyLimit } from './api.ts';
import { admin, allowance, API, member, totals } from './fixtures.ts';
import { Limits } from './Limits.tsx';

const mine = (over: Partial<MyLimit> = {}): MyLimit => ({
  allowance: allowance(), usedText: '$4.20', limitText: '$5.00', period: '2026-12', resetsAt: '2026-12-31T18:30:00Z', enabled: true, requests: [], ...over,
});
const overview = (over: Partial<LimitsOverview> = {}): LimitsOverview => ({
  settings: { enabled: true, period: 'month', defaultPersonUsd: 5, defaultPersonTokens: null, defaultChannelUsd: 5, exemptFeatures: [], emailAdmins: true, emailPeople: true, alertEmails: [], utcOffsetMinutes: 330 },
  period: '2026-12', periodStart: '2026-11-30T18:30:00Z', resetsAt: '2026-12-31T18:30:00Z',
  channels: [allowance({ scope: 'channel', key: 'web', state: 'ok', percent: 10, usedUsd: 0.5 })],
  apps: [allowance({ scope: 'app', key: 'crm', limitUsd: null, state: 'blocked', percent: 0 })],
  people: [allowance(), allowance({ key: 'dev@acme.com', state: 'ok', percent: 1, usedUsd: 0.05 })],
  counts: { near: 1, reached: 0, blocked: 1 }, pendingRequests: 2, totals: totals(), subscriptions: totals({ costUsd: 1.1 }), unpricedModels: [],
  ...over,
});

describe('Usage and limits', () => {
  it('shows a member their own allowance only', async () => {
    const api = mockApi({ [`GET ${API}/limits/me`]: mine() });
    renderPage(<Limits title="Usage and limits" />, { session: member });
    expect(await screen.findByText('$4.20 of $5.00')).toBeInTheDocument();
    expect(screen.getByText('Nearly used')).toBeInTheDocument();
    expect(api.to(`GET ${API}/limits`)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Set a limit' })).not.toBeInTheDocument();
  });

  it('checks a request for more and sends it', async () => {
    const api = mockApi({ [`GET ${API}/limits/me`]: mine(), [`POST ${API}/limit-requests`]: record({ status: 'pending' }) });
    renderPage(<Limits title="Usage and limits" />, { session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for more' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/What it is for/), 'short');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await within(dialog).findByText('Enter an amount in USD')).toBeInTheDocument();
    expect(within(dialog).getByText('Say what you need it for in at least 10 characters')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Extra USD/), '7.5');
    await userEvent.type(within(dialog).getByLabelText(/What it is for/), ' and a report for the board');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(api.to(`POST ${API}/limit-requests`)[0]?.body).toEqual({ amountUsd: 7.5, reason: 'short and a report for the board' });
  });

  it('holds a second request while one waits', async () => {
    mockApi({ [`GET ${API}/limits/me`]: mine({ requests: [record({ status: 'pending' })] }) });
    renderPage(<Limits title="Usage and limits" />, { session: member });
    expect(await screen.findByText('You already have a request waiting for an answer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask for more' })).toBeDisabled();
  });

  it('lists people, channels and apps for admins, but not their own allowance to change', async () => {
    mockApi({ [`GET ${API}/limits/me`]: mine({ allowance: allowance({ key: 'dev@acme.com' }) }), [`GET ${API}/limits`]: overview() });
    renderPage(<Limits title="Usage and limits" />, { session: admin });
    const people = await screen.findByRole('table', { name: 'People' });
    expect(within(people).getByRole('button', { name: 'Change asha@acme.com' })).toBeInTheDocument();
    expect(within(people).getByText('Your own')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Apps (1)' }));
    expect(screen.getByRole('table', { name: 'Apps' })).toHaveTextContent('Switched off');
    expect(screen.getByText('Requests waiting').nextSibling).toHaveTextContent('2');
  });

  it('lets a platform admin change their own allowance', async () => {
    const platform = sessionAs('ai', 'admin', 'dev@acme.com', true);
    mockApi({ [`GET ${API}/limits/me`]: mine(), [`GET ${API}/limits`]: overview() });
    renderPage(<Limits title="Usage and limits" />, { session: platform });
    const people = await screen.findByRole('table', { name: 'People' });
    expect(within(people).getByRole('button', { name: 'Change dev@acme.com' })).toBeInTheDocument();
  });

  it('checks and sets a limit for a new person', async () => {
    const api = mockApi({
      [`GET ${API}/limits/me`]: mine(), [`GET ${API}/limits`]: overview(),
      [`POST ${API}/limits/set`]: allowance({ key: 'ravi@acme.com', limitUsd: 20, custom: true }),
    });
    renderPage(<Limits title="Usage and limits" />, { session: admin });
    await userEvent.click(await screen.findByRole('button', { name: 'Set a limit' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'ravi');
    await userEvent.type(within(dialog).getByLabelText('USD per period'), '-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText("Enter the person's email.")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Email'), '@acme.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter 0 or more.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('USD per period'));
    await userEvent.type(within(dialog).getByLabelText('USD per period'), '20');
    await userEvent.type(within(dialog).getByLabelText('Tokens per period'), '1.5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a whole number of 1 or more.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Tokens per period'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(api.to(`POST ${API}/limits/set`)[0]?.body).toEqual({ scope: 'person', target: 'ravi@acme.com', limitUsd: 20, limitTokens: null, unlimited: false, note: '' });
  });

  it('gives extra this period and switches an app back on', async () => {
    const api = mockApi({
      [`GET ${API}/limits/me`]: mine(), [`GET ${API}/limits`]: overview(),
      [`POST ${API}/limits/extra`]: allowance(), [`POST ${API}/limits/block`]: allowance({ scope: 'app', key: 'crm' }),
    });
    renderPage(<Limits title="Usage and limits" />, { session: admin });
    const people = await screen.findByRole('table', { name: 'People' });
    await userEvent.click(within(people).getByRole('button', { name: 'Change asha@acme.com' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Give extra this period' }));
    const dialog = screen.getByRole('dialog', { name: 'Give asha@acme.com extra this period' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter an amount.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Extra USD/), '3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(api.to(`POST ${API}/limits/extra`)[0]?.body).toEqual({ scope: 'person', target: 'asha@acme.com', amountUsd: 3, note: '' });

    await userEvent.click(screen.getByRole('tab', { name: 'Apps (1)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change crm' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Switch AI on' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Switch on' }));
    expect(api.to(`POST ${API}/limits/block`)[0]?.body).toEqual({ scope: 'app', target: 'crm', blocked: false, note: '' });
  });

  it('shows a refusal from the server in the dialog', async () => {
    mockApi({
      [`GET ${API}/limits/me`]: mine(), [`GET ${API}/limits`]: overview(),
      [`POST ${API}/limits/set`]: { status: 403, body: { error: 'You cannot change your own AI allowance. Ask another admin.' } },
    });
    renderPage(<Limits title="Usage and limits" />, { session: admin });
    await userEvent.click(within(await screen.findByRole('table', { name: 'People' })).getByRole('button', { name: 'Change asha@acme.com' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Set limit' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('You cannot change your own AI allowance. Ask another admin.')).toBeInTheDocument();
  });
});
