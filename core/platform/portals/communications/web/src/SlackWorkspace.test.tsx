import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, definition, M, member, page } from './fixtures.ts';
import { channelTarget, SlackWorkspace, titleOf } from './SlackWorkspace.tsx';

const support = record({ name: 'support', purpose: 'New tickets', active: true }, { id: 'c1' });
const ops = record({ name: 'ops', channelId: 'C0OPS', private: true, active: true }, { id: 'c2' });
const posted = record({ title: 'Ticket 42', channel: '#support', text: 'Ticket 42 is waiting', status: 'sent', permalink: 'https://acme.slack.com/archives/C1/p1', sentAt: '2026-12-11T10:00:00Z' }, { id: 's1' });
const refused = record({ title: 'Hello', channel: '#support', text: 'Hello', status: 'failed', error: 'Slack: the bot is not in that channel; invite it with /invite first.' }, { id: 's2' });
const summary = { total: 2, sent: 1, failed: 1, waiting: 0, by_origin: [{ key: 'support', count: 2 }] };
const routes = (channels: unknown[] = [support, ops]) => ({
  [`GET ${M}/slack-channels`]: page(channels),
  [`GET ${M}/slack-messages`]: page([refused, posted]),
  [`GET ${API}/slack/summary`]: summary,
});
const open = () => renderPage(<SlackWorkspace title="Slack workspace" />, { definition, session: member });

describe('Slack workspace', () => {
  it("opens on the first channel with its conversation, oldest first, and Slack's answers", async () => {
    const api = mockApi(routes());
    open();
    const messages = await screen.findByRole('list', { name: 'Messages' });
    const items = await within(messages).findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Ticket 42 is waiting');
    expect(items[1]).toHaveTextContent('invite it with /invite first');
    expect(within(messages).getByRole('link', { name: 'Open in Slack' })).toHaveAttribute('href', 'https://acme.slack.com/archives/C1/p1');
    expect(api.to(`GET ${M}/slack-messages`)[0]?.query.get('f.channel')).toBe('#support');
    expect(screen.getByText('Posted')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('list', { name: 'Channels' })).getByText('#ops'));
    await waitFor(() => expect(api.to(`GET ${M}/slack-messages`).at(-1)?.query.get('f.channel')).toBe('C0OPS'));
  });

  it('queues a message for Integrations to post', async () => {
    const api = mockApi({ ...routes(), [`POST ${M}/slack-messages`]: record({ status: 'queued' }, { id: 's3' }) });
    open();
    await screen.findByRole('list', { name: 'Messages' });
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('Write a message')).toBeInTheDocument();
    expect(api.to(`POST ${M}/slack-messages`)).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Message #support'), 'Deploy finished');
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(api.to(`POST ${M}/slack-messages`)).toHaveLength(1));
    expect(api.to(`POST ${M}/slack-messages`)[0]?.body).toEqual({
      values: { title: 'Deploy finished', channel: '#support', text: 'Deploy finished', origin: 'manual', status: 'queued' },
    });
    await waitFor(() => expect(screen.getByLabelText('Message #support')).toHaveValue(''));
  });

  it('adds a channel, checking its name', async () => {
    const made = record({ name: 'alerts', active: true }, { id: 'c3' });
    const api = mockApi({ ...routes([]), [`POST ${M}/slack-channels`]: made });
    open();
    expect(await screen.findByText('No channels yet. Add the channels the bot has been invited to.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add channel' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Channel name/), '#Big Alerts');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Slack channel names are lowercase letters, digits, - and _ (at most 80)')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText(/Channel name/));
    await userEvent.type(within(dialog).getByLabelText(/Channel name/), 'Alerts');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${M}/slack-channels`)[0]?.body).toEqual({ values: { name: 'alerts', channelId: '', purpose: '', private: false, active: true } });
    expect(await screen.findByRole('heading', { name: '#alerts' })).toBeInTheDocument();
  });

  it('names a channel by its ID when known and titles a message by its first line', () => {
    expect(channelTarget(ops)).toBe('C0OPS');
    expect(channelTarget(support)).toBe('#support');
    expect(titleOf('First line\nsecond')).toBe('First line');
    expect(titleOf('x'.repeat(70))).toHaveLength(60);
  });
});
