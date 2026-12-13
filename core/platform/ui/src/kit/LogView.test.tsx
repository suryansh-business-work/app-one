import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, record, renderPage } from '../testing.tsx';
import type { Module } from '../types.ts';
import { CodeBlock, LogView, prettyJson } from './LogView.tsx';

const module: Module = {
  id: 'message-logs',
  name: 'Message logs',
  singular: 'Message log',
  description: 'Messages sent.',
  titleField: 'summary',
  defaultSort: { field: 'createdAt', dir: 'desc' },
  fields: [
    { key: 'summary', label: 'Summary', type: 'text', required: true, list: true },
    { key: 'channel', label: 'Channel', type: 'select', list: true, filter: true, options: [{ value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }] },
    { key: 'status', label: 'Status', type: 'select', list: true, filter: true, options: [{ value: 'sent', label: 'Sent' }, { value: 'failed', label: 'Failed' }] },
    { key: 'error', label: 'Error', type: 'text' },
    { key: 'content', label: 'Content', type: 'longtext' },
  ],
};
const PATH = '/api/o/acme/m/message-logs';
const failed = record({ summary: 'Welcome mail', channel: 'email', status: 'failed', error: 'Mailbox full', content: '{"to":"a@b.co"}' }, { id: 'm1' });

describe('prettyJson and CodeBlock', () => {
  it('indents JSON and leaves other text alone', () => {
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJson('not json')).toBe('not json');
    expect(prettyJson(null)).toBe('');
    renderPage(<CodeBlock label="Body" text='{"b":2}' />);
    expect(screen.getByLabelText('Body').textContent).toBe('{\n  "b": 2\n}');
  });
});

describe('LogView', () => {
  it('lists the pinned slice, filters by tab, menu and search, and pages', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { items: [failed], total: 30, page: 1, pageSize: 25 } });
    renderPage(<LogView module={module} pinned={{ channel: 'email' }} tabs={{ field: 'status' }} filters={['channel']} tone={(_, v) => (v === 'failed' ? 'bad' : undefined)} />);
    expect(await screen.findByText('Welcome mail')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.channel')).toBe('email');
    expect(api.calls[0]?.query.get('sort')).toBe('createdAt');
    expect(api.calls[0]?.query.get('dir')).toBe('desc');
    await userEvent.click(screen.getByRole('tab', { name: 'Failed' }));
    expect(api.calls.at(-1)?.query.get('f.status')).toBe('failed');
    await userEvent.type(screen.getByLabelText('Search'), 'welcome');
    await vi.waitFor(() => expect(api.calls.at(-1)?.query.get('q')).toBe('welcome'));
    await userEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
    expect(api.calls.at(-1)?.query.get('page')).toBe('2');
  });

  it('opens a row in a side panel with every value, long text as code', async () => {
    mockApi({ [`GET ${PATH}`]: { items: [failed], total: 1, page: 1, pageSize: 25 } });
    renderPage(<LogView module={module} detailExtra={(r) => <span>Extra for {r.id}</span>} />);
    await userEvent.click(await screen.findByText('Welcome mail'));
    const panel = screen.getByRole('region', { name: 'Message log details' });
    expect(within(panel).getByText('Mailbox full')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Content').textContent).toContain('"to": "a@b.co"');
    expect(within(panel).getByText('Extra for m1')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Message log details' })).not.toBeInTheDocument();
  });

  it('hands a row to onOpen instead, says when nothing is logged and shows errors', async () => {
    const onOpen = vi.fn();
    const api = mockApi({ [`GET ${PATH}`]: { items: [failed], total: 1, page: 1, pageSize: 25 } });
    const view = renderPage(<LogView module={module} onOpen={onOpen} empty="No messages." />);
    await userEvent.click(await screen.findByText('Welcome mail'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
    view.unmount();
    api.set(`GET ${PATH}`, { items: [], total: 0, page: 1, pageSize: 25 });
    const second = renderPage(<LogView module={module} empty="No messages." />);
    expect(await screen.findByText('No messages.')).toBeInTheDocument();
    second.unmount();
    api.set(`GET ${PATH}`, { status: 500, body: { error: 'Database down' } });
    renderPage(<LogView module={module} />);
    expect(await screen.findByText('Database down')).toBeInTheDocument();
  });
});
