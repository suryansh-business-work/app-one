import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRM, definition, member } from './fixtures.ts';
import type { Reminder } from './leads/detail/tabsApi.ts';
import { Reminders } from './Reminders.tsx';

vi.setConfig({ testTimeout: 30_000 });

const reminder = (over: Partial<Reminder> = {}): Reminder => ({
  id: 'r1', kind: 'reminder', entityType: 'business', lead: 'l1', leadName: 'Blue Cafe', title: 'Call back', dueAt: '2026-12-14T09:00:00Z', notes: '',
  status: 'pending', assignedTo: '', createdBy: 'sam@acme.com', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', version: 1, ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

async function openEvent(title: string) {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${title},`) }));
  return screen.findByRole('dialog', { name: title });
}

describe('Reminders calendar page, more', () => {
  it('shows a done reminder of a lead without a name, assigned to someone, and marks it pending', async () => {
    const api = mockApi({
      [`GET ${CRM}/calendar`]: { items: [reminder({ status: 'done', leadName: '', assignedTo: 'asha@acme.com' })] },
      [`POST ${CRM}/reminders/r1/toggle`]: reminder(),
    });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    const drawer = await openEvent('Call back');
    expect(within(drawer).getAllByText('Done').length).toBeGreaterThan(0);
    expect(within(drawer).getByRole('link', { name: 'a lead' })).toHaveAttribute('href', '/o/acme/leads/l1');
    expect(within(drawer).getByText('For asha@acme.com')).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Mark pending' }));
    expect(await screen.findByText('Marked pending.')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/reminders/r1/toggle`)).toHaveLength(1);
  });

  it('shows why a change failed', async () => {
    const api = mockApi({
      [`GET ${CRM}/calendar`]: { items: [reminder()] },
      [`POST ${CRM}/reminders/r1/toggle`]: { status: 409, body: { error: 'Someone else changed it.' } },
    });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    let drawer = await openEvent('Call back');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Mark done' }));
    const toast = (await screen.findByText('Someone else changed it.')).closest('[role="alert"]') as HTMLElement;
    await userEvent.click(within(toast).getByRole('button', { name: 'Close', hidden: true }));
    await waitFor(() => expect(screen.queryByText('Someone else changed it.')).not.toBeInTheDocument());
    api.set(`POST ${CRM}/reminders/r1/toggle`, () => { throw 'offline'; });
    drawer = screen.getByRole('dialog', { name: 'Call back' });
    await userEvent.click(within(drawer).getByRole('button', { name: 'Mark done' }));
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
  });

  it('keeps a reminder when the delete is cancelled, and closes the drawer', async () => {
    const api = mockApi({ [`GET ${CRM}/calendar`]: { items: [reminder()] } });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    const drawer = await openEvent('Call back');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete reminder?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete reminder?' })).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Call back' })).not.toBeInTheDocument());
  });

  it('labels general reminders and unknown lead types, and closes the drawer when the reminder leaves the calendar', async () => {
    const api = mockApi({
      [`GET ${CRM}/calendar`]: { items: [reminder({ id: 'r2', title: 'Plan the week', entityType: 'general', lead: null, leadName: null }), reminder({ id: 'r3', title: 'Odd one', entityType: 'robots' })] },
    });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    let drawer = await openEvent('Plan the week');
    expect(within(drawer).getAllByText('General').length).toBeGreaterThan(0);
    expect(within(drawer).queryByRole('link', { name: 'Open lead' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    drawer = await openEvent('Odd one');
    expect(within(drawer).getByText('robots')).toBeInTheDocument();
    // The next range no longer holds it.
    api.set(`GET ${CRM}/calendar`, { items: [] });
    const calls = api.to(`GET ${CRM}/calendar`).length;
    fireEvent.click(screen.getByRole('button', { name: /next/i, hidden: true }));
    await waitFor(() => expect(api.to(`GET ${CRM}/calendar`).length).toBeGreaterThan(calls));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Odd one' })).not.toBeInTheDocument());
  });

  it('offers only "All types" and "General" without lead types, and closes the add form on Cancel', async () => {
    const bare: PortalDefinition = { ...definition, modules: definition.modules.filter((m) => m.id !== 'leads') };
    mockApi({ [`GET ${CRM}/calendar`]: { items: [] } });
    renderPage(<Reminders title="Reminders" />, { session: member, definition: bare });
    await userEvent.click(await screen.findByRole('combobox', { name: 'Type' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['All types', 'General']);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    const form = await screen.findByRole('dialog', { name: 'Add reminder' });
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add reminder' })).not.toBeInTheDocument());
  });
});
