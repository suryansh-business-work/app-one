import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, definition, member, owner } from '../fixtures.ts';
import { choose } from '../planner/fixtures.ts';
import type { Compared, FollowUp } from './api.ts';
import { Compare } from './Compare.tsx';
import { FollowUps } from './FollowUps.tsx';

const F = `${API}/campaigns/c1/followups`;
const step = (id: string, values: Partial<FollowUp>): FollowUp => ({ id, group: 'opened', hours: 48, action: 'sequence', sequence: 's1', name: '', title: '', body: '', link: '', status: 'waiting', result: null, doneAt: null, ...values });
const press = async (name: string, scope: HTMLElement = document.body) => userEvent.click(await within(scope).findByRole('button', { name }));

describe('What happens after a campaign', () => {
  const steps = [
    step('f1', {}),
    step('f2', { group: 'clicked', hours: 1, action: 'audience', name: 'Hot', status: 'done', result: '4 people saved as a list', doneAt: '2026-12-20T10:00:00Z' }),
    step('f3', { group: 'failed', action: 'notification', title: 'Hello', status: 'running', result: 'Trying' }),
  ];

  it('lists the steps, read-only for a member', async () => {
    mockApi({ [`GET ${F}`]: { items: steps } });
    renderPage(<FollowUps campaign="c1" />, { definition, session: member });
    expect(await screen.findByText('People who opened it, after 48 hours')).toBeInTheDocument();
    expect(screen.getByText('People who clicked, after 1 hour')).toBeInTheDocument();
    expect(screen.getByText(/4 people saved as a list, /)).toBeInTheDocument();
    expect(screen.getByText('Trying')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says when they cannot load', async () => {
    mockApi({ [`GET ${F}`]: { status: 500, body: { error: 'Steps are away' } } });
    renderPage(<FollowUps campaign="c1" />, { definition, session: owner });
    expect(await screen.findByText('Steps are away')).toBeInTheDocument();
  });

  it('removes a step after asking', async () => {
    const api = mockApi({ [`GET ${F}`]: { items: steps }, [`POST ${F}/f1/remove`]: {}, [`POST ${F}/f2/remove`]: {} });
    renderPage(<FollowUps campaign="c1" />, { definition, session: owner });
    expect(await screen.findByRole('button', { name: 'Remove Send them an app notification: Hello' })).toBeDisabled();
    await press('Remove Put them in a sequence');
    expect(await screen.findByText('It will not happen.')).toBeInTheDocument();
    await press('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await press('Remove Save them as an audience: Hot');
    expect(await screen.findByText('What it did stays.')).toBeInTheDocument();
    await press('Remove', await screen.findByRole('dialog'));
    expect(await screen.findByText('Step removed.')).toBeInTheDocument();
    expect(api.to(`POST ${F}/f1/remove`)).toHaveLength(0);
  });

  it('adds steps of every kind', async () => {
    const api = mockApi({
      [`GET ${F}`]: { items: [] },
      [`GET ${API}/m/sequences`]: { items: [record({ name: 'Remind' }, { id: 's1' })], total: 1, page: 1, pageSize: 100 },
      [`POST ${F}`]: { status: 422, body: { error: 'Check it', fields: { title: 'Too long for a phone' } } },
    });
    renderPage(<FollowUps campaign="c1" />, { definition, session: owner });
    expect(await screen.findByText('No steps yet.')).toBeInTheDocument();
    await press('Add a step');
    await press('Cancel', await screen.findByRole('dialog'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await press('Add a step');
    const dialog = await screen.findByRole('dialog');
    await press('Add the step', dialog);
    expect(await within(dialog).findByText('Pick a sequence')).toBeInTheDocument();
    expect(api.to(`POST ${F}`)).toHaveLength(0);
    await choose('Sequence', 'Remind', dialog);
    await choose('What happens', 'Save them as an audience', dialog);
    await userEvent.type(within(dialog).getByLabelText('Name of the new audience'), 'Quiet');
    await choose('What happens', 'Send them an app notification', dialog);
    await userEvent.type(within(dialog).getByLabelText('Notification title'), 'Still there?');
    await userEvent.type(within(dialog).getByLabelText('Notification text'), 'Have a look');
    await press('Add the step', dialog);
    expect(await within(dialog).findByText('Too long for a phone')).toBeInTheDocument();
    api.set(`POST ${F}`, { items: [] });
    await press('Add the step', dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.to(`POST ${F}`)[1]?.body).toEqual({ group: 'not-opened', hours: 48, action: 'notification', sequence: 's1', name: 'Quiet', title: 'Still there?', body: 'Have a look', link: '' });
  });
});

describe('Comparing campaigns', () => {
  const campaign = (id: string, name: string, values = {}) => record({ name, channel: 'email', launchedAt: '2026-12-01T10:00:00Z', ...values }, { id });
  const figures = (id: string, name: string, openRate: number): Compared => ({
    id, name, channel: 'email', status: 'completed', sentAt: null, reached: 100, opened: openRate, clicked: 5, unsubscribed: 0, failed: 0, openRate, clickRate: 5, converted: 0, conversionRate: 0, revenue: 0, delivered: 99, deliveredRate: 99, unsubscribeRate: 0, failedRate: 0,
  });
  const list = [campaign('c1', 'Spring'), campaign('c2', 'Summer'), campaign('c3', 'Draft', { launchedAt: null }), campaign('c4', 'Posters', { channel: 'events' })];

  it('puts two side by side and marks the best', async () => {
    const api = mockApi({ [`GET ${API}/m/campaigns`]: { items: list }, [`GET ${API}/campaign-compare`]: { status: 500, body: { error: 'Figures are away' } } });
    const onOpen = vi.fn();
    renderPage(<Compare onOpen={onOpen} />, { definition, session: owner });
    expect(await screen.findByText('Pick two campaigns to see them side by side.')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Campaigns to compare'));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Spring', 'Summer']);
    await userEvent.click(screen.getByRole('option', { name: 'Spring' }));
    await userEvent.click(screen.getByLabelText('Campaigns to compare'));
    await userEvent.click(await screen.findByRole('option', { name: 'Summer' }));
    expect(await screen.findByText('Figures are away')).toBeInTheDocument();
    api.set(`GET ${API}/campaign-compare`, { items: [figures('c1', 'Spring', 20), figures('c2', 'Summer', 40)], best: { openRate: 'c2' } });
    await press('Try again');
    expect(await screen.findByText('40% (best)')).toBeInTheDocument();
    expect(screen.getByText('20%')).toBeInTheDocument();
    expect(api.to(`GET ${API}/campaign-compare`)[0]?.query.get('ids')).toBe('c1,c2');
    await userEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'Summer' }));
    expect(onOpen).toHaveBeenCalledWith('c2');
  });

  it('says when there is too little to compare, or the list is away', async () => {
    const api = mockApi({ [`GET ${API}/m/campaigns`]: { status: 500, body: { error: 'List is away' } } });
    renderPage(<Compare onOpen={vi.fn()} />, { definition, session: owner });
    expect(await screen.findByText('List is away')).toBeInTheDocument();
    api.set(`GET ${API}/m/campaigns`, { items: [] });
    await press('Try again');
    expect(await screen.findByText('Comparing needs two campaigns that went out.')).toBeInTheDocument();
  });
});
