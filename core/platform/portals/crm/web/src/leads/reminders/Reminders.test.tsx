import { checkForm, mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRM, definition, member, pick } from '../../fixtures.ts';
import { RemindersTab, reminderUrgency } from '../detail/ActivityTabs.tsx';
import type { CalendarItem, Reminder } from '../detail/tabsApi.ts';
import { leadPath, Reminders, toEvents, urgency } from '../../Reminders.tsx';
import { reminderSchema } from '../../schemas.ts';
import { localInput } from './ReminderForm.tsx';

vi.setConfig({ testTimeout: 30_000 });

const reminder = (over: Partial<Reminder> = {}): Reminder => ({
  id: 'r1', kind: 'reminder', entityType: 'business', lead: 'l1', leadName: 'Blue Cafe', title: 'Call back', dueAt: '2026-12-14T09:00:00Z', notes: 'Ask for Asha',
  status: 'pending', assignedTo: '', createdBy: 'sam@acme.com', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', version: 1, ...over,
});
const followUp: CalendarItem = { id: 'f-l2', kind: 'followup', entityType: 'partner', lead: 'l2', leadName: 'Green Studio', title: 'Follow-up · Green Studio', dueAt: '2026-12-15', status: 'pending' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('reminder rules', () => {
  it('colours by urgency and checks the form', () => {
    const now = Date.parse('2026-12-12T10:00:00Z');
    expect(urgency(record({ status: 'pending', dueAt: '2026-12-12T09:00:00Z' }), now).label).toBe('Overdue');
    expect(urgency(record({ status: 'pending', dueAt: '2026-12-13T09:00:00Z' }), now).label).toBe('Due soon');
    expect(urgency(record({ status: 'pending', dueAt: '2026-12-20T09:00:00Z' }), now).label).toBe('Upcoming');
    expect(urgency(record({ status: 'done' }), now).label).toBe('Done');
    expect(urgency(record({ status: 'pending' }), now).label).toBe('No date');
    expect(reminderUrgency({ status: 'pending', dueAt: '2026-12-11T09:00:00Z' }, now).tone).toBe('bad');
    expect(checkForm(reminderSchema, { title: ' ', dueAt: '', notes: '' }).errors).toEqual({ title: 'Title is required', dueAt: 'Due date is required' });
    expect(checkForm(reminderSchema, { title: 'x'.repeat(201), dueAt: 'nope', notes: 'y'.repeat(2001) }).errors).toEqual({
      title: 'Keep the title under 200 characters', dueAt: 'Pick a valid due date & time.', notes: 'Keep the notes under 2000 characters',
    });
    expect(localInput(new Date(2026, 0, 5, 7, 3))).toBe('2026-01-05T07:03');
    expect(toEvents([reminder({ status: 'done' }), followUp])).toEqual([
      { id: 'r1', title: 'Call back', start: '2026-12-14T09:00:00Z', done: true, subtitle: 'Blue Cafe' },
      { id: 'f-l2', title: 'Follow-up · Green Studio', start: '2026-12-15', done: false, subtitle: 'Lead follow-up' },
    ]);
    expect(leadPath('acme', 'l 1')).toBe('/o/acme/leads/l%201');
  });
});

describe('Reminders calendar page', () => {
  it('loads the range with the filters and opens a reminder to mark it done, edit and delete', async () => {
    const api = mockApi({
      [`GET ${CRM}/calendar`]: { items: [reminder(), followUp] },
      [`POST ${CRM}/reminders/r1/toggle`]: reminder({ status: 'done' }),
      [`PUT ${CRM}/reminders/r1`]: reminder({ title: 'Call again' }),
      [`DELETE ${CRM}/reminders/r1`]: { ok: true },
    });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    await waitFor(() => expect(api.to(`GET ${CRM}/calendar`).length).toBeGreaterThan(0));
    const q = api.to(`GET ${CRM}/calendar`).at(-1)!.query;
    expect(q.get('status')).toBe('all');
    expect(q.get('entityType')).toBe('all');
    expect(q.get('from')).toBeTruthy();
    await pick('Type', 'General');
    await waitFor(() => expect(api.to(`GET ${CRM}/calendar`).at(-1)!.query.get('entityType')).toBe('general'));
    await pick('Status', 'Done');
    await waitFor(() => expect(api.to(`GET ${CRM}/calendar`).at(-1)!.query.get('status')).toBe('done'));

    await userEvent.click(await screen.findByRole('button', { name: /^Call back,/ }));
    let drawer = await screen.findByRole('dialog', { name: 'Call back' });
    expect(within(drawer).getByText('Ask for Asha')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Blue Cafe' })).toHaveAttribute('href', '/o/acme/leads/l1');
    expect(within(drawer).getByRole('link', { name: 'Open lead' })).toHaveAttribute('href', '/o/acme/leads/l1');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Mark done' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/reminders/r1/toggle`)).toHaveLength(1));

    await userEvent.click(await screen.findByRole('button', { name: /^Call back,/ }));
    drawer = await screen.findByRole('dialog', { name: 'Call back' });
    await userEvent.click(within(drawer).getByRole('button', { name: 'Edit' }));
    const form = await screen.findByRole('dialog', { name: 'Edit reminder' });
    const title = within(form).getByLabelText(/Title/);
    await userEvent.clear(title);
    await userEvent.type(title, 'Call again');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${CRM}/reminders/r1`)).toHaveLength(1));
    expect(api.to(`PUT ${CRM}/reminders/r1`)[0]!.body).toMatchObject({ title: 'Call again', notes: 'Ask for Asha', dueAt: '2026-12-14T09:00:00.000Z' });

    await userEvent.click(await screen.findByRole('button', { name: /^Call back,/ }));
    drawer = await screen.findByRole('dialog', { name: 'Call back' });
    await userEvent.click(within(drawer).getByRole('button', { name: 'Delete' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to(`DELETE ${CRM}/reminders/r1`)).toHaveLength(1));
  });

  it('shows a lead follow-up read-only', async () => {
    mockApi({ [`GET ${CRM}/calendar`]: { items: [followUp] } });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: /^Follow-up · Green Studio,/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Follow-up · Green Studio' });
    expect(within(drawer).getByText('Follow-up date (read-only)')).toBeInTheDocument();
    expect(within(drawer).getByText('Partner')).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Open lead' })).toHaveAttribute('href', '/o/acme/leads/l2');
  });

  it('adds a general reminder after checking the title', async () => {
    const api = mockApi({ [`GET ${CRM}/calendar`]: { items: [] }, [`POST ${CRM}/reminders`]: reminder() });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add reminder' }));
    const form = await screen.findByRole('dialog', { name: 'Add reminder' });
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText('Title is required')).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText(/Title/), 'Plan the week');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/reminders`)).toHaveLength(1));
    expect(api.to(`POST ${CRM}/reminders`)[0]!.body).toMatchObject({ title: 'Plan the week', notes: '', lead: null });
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/calendar`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });
});

describe('Reminders tab on a lead', () => {
  it('ticks done with a strike-through, adds, edits and deletes', async () => {
    const api = mockApi({
      [`GET ${CRM}/reminders`]: { items: [reminder({ status: 'done' }), reminder({ id: 'r2', title: 'Send menu', notes: '' })] },
      [`POST ${CRM}/reminders/r1/toggle`]: reminder(),
      [`POST ${CRM}/reminders`]: reminder({ id: 'r3' }),
      [`PUT ${CRM}/reminders/r2`]: reminder({ id: 'r2' }),
      [`DELETE ${CRM}/reminders/r2`]: { ok: true },
    });
    renderPage(<RemindersTab leadId="l1" />, { session: member, definition });
    expect(await screen.findByText('Call back')).toHaveStyle({ textDecoration: 'line-through' });
    expect(api.to(`GET ${CRM}/reminders`)[0]!.query.get('lead')).toBe('l1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mark "Call back" pending' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/reminders/r1/toggle`)).toHaveLength(1));

    await userEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    let form = await screen.findByRole('dialog', { name: 'Add reminder' });
    await userEvent.type(within(form).getByLabelText(/Title/), 'Visit');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/reminders`)).toHaveLength(1));
    expect(api.to(`POST ${CRM}/reminders`)[0]!.body).toMatchObject({ title: 'Visit', lead: 'l1' });

    await userEvent.click(await screen.findByRole('button', { name: 'Edit "Send menu"' }));
    form = await screen.findByRole('dialog', { name: 'Edit reminder' });
    await userEvent.type(within(form).getByLabelText('Notes (optional)'), 'PDF');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${CRM}/reminders/r2`)).toHaveLength(1));
    expect(api.to(`PUT ${CRM}/reminders/r2`)[0]!.body).toMatchObject({ notes: 'PDF' });

    await userEvent.click(await screen.findByRole('button', { name: 'Delete "Send menu"' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to(`DELETE ${CRM}/reminders/r2`)).toHaveLength(1));
  });

  it('says when there are none', async () => {
    mockApi({ [`GET ${CRM}/reminders`]: { items: [] } });
    renderPage(<RemindersTab leadId="l1" />, { session: member, definition });
    expect(await screen.findByText('No reminders for this lead yet.')).toBeInTheDocument();
  });
});
