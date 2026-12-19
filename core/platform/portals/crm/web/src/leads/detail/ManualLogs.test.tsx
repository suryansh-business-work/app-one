import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRM, definition, member } from '../../fixtures.ts';
import type { Note } from './api.ts';
import { SUMMARY_MAX } from '../../schemas.ts';
import { ManualLogsTab, staffMentions, UserDetailsDialog } from './ManualLogs.tsx';

vi.setConfig({ testTimeout: 30_000 });

const N = `${CRM}/leads/l1/notes`;
let toasts: string[] = [];
const onToast = (e: Event) => toasts.push((e as CustomEvent<{ message: string }>).detail.message);
beforeEach(() => { toasts = []; window.addEventListener('dashapp:notify', onToast); });
afterEach(() => window.removeEventListener('dashapp:notify', onToast));
const toasted = (message: string) => waitFor(() => expect(toasts).toContain(message));

const at = new Date().toISOString();
const note = (over: Partial<Note> = {}): Note => ({
  id: 'n1', summary: '', bodyHtml: '<p>Called the owner</p>', bodyText: 'Called the owner', mentions: [], createdBy: 'sam@acme.com', createdAt: at,
  updatedBy: null, updatedAt: null, deleted: false, deletedBy: null, deletedAt: null, canChange: true, version: 1, ...over,
});
const history = [
  { id: 'h1', type: 'NOTE_UPDATED', target: 'n1', summary: '', createdBy: 'sam@acme.com', createdAt: at },
  { id: 'h2', type: 'NOTE_DELETED', target: 'n1', summary: '', createdBy: 'sam@acme.com', createdAt: at },
  { id: 'h3', type: 'NOTE_PINNED', target: 'n1', summary: '', createdBy: 'sam@acme.com', createdAt: at },
];

type Box = HTMLElement & { editor: { commands: { insertContent: (s: string) => void } } };
const editor = async () => (await screen.findByRole('textbox', { name: 'Log' }) as Box).editor;

describe('Manual logs', () => {
  it('writes a new log, shows edits and the full history, and hides it again', async () => {
    const edited = note({ updatedAt: '2026-12-01T10:00:00Z', createdAt: at });
    const api = mockApi({ [`GET ${N}`]: { logs: [edited], history, activity: [] }, [`POST ${N}`]: note({ id: 'n2' }) });
    const changed = vi.fn();
    renderPage(<ManualLogsTab leadId="l1" onOpenUser={vi.fn()} onChanged={changed} />, { session: member, definition });
    expect(await screen.findByText(/· 1 log$/)).toBeInTheDocument();
    expect(screen.getByText(/^Edited /)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log activity' }));
    expect(screen.getByText('Updated')).toBeInTheDocument();
    expect(screen.getByText('Deleted')).toBeInTheDocument();
    expect(screen.getByText('NOTE_PINNED')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide log activity' }));
    expect(screen.queryByText('NOTE_PINNED')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New log' }));
    const ed = await editor();
    act(() => ed.commands.insertContent('Agreed on a trial'));
    fireEvent.change(screen.getByLabelText('Title (optional)'), { target: { value: '  Trial  ' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save log' }));
    await waitFor(() => expect(api.to(`POST ${N}`)).toHaveLength(1));
    expect(api.to(`POST ${N}`)[0]!.body).toEqual({ summary: 'Trial', bodyHtml: '<p>Agreed on a trial</p>', bodyText: 'Agreed on a trial' });
    await toasted('Log saved.');
    expect(changed).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('refuses a title that is too long', async () => {
    const api = mockApi({ [`GET ${N}`]: { logs: [note()], history: [], activity: [] } });
    renderPage(<ManualLogsTab leadId="l1" onOpenUser={vi.fn()} />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit manual log' });
    fireEvent.change(within(dialog).getByLabelText('Title (optional)'), { target: { value: 'x'.repeat(SUMMARY_MAX + 1) } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText(`At most ${SUMMARY_MAX} characters.`)).toBeInTheDocument();
    expect(api.to(`PUT ${N}/n1`)).toHaveLength(0);
  });

  it('keeps a log when the delete is cancelled and reports a failed delete', async () => {
    const api = mockApi({ [`GET ${N}`]: { logs: [note()], history: [], activity: [] }, [`DELETE ${N}/n1`]: { status: 403, body: { error: 'Only the author can delete it.' } } });
    renderPage(<ManualLogsTab leadId="l1" onOpenUser={vi.fn()} />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Delete this log?' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`DELETE ${N}/n1`)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await toasted('Only the author can delete it.');
  });

  it('says when no log falls in the range, and shows a failed load', async () => {
    mockApi({ [`GET ${N}`]: { logs: [], history: [], activity: [] } });
    const first = renderPage(<ManualLogsTab leadId="l1" onOpenUser={vi.fn()} />, { session: member, definition });
    expect(await screen.findByText('No manual logs in this window. Capture conversations, follow-ups, or decisions here.')).toBeInTheDocument();
    first.unmount();
    mockApi({ [`GET ${N}`]: { status: 500, body: { error: 'Notes are down.' } } });
    renderPage(<ManualLogsTab leadId="l1" onOpenUser={vi.fn()} />, { session: member, definition });
    expect(await screen.findByText('Notes are down.')).toBeInTheDocument();
  });
});

describe('teammates', () => {
  it('finds teammates to mention by name or email', async () => {
    const api = mockApi({ 'GET /api/o/acme/staff': { items: [{ email: 'sam@acme.com', name: 'Sam', role: 'member' }, { email: 'kai@acme.com', name: '', role: 'admin' }] } });
    const found = await staffMentions('acme')('sa', new AbortController().signal);
    expect(found).toEqual([{ id: 'sam@acme.com', label: 'Sam', hint: 'sam@acme.com' }, { id: 'kai@acme.com', label: 'kai@acme.com', hint: 'kai@acme.com' }]);
    expect(api.calls[0]!.query.get('q')).toBe('sa');
    expect(api.calls[0]!.query.get('limit')).toBe('8');
  });

  it('shows an unnamed teammate with an unusual role, and an unknown one when the lookup fails', async () => {
    mockApi({ 'GET /api/o/acme/staff': { items: [{ email: 'kai@acme.com', name: '', role: 'auditor' }] } });
    const first = renderPage(<UserDetailsDialog email="kai@acme.com" onClose={vi.fn()} />, { session: member, definition });
    expect(await screen.findByText('auditor')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'kai@acme.com' })).toBeInTheDocument();
    first.unmount();
    mockApi({ 'GET /api/o/acme/staff': { status: 500, body: { error: 'Staff is down.' } } });
    renderPage(<UserDetailsDialog email="kai@acme.com" onClose={vi.fn()} />, { session: member, definition });
    expect(await screen.findByRole('dialog', { name: 'Unknown user' })).toBeInTheDocument();
  });
});
