import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Broadcasts } from './Broadcasts.tsx';
import { CRM, definition, M, member, pick, stages } from './fixtures.ts';
import { Reminders, urgency } from './Reminders.tsx';
import { Research } from './Research.tsx';

vi.setConfig({ testTimeout: 30_000 });

const offline = () => {
  throw 'offline';
};
const failed = { status: 500, body: { error: 'Something went wrong on our side. Try again.' } };
const candidate = record({ name: 'Green Studio', company: 'Green', leadType: 'business', phone: '9988776655', city: 'Pune', status: 'new' }, { id: 'c1' });

describe('Lead research page', () => {
  it('shows a failed load', async () => {
    mockApi({ [`GET ${M}/lead-research`]: failed });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('shows every kind of candidate, and filters by status', async () => {
    const api = mockApi({ [`GET ${M}/lead-research`]: { items: [
      record({ name: 'Bare', leadType: 'mystery', status: 'odd' }, { id: 'c2' }),
      record({ name: 'Old Hall', city: 'Pune', email: 'a@hall.in', website: 'hall.in', status: 'rejected', decisionNote: 'Closed down' }, { id: 'c3' }),
    ], total: 2 } });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    const rows = within(await screen.findByRole('table', { name: 'Candidates' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('mystery');
    expect(rows[1]).toHaveTextContent('—');
    expect(within(rows[1]!).getByText('odd')).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent('a@hall.in · hall.in');
    expect(within(rows[2]!).getByText('Closed down')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Rejected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to CRM' })).not.toBeInTheDocument();
    await pick('Status', 'All');
    await waitFor(() => expect(api.calls.at(-1)?.query.get('f.status')).toBeNull());
  });

  it('shows why adding failed, without offering to add anyway', async () => {
    const api = mockApi({ [`GET ${M}/lead-research`]: { items: [candidate], total: 1 }, [`POST ${CRM}/research/c1/promote`]: { status: 409, body: { error: 'Already added.' } } });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add to CRM' }));
    expect(await screen.findByText('Already added.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add anyway' })).not.toBeInTheDocument();
    api.set(`POST ${CRM}/research/c1/promote`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Add to CRM' }));
    expect(await screen.findByText('Adding failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Adding failed')).not.toBeInTheDocument();
  });

  it('does nothing when the candidate to add anyway is gone', async () => {
    let loads = 0;
    const api = mockApi({
      [`GET ${M}/lead-research`]: () => (loads++ === 0 ? { items: [candidate], total: 1 } : { items: [], total: 0 }),
      [`POST ${CRM}/research/c1/promote`]: { status: 422, body: { error: 'Scored 40/100 (Warm). Needs at least 60.' } },
    });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add to CRM' }));
    await screen.findByText('No candidates here.');
    await userEvent.click(screen.getByRole('button', { name: 'Add anyway' }));
    expect(api.to(`POST ${CRM}/research/c1/promote`)).toHaveLength(1);
  });

  it('closes the reject dialog without rejecting', async () => {
    const api = mockApi({ [`GET ${M}/lead-research`]: { items: [candidate], total: 1 } });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Reject Green Studio?' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${CRM}/research/c1/reject`)).toHaveLength(0);
  });

  it('saves a new candidate that is not a lead yet', async () => {
    const api = mockApi({
      [`GET ${M}/lead-research`]: { items: [], total: 0 },
      [`POST ${CRM}/duplicates`]: { duplicates: [], messages: [] },
      [`POST ${M}/lead-research`]: candidate,
    });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add candidate' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), ' Green Studio ');
    await pick('Lead type', 'Creator', dialog);
    await userEvent.type(within(dialog).getByLabelText('Social profile (optional)'), 'https://instagram.com/green');
    await userEvent.type(within(dialog).getByLabelText('What you verified (optional)'), 'Runs weekly workshops');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${M}/lead-research`)[0]?.body).toEqual({ values: {
      name: 'Green Studio', company: null, leadType: 'creator', email: null, phone: null, website: null, socialProfile: 'https://instagram.com/green',
      city: null, sourceUrl: null, findings: 'Runs weekly workshops', status: 'new',
    } });
    expect(api.to(`GET ${M}/lead-research`).length).toBeGreaterThan(1);
  });

  it('closes the new candidate dialog without saving', async () => {
    const api = mockApi({ [`GET ${M}/lead-research`]: { items: [], total: 0 } });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add candidate' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });
});

describe('Reminders page', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const lead = { lead: { id: 'l1', title: 'Blue Cafe', deleted: false } };

  it('says a reminder without a date has none', () => {
    expect(urgency(record({ status: 'pending' }), 0)).toEqual({ label: 'No date', tone: 'neutral' });
  });

  it('shows each reminder by how soon it is due, on the list and the calendar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
    mockApi({ [`GET ${M}/reminders`]: { items: [
      record({ title: 'Late', dueAt: '2026-12-10T09:00:00Z', status: 'pending' }, { id: 'r1' }),
      record({ title: 'Soon', dueAt: '2026-12-12T20:00:00Z', status: 'pending' }, { id: 'r2' }),
      record({ title: 'Later', dueAt: '2026-12-20T09:00:00Z', status: 'pending' }, { id: 'r3' }),
      record({ title: 'Someday', status: 'pending' }, { id: 'r4' }),
    ], total: 4 } });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    expect(await screen.findByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Due soon')).toBeInTheDocument();
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
    expect(screen.getByText('No date')).toBeInTheDocument();
    expect(screen.getByText('Someday · —')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getAllByText('Late').length).toBeGreaterThan(0);
  });

  it('reopens a done reminder', async () => {
    const done = record({ title: 'Call back', dueAt: '2026-12-01T09:00:00Z', status: 'done', lead: 'l1' }, { id: 'r1', version: 4, refs: lead });
    const api = mockApi({ [`GET ${M}/reminders`]: { items: [done], total: 1 }, [`PUT ${M}/reminders/r1`]: done });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    await pick('Show', 'Done');
    await waitFor(() => expect(api.calls.at(-1)?.query.get('f.status')).toBe('done'));
    await userEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(api.to(`PUT ${M}/reminders/r1`)).toHaveLength(1));
    expect((api.to(`PUT ${M}/reminders/r1`)[0]?.body as { values: { status: string } }).values.status).toBe('pending');
  });

  it('shows why marking a reminder failed', async () => {
    const r = record({ title: 'Call back', dueAt: '2026-12-20T09:00:00Z', status: 'pending' }, { id: 'r1' });
    const api = mockApi({ [`GET ${M}/reminders`]: { items: [r], total: 1 }, [`PUT ${M}/reminders/r1`]: { status: 409, body: { error: 'Someone else changed this reminder.' } } });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Mark done' }));
    expect(await screen.findByText('Someone else changed this reminder.')).toBeInTheDocument();
    api.set(`PUT ${M}/reminders/r1`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Mark done' }));
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
  });

  it('adds a reminder on a lead it searches for', async () => {
    const api = mockApi({
      [`GET ${M}/reminders`]: { items: [], total: 0 },
      [`GET ${M}/leads`]: { items: [record({ name: 'Blue Cafe' }, { id: 'l1' })], total: 1 },
      [`POST ${M}/reminders`]: {},
    });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add reminder' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Say what to do')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What to do'), 'Send the menu');
    await userEvent.type(within(dialog).getByLabelText('Due'), '2026-12-20T10:30');
    await userEvent.type(within(dialog).getByLabelText('Notes (optional)'), 'Ask for Asha');
    await userEvent.click(within(dialog).getByLabelText('Lead (optional)'));
    await userEvent.click(await screen.findByRole('option', { name: 'Blue Cafe' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${M}/reminders`)[0]?.body).toEqual({ values: {
      title: 'Send the menu', dueAt: new Date('2026-12-20T10:30').toISOString(), notes: 'Ask for Asha', lead: 'l1', status: 'pending',
    } });
  });

  it('adds a reminder without a lead, and closes the dialog', async () => {
    const noLead: PortalDefinition = { ...definition, modules: definition.modules.map((m) => (m.id === 'reminders' ? { ...m, fields: m.fields.filter((f) => f.key !== 'lead') } : m)) };
    const api = mockApi({ [`GET ${M}/reminders`]: { items: [], total: 0 }, [`POST ${M}/reminders`]: {} });
    renderPage(<Reminders title="Reminders" />, { session: member, definition: noLead });
    await userEvent.click(await screen.findByRole('button', { name: 'Add reminder' }));
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText('Lead (optional)')).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What to do'), 'Plan the week');
    await userEvent.type(within(dialog).getByLabelText('Due'), '2026-12-21T09:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((api.to(`POST ${M}/reminders`)[0]?.body as { values: { lead: unknown } }).values.lead).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${M}/reminders`)).toHaveLength(1);
  });
});

describe('Broadcasts page', () => {
  const routes = {
    [`GET ${M}/email-templates`]: { items: [
      record({ name: 'Welcome', active: true }, { id: 't1' }),
      record({ name: 'Old promo', active: false }, { id: 't2' }),
    ], total: 2 },
    [`GET ${CRM}/settings/stages`]: { stages, revision: 1, counts: {}, canManage: false },
  };
  const draft = record({ name: 'December hello', channel: 'email', status: 'draft' }, { id: 'b1' });

  it('shows a failed load and an empty list', async () => {
    mockApi({ [`GET ${M}/broadcasts`]: failed });
    const { unmount } = renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${M}/broadcasts`]: { items: [], total: 0 } });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    expect(await screen.findByText('No broadcasts yet.')).toBeInTheDocument();
  });

  it('shows each broadcast with its channel, status and recipients', async () => {
    mockApi({ [`GET ${M}/broadcasts`]: { items: [
      record({ name: 'Sent one', channel: 'sms', status: 'queued', queuedAt: '2026-12-01T10:00:00Z', total: 12 }, { id: 'b2' }),
      record({ name: 'Stopped', channel: 'pigeon', status: 'cancelled' }, { id: 'b3' }),
      record({ name: 'Weird', channel: 'whatsapp', status: 'paused' }, { id: 'b4' }),
    ], total: 3 } });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    const rows = within(await screen.findByRole('table', { name: 'Broadcasts' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent(/Queued \S/);
    expect(rows[1]).toHaveTextContent('SMS');
    expect(rows[1]).toHaveTextContent('12');
    expect(within(rows[1]!).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(within(rows[1]!).queryByRole('button', { name: 'Preview' })).not.toBeInTheDocument();
    expect(rows[2]).toHaveTextContent('pigeon');
    expect(rows[2]).toHaveTextContent('Cancelled');
    expect(within(rows[2]!).queryByRole('button')).not.toBeInTheDocument();
    expect(rows[3]).toHaveTextContent('WhatsApp');
    expect(rows[3]).toHaveTextContent('paused');
    expect(rows[3]).toHaveTextContent('—');
  });

  it('cancels a broadcast, and shows why cancelling failed', async () => {
    const api = mockApi({ [`GET ${M}/broadcasts`]: { items: [draft], total: 1 }, [`POST ${CRM}/broadcasts/b1/cancel`]: { broadcast: draft, stopped: 3 } });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Cancelled. 3 queued messages stopped.')).toBeInTheDocument();
    api.set(`POST ${CRM}/broadcasts/b1/cancel`, { status: 409, body: { error: 'Already sent.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Already sent.')).toBeInTheDocument();
    api.set(`POST ${CRM}/broadcasts/b1/cancel`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('shows a preview nobody would get, and closes it', async () => {
    const api = mockApi({
      [`GET ${M}/broadcasts`]: { items: [draft], total: 1 },
      [`POST ${CRM}/broadcasts/b1/preview`]: { matched: 2, eligible: 0, skipped: { bounced: 2 }, samples: [] },
    });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Skipped — bounced: 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Nobody would get this message. Change who it is for.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Queue 0 messages' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${CRM}/broadcasts/b1/queue`)).toHaveLength(0);
  });

  it('shows a sample without a subject, and a preview that failed', async () => {
    const api = mockApi({
      [`GET ${M}/broadcasts`]: { items: [draft], total: 1 },
      [`POST ${CRM}/broadcasts/b1/preview`]: { matched: 1, eligible: 1, skipped: {}, samples: [{ to: '+91 98765 43210', subject: '', body: 'Hi from us' }] },
    });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('To +91 98765 43210')).toBeInTheDocument();
    expect(within(dialog).getByText('Hi from us')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    api.set(`POST ${CRM}/broadcasts/b1/preview`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText('Preview failed')).toBeInTheDocument();
  });

  it('saves a broadcast that uses a template, for any stage', async () => {
    const api = mockApi({ ...routes, [`GET ${M}/broadcasts`]: { items: [], total: 0 }, [`POST ${M}/broadcasts`]: draft });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'New broadcast' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Welcome texts');
    await pick('Channel', 'SMS', dialog);
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Template (optional)' }));
    expect(screen.queryByRole('option', { name: 'Old promo' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'Welcome' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${M}/broadcasts`)[0]?.body).toEqual({ values: {
      name: 'Welcome texts', channel: 'sms', template: 't1', subject: null, message: null, audienceType: 'any', audienceStage: null, status: 'draft',
    } });
  });

  it('offers no templates or stages when they cannot load, and closes', async () => {
    const api = mockApi({ [`GET ${M}/broadcasts`]: { items: [], total: 0 }, [`GET ${M}/email-templates`]: failed, [`GET ${CRM}/settings/stages`]: failed });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'New broadcast' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Stage' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Any stage']);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${M}/broadcasts`)).toHaveLength(0);
  });
});
