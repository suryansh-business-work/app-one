import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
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
    expect(screen.getByText('Body').nextElementSibling?.textContent).toBe('{\n  "b": 2\n}');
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
    expect(within(panel).getByText('Content').nextElementSibling?.textContent).toContain('"to": "a@b.co"');
    expect(within(panel).getByText('Extra for m1')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Message log details' })).not.toBeInTheDocument();
  });

  it('puts buttons at the end of each row that do not open it', async () => {
    const onOpen = vi.fn();
    const onSign = vi.fn();
    mockApi({ [`GET ${PATH}`]: { items: [failed], total: 1, page: 1, pageSize: 25 } });
    renderPage(<LogView module={module} columns={['summary']} onOpen={onOpen} rowActions={(r) => <button type="button" aria-label={`Send ${r.id} again`} onClick={() => onSign(r.id)}>Send again</button>} />);
    const button = await screen.findByRole('button', { name: 'Send m1 again' });
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Summary', 'Actions']);
    await userEvent.click(button);
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(onSign).toHaveBeenCalledTimes(2);
    await userEvent.click(button.closest('td')!);
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('Welcome mail'));
    expect(onOpen).toHaveBeenCalledTimes(1);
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

/** A LogView whose Import action bumps reloadKey, as a page does after an import. */
function Reloading() {
  const [key, setKey] = useState(0);
  return <LogView module={module} filters={['status', 'error']} reloadKey={key} actions={<button type="button" onClick={() => setKey((k) => k + 1)}>Import</button>} />;
}

describe('LogView details', () => {
  const tagged: Module = {
    ...module,
    titleField: 'missing',
    fields: [...module.fields, { key: 'tags', label: 'Tags', type: 'tags', list: true }],
  };

  it('uses the given columns, skips unknown ones, and shows plain values', async () => {
    mockApi({ [`GET ${PATH}`]: { items: [failed], total: 1, page: 1, pageSize: 25 } });
    renderPage(<LogView module={module} columns={['summary', 'error', 'nope']} />);
    const table = await screen.findByRole('table', { name: 'Message logs' });
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Summary', 'Error']);
    expect(within(table).getByText('Mailbox full')).toBeInTheDocument();
  });

  it('without a title field, lists the list fields and leaves empty values out of the panel', async () => {
    const row = record({ summary: 'Hi', channel: 'sms', status: '', tags: [] }, { id: 'm2' });
    mockApi({ [`GET ${PATH}`]: { items: [row], total: 1, page: 1, pageSize: 25 } });
    renderPage(<LogView module={tagged} />);
    const table = await screen.findByRole('table', { name: 'Message logs' });
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Summary', 'Channel', 'Status', 'Tags']);
    within(table).getAllByRole('row')[1]!.focus();
    await userEvent.keyboard('{Enter}');
    const panel = screen.getByRole('region', { name: 'Message log details' });
    expect(within(panel).queryByText('Tags')).not.toBeInTheDocument();
    expect(within(panel).queryByText('Status')).not.toBeInTheDocument();
    expect(within(panel).getByText('m2')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('region', { name: 'Message log details' })).not.toBeInTheDocument());
  });

  it('opens with Enter through onOpen, ignores other keys, and offers only the listed tabs', async () => {
    const onOpen = vi.fn();
    mockApi({ [`GET ${PATH}`]: { items: [failed], total: 1, page: 1, pageSize: 25 } });
    renderPage(<LogView module={module} onOpen={onOpen} tabs={{ field: 'status', all: 'Everything', options: ['failed'] }} />);
    const row = (await screen.findByText('Welcome mail')).closest('tr')!;
    row.focus();
    await userEvent.keyboard('a');
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Everything', 'Failed']);
  });

  it('filters by a menu, skips filters without options, changes page size and reloads on a new key', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { items: [failed], total: 60, page: 1, pageSize: 25 } });
    renderPage(<Reloading />);
    await screen.findByText('Welcome mail');
    expect(screen.queryByRole('combobox', { name: 'Error' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    await userEvent.click(screen.getByRole('option', { name: 'Sent' }));
    expect(api.calls.at(-1)?.query.get('f.status')).toBe('sent');
    await userEvent.click(screen.getByRole('combobox', { name: /Rows per page/ }));
    await userEvent.click(screen.getByRole('option', { name: '50' }));
    await vi.waitFor(() => expect(api.calls.at(-1)?.query.get('pageSize')).toBe('50'));
    const before = api.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await vi.waitFor(() => expect(api.calls.length).toBeGreaterThan(before));
  });
});
