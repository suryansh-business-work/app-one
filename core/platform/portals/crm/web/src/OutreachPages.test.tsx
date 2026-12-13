import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Broadcasts } from './Broadcasts.tsx';
import { CRM, definition, M, member, pick, stages } from './fixtures.ts';

vi.setConfig({ testTimeout: 30_000 });

const offline = () => {
  throw 'offline';
};
const failed = { status: 500, body: { error: 'Something went wrong on our side. Try again.' } };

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
