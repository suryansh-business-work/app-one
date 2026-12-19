import type { PortalRecord } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Delivery } from './deskApi.ts';
import { API, definition, member } from './fixtures.ts';
import { EmailLogs, WhatsappLogs } from './Logs.tsx';
import { cancelLine, HIDDEN } from './LogTable.tsx';
import { MessageDetail } from './MessageDetail.tsx';

const MESSAGES = `GET ${API}/logs/messages`;
const CANCEL = `POST ${API}/messages/cancel`;
const mail = (id: string, values: Record<string, unknown>): PortalRecord => record({ recipient: `${id}@acme.com`, channel: 'email', subject: `Mail ${id}`, category: 'utility', ...values } as PortalRecord['values'], { id });
const waiting = mail('w1', { status: 'scheduled', sendAt: '2027-01-05T09:30:00Z', cc: 'boss@acme.com', replyTo: 'help@acme.com' });
const trying = mail('w2', { status: 'queued', nextTryAt: '2026-12-19T10:00:00Z' });
const gone = mail('w3', { status: 'cancelled' });
const story = (message: PortalRecord, state: string, label: string): Delivery => ({ timeline: [{ state: 'created', label: 'Created', at: null, detail: '' }, { state, label, at: null, detail: '' }], failure: null, retryBlock: null, message });
const list = { items: [waiting, trying, gone], total: 3, page: 1, pageSize: 25, counts: { scheduled: 1, queued: 1, cancelled: 1 } };
const base = { [MESSAGES]: list, [`GET ${API}/messages/w1/delivery`]: story(waiting, 'scheduled', 'Waits for its time') };
const show = (ui: React.ReactElement) => renderPage(ui, { definition, session: member });

beforeEach(() => localStorage.clear());

describe('Messages that carry a code', () => {
  const code = mail('c1', { status: 'sending', subject: 'Sign-in code', template: 'otp', secret: true, secretRef: 'k3y', nextTryAt: '2026-12-19T10:00:00Z' });
  const told = { ...story(code, 'queued', 'Handed to Integrations'), hidden: HIDDEN };

  it('says that the text is hidden, in the list and the detail', async () => {
    mockApi({ [MESSAGES]: { ...list, items: [code, waiting], total: 2, counts: { sending: 1, scheduled: 1 } }, [`GET ${API}/messages/c1/delivery`]: told });
    show(<EmailLogs title="Email logs" />);
    const row = (await screen.findByText('Sign-in code')).closest('tr') as HTMLElement;
    expect(within(row).getByText(HIDDEN)).toBeInTheDocument();
    expect(within(row).getByText('Trying again')).toBeInTheDocument();
    expect(screen.getAllByText(HIDDEN)).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Being sent (1)' })).toBeInTheDocument();
    await userEvent.click(within(row).getByText('Sign-in code'));
    const panel = within(await screen.findByRole('dialog'));
    expect(await panel.findByText(/Nobody can read its text here/)).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Cancel message' })).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Queue again' })).not.toBeInTheDocument();
    expect(panel.queryByText('k3y')).not.toBeInTheDocument();
  });

  it('says it under the template of a WhatsApp message', async () => {
    mockApi({ [MESSAGES]: { ...list, items: [code, mail('c2', { channel: 'whatsapp', status: 'sent' })], total: 2 } });
    show(<WhatsappLogs title="WhatsApp logs" />);
    const row = (await screen.findByText('otp')).closest('tr') as HTMLElement;
    expect(within(row).getByText(HIDDEN)).toBeInTheDocument();
  });
});

describe('Messages that did not go out yet', () => {
  it('shows what is scheduled, tried again and cancelled', async () => {
    mockApi(base);
    show(<EmailLogs title="Email logs" />);
    expect(await screen.findByText('Trying again')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Scheduled (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Cancelled (1)' })).toBeInTheDocument();
  });

  it('cancels one after asking, and shows who else gets it', async () => {
    const api = mockApi({ ...base, [CANCEL]: { cancelled: 0, refused: 1, items: [{ id: 'w1', status: 'refused', reason: 'It went out already.' }] } });
    show(<EmailLogs title="Email logs" />);
    await userEvent.click(await screen.findByText('Mail w1'));
    const panel = within(await screen.findByRole('dialog'));
    expect(await panel.findByText('Waits for its time')).toBeInTheDocument();
    expect(panel.getAllByText('boss@acme.com').length).toBeGreaterThan(0);
    const cancel = async (answer: string) => {
      await userEvent.click(panel.getByRole('button', { name: 'Cancel message', hidden: true }));
      const ask = (await screen.findByText('Cancel this message?')).closest('[role="dialog"]') as HTMLElement;
      await userEvent.click(within(ask).getByRole('button', { name: answer }));
      await waitFor(() => expect(screen.queryByText('Cancel this message?')).not.toBeInTheDocument());
    };
    await cancel('Keep it');
    expect(api.to(CANCEL)).toHaveLength(0);
    await cancel('Cancel message');
    expect(await panel.findByText('It went out already.')).toBeInTheDocument();
    api.set(CANCEL, { cancelled: 1, refused: 0, items: [{ id: 'w1', status: 'cancelled', reason: '' }] });
    await cancel('Cancel message');
    expect(await screen.findByText('Cancelled. It does not go out.')).toBeInTheDocument();
    expect(api.to(CANCEL)[0]!.body).toEqual({ ids: ['w1'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('can queue a cancelled one again', async () => {
    mockApi({ [`GET ${API}/messages/w3/delivery`]: story(gone, 'cancelled', 'Cancelled before it went out') });
    show(<MessageDetail record={gone} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Queue again' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Cancel message' })).not.toBeInTheDocument();
  });

  it('cancels many at once', async () => {
    const api = mockApi({ ...base, [CANCEL]: { cancelled: 2, refused: 1, items: [{ id: 'w3', status: 'refused', reason: 'It is cancelled already.' }] } });
    show(<EmailLogs title="Email logs" />);
    await screen.findByText('Mail w1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows on this page' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Selection' })).getByRole('button', { name: 'Cancel messages' }));
    const ask = await screen.findByRole('dialog');
    expect(ask).toHaveTextContent('Cancel 3 messages?');
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancel messages' }));
    expect(await screen.findByText('2 cancelled · 1 not: It is cancelled already.')).toBeInTheDocument();
    expect(api.to(CANCEL)[0]!.body).toEqual({ ids: ['w1', 'w2', 'w3'] });
  });

  it('cancels one row of the list, and says when nothing was', async () => {
    mockApi({ ...base, [CANCEL]: { cancelled: 0, refused: 1, items: [] } });
    show(<EmailLogs title="Email logs" />);
    await screen.findByText('Mail w1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select w3@acme.com' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Selection' })).getByRole('button', { name: 'Cancel messages' }));
    const ask = await screen.findByRole('dialog');
    expect(ask).toHaveTextContent('Cancel 1 message?');
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancel messages' }));
    expect(await screen.findByText('0 cancelled · 1 not: refused')).toBeInTheDocument();
    expect(cancelLine({ cancelled: 2, refused: 0, items: [] })).toBe('2 cancelled');
  });
});
