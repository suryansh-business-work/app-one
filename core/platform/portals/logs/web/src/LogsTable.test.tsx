import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API, asked, asMember, asOwner, COUNTED, definition, found, SEARCH } from './fixtures.ts';
import { LogsTable } from './LogsTable.tsx';

const messages = definition.modules.find((m) => m.id === 'message-logs')!;
const FIND = SEARCH('message-logs');
const DELETE = `POST ${API}/logs/message-logs/delete`;
const logs = (count: number) => Array.from({ length: count }, (_, i) => record({ summary: `Mail ${i}`, channel: 'email', status: 'sent', recipient: `p${i}@shop.in` }, { id: `m${i}` }));
const table = <LogsTable module={messages} columns={['summary', 'status']} empty="Nothing yet." />;

beforeEach(() => window.localStorage.clear());

async function confirmDelete() {
  await userEvent.click(within(screen.getByRole('region', { name: 'Selection' })).getByRole('button', { name: 'Delete' }));
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
}

describe('The table of logs', () => {
  it('shows every value of a log in a side panel, opened by the keyboard too', async () => {
    mockApi({ [FIND]: found([...logs(1), record({ summary: null }, { id: 'bare' })]) });
    renderPage(table, asMember);
    const row = await screen.findByRole('row', { name: 'Open Mail 0' });
    expect(screen.getByRole('row', { name: 'Open bare' })).toBeInTheDocument();
    expect(screen.queryByText('p0@shop.in')).not.toBeInTheDocument();
    row.focus();
    await userEvent.keyboard('{Enter}');
    const panel = await screen.findByRole('dialog');
    expect(panel).toHaveTextContent('p0@shop.in');
    await userEvent.click(within(panel).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lets only owners and admins delete', async () => {
    mockApi({ [FIND]: found(logs(1)) });
    renderPage(table, asMember);
    await screen.findByText('Mail 0');
    expect(screen.queryByRole('checkbox', { name: 'Select Mail 0' })).not.toBeInTheDocument();
  });

  it('deletes the logs ticked', async () => {
    const api = mockApi({ [FIND]: found(logs(3)), [DELETE]: { deleted: 1 } });
    renderPage(table, asOwner);
    await screen.findByText('Mail 0');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Mail 1' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Mail 2' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Selection' })).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete 2 message logs for good?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(DELETE)).toHaveLength(0);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Mail 2' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Selection' })).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete 1 message log for good?')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted 1.')).toBeInTheDocument();
    expect(api.to(DELETE)[0]?.body).toEqual({ ids: ['m1'] });
    expect(api.to(FIND)).toHaveLength(2);
  });

  it('deletes everything found, but nothing that came in after it was counted', async () => {
    const api = mockApi({ [FIND]: found(logs(25), { total: 40 }), [DELETE]: { deleted: 40 } });
    renderPage(table, asOwner);
    await screen.findByText('Mail 0');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows on this page' }));
    await userEvent.click(screen.getByRole('button', { name: 'Select all 40 matching' }));
    await confirmDelete();
    expect(await screen.findByText('Deleted 40.')).toBeInTheDocument();
    expect(api.to(DELETE)[0]?.body).toEqual({ q: '', filters: [], before: COUNTED });
  });

  it('refuses to delete more than the number that was shown', async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:logs'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const api = mockApi({ [FIND]: found(logs(25), { total: 40 }) });
    renderPage(table, asOwner);
    await screen.findByText('Mail 0');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows on this page' }));
    await userEvent.click(screen.getByRole('button', { name: 'Select all 40 matching' }));
    // Reading everything for an export counts again: two more logs came in meanwhile.
    api.set(FIND, found(logs(42)));
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'CSV: all 40 matching' }));
    await waitFor(() => expect(api.to(FIND).some((c) => asked(c).pageSize === 100)).toBe(true));
    await confirmDelete();
    expect(await screen.findByText('More logs came in since these were counted. Reload the list and choose again.')).toBeInTheDocument();
    expect(api.to(DELETE)).toHaveLength(0);
  });
});
