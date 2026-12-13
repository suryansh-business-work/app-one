import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { canRetry, EmailLogs } from './EmailLogs.tsx';
import { definition, M, member } from './fixtures.ts';

const failed = record(
  { recipient: 'gone@example.com', channel: 'email', subject: 'Welcome, Asha', template: 'welcome', body: '<p>Hi Asha</p>', variables: '{"name":"Asha"}', status: 'failed', category: 'transactional', origin: 'template', error: '550 No such user' },
  { id: 'm1', version: 2 },
);
const list = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 25 });

describe('Email logs', () => {
  it('lists email only, by status, and opens one with its preview and values', async () => {
    const api = mockApi({ [`GET ${M}/messages`]: list([failed]) });
    renderPage(<EmailLogs title="Email logs" />, { definition, session: member });
    expect(await screen.findByText('gone@example.com')).toBeInTheDocument();
    expect(api.to(`GET ${M}/messages`)[0]?.query.get('f.channel')).toBe('email');
    await userEvent.click(screen.getByRole('tab', { name: 'Skipped' }));
    expect(api.to(`GET ${M}/messages`).at(-1)?.query.get('f.status')).toBe('skipped');
    expect(api.to(`GET ${M}/messages`).at(-1)?.query.get('f.channel')).toBe('email');
    await userEvent.click(await screen.findByText('gone@example.com'));
    expect(await screen.findByTitle('Email preview')).toHaveAttribute('srcdoc', '<p>Hi Asha</p>');
    expect(screen.getAllByText('Asha').length).toBeGreaterThan(0);
  });

  it('queues a failed email again', async () => {
    const api = mockApi({ [`GET ${M}/messages`]: list([failed]), [`PUT ${M}/messages/m1`]: { ...failed, version: 3 } });
    renderPage(<EmailLogs title="Email logs" />, { definition, session: member });
    await userEvent.click(await screen.findByText('gone@example.com'));
    await userEvent.click(await screen.findByRole('button', { name: 'Queue again' }));
    expect(await screen.findByText('Queued again; Integrations sends it now.')).toBeInTheDocument();
    const body = api.to(`PUT ${M}/messages/m1`)[0]?.body as { values: Record<string, unknown>; version: number };
    expect(body.version).toBe(2);
    expect(body.values).toMatchObject({ status: 'queued', error: '', recipient: 'gone@example.com', body: '<p>Hi Asha</p>' });
    await waitFor(() => expect(api.to(`GET ${M}/messages`).length).toBeGreaterThan(1));
  });

  it('says when queuing again fails', async () => {
    mockApi({ [`GET ${M}/messages`]: list([failed]), [`PUT ${M}/messages/m1`]: { status: 409, body: { error: 'Someone changed this message first.' } } });
    renderPage(<EmailLogs title="Email logs" />, { definition, session: member });
    await userEvent.click(await screen.findByText('gone@example.com'));
    await userEvent.click(await screen.findByRole('button', { name: 'Queue again' }));
    expect(await screen.findByText('Someone changed this message first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Queue again' })).toBeEnabled();
  });

  it('cannot queue again a skipped email that was never rendered', async () => {
    const bare = record({ recipient: 'quiet@example.com', channel: 'email', subject: 'News', status: 'skipped', category: 'marketing' }, { id: 'm2' });
    mockApi({ [`GET ${M}/messages`]: list([bare]) });
    renderPage(<EmailLogs title="Email logs" />, { definition, session: member });
    await userEvent.click(await screen.findByText('quiet@example.com'));
    expect(await screen.findByRole('button', { name: 'Queue again' })).toBeDisabled();
    expect(screen.getByText('Nothing was rendered for this one, so there is nothing to send again.')).toBeInTheDocument();
    expect(screen.queryByTitle('Email preview')).not.toBeInTheDocument();
    expect(screen.queryByText('Variables')).not.toBeInTheDocument();
  });

  it('says when nothing was sent', async () => {
    mockApi({ [`GET ${M}/messages`]: list([]) });
    renderPage(<EmailLogs title="Email logs" />, { definition, session: member });
    expect(await screen.findByText('No emails yet.')).toBeInTheDocument();
  });

  it('only offers to send again what did not go out', () => {
    expect(canRetry(failed)).toBe(true);
    expect(canRetry(record({ status: 'sent' }))).toBe(false);
    expect(canRetry(record({ status: 'skipped' }))).toBe(true);
  });
});
