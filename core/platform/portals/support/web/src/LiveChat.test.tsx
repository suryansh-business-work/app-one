import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ChatDetail } from './api.ts';
import { agent, API, M, page } from './fixtures.ts';
import { LiveChat } from './LiveChat.tsx';

const chat = record({ chatNo: 'CH-XYZ789', visitor: 'Neha', email: 'neha@example.com', status: 'waiting', lastMessage: 'Hello?', unread: 1 }, { id: 'h1' });
const answer = (values: Record<string, unknown> = {}, extra: Partial<ChatDetail> = {}): ChatDetail => ({
  chat: { ...chat, values: { ...chat.values, ...values } },
  messages: [record({ chat: 'h1', author: 'Neha', role: 'visitor', body: 'Hello?' }, { id: 'm1' })],
  ...extra,
});
const inbox = (path = '/o/acme') => renderPage(<LiveChat title="Live chat" />, { session: agent, path });

describe('Live chat', () => {
  it('lists waiting chats and asks to pick one', async () => {
    const api = mockApi({ [`GET ${M('chats')}`]: page([chat]) });
    inbox();
    expect(await screen.findByText('Neha')).toBeInTheDocument();
    expect(screen.getByText('Pick a chat to answer it.')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.status')).toBe('waiting');
    await userEvent.click(screen.getByRole('tab', { name: 'Closed' }));
    expect(api.calls.at(-1)?.query.get('f.status')).toBe('closed');
  });

  it('opens a chat, marks it read and answers it', async () => {
    const api = mockApi({
      [`GET ${M('chats')}`]: page([chat]),
      [`GET ${API}/chats/h1`]: answer(),
      [`POST ${API}/chats/h1/read`]: answer({ unread: 0 }),
      [`POST ${API}/chats/h1/messages`]: answer({ status: 'active', agent: 'agent@acme.com', unread: 0 }, {
        messages: [
          record({ chat: 'h1', author: 'Neha', role: 'visitor', body: 'Hello?' }, { id: 'm1' }),
          record({ chat: 'h1', author: 'System', role: 'system', body: 'Support executive agent@acme.com will be assisting you now.' }, { id: 'm2' }),
          record({ chat: 'h1', author: 'agent@acme.com', authorEmail: 'agent@acme.com', role: 'agent', body: 'Hi Neha' }, { id: 'm3' }),
        ],
      }),
    });
    inbox('/o/acme?chat=h1');
    const messages = await screen.findByLabelText('Messages');
    expect(within(messages).getByText('Hello?')).toBeInTheDocument();
    expect(screen.getByText('Answering picks the chat up for you.')).toBeInTheDocument();
    await screen.findByText('neha@example.com');
    expect(api.to(`POST ${API}/chats/h1/read`)).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Message text or attachment required')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Message'), 'Hi Neha');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Support executive agent@acme.com will be assisting you now.')).toBeInTheDocument();
    expect(screen.getByText(/^You ·/)).toBeInTheDocument();
    expect(api.to(`POST ${API}/chats/h1/messages`)[0]?.body).toEqual({ body: 'Hi Neha', role: 'agent' });
  });

  it('picks up, turns into a ticket and offers the transcript', async () => {
    const api = mockApi({
      [`GET ${M('chats')}`]: page([]),
      [`GET ${API}/chats/h1`]: answer({ unread: 0 }),
      [`POST ${API}/chats/h1/claim`]: answer({ unread: 0, status: 'active', agent: 'agent@acme.com' }),
      [`POST ${API}/chats/h1/ticket`]: answer({ unread: 0, status: 'active', agent: 'agent@acme.com', ticket: 't9' }, { ticket: record({ ticketNo: 'ST-T9T9T9' }, { id: 't9' }) }),
    });
    inbox('/o/acme?chat=h1');
    expect(await screen.findByRole('link', { name: 'Transcript' })).toHaveAttribute('href', `${API}/chats/h1/transcript`);
    await userEvent.click(screen.getByRole('button', { name: 'Pick up' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Pick up' })).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Make a ticket' }));
    expect(await screen.findByText('Followed up as a ticket (ST-T9T9T9).')).toBeInTheDocument();
    expect(api.to(`POST ${API}/chats/h1/claim`)).toHaveLength(1);
    expect(api.to(`POST ${API}/chats/h1/read`)).toHaveLength(0);
  });

  it('reopens a closed chat with a reason, and shows a refusal', async () => {
    const api = mockApi({
      [`GET ${M('chats')}`]: page([]),
      [`GET ${API}/chats/h1`]: answer({ unread: 0, status: 'closed', agent: 'agent@acme.com' }),
      [`POST ${API}/chats/h1/reopen`]: { status: 422, body: { error: 'This chat can no longer be reopened — the 3-day window has passed. Please start a new chat.' } },
    });
    inbox('/o/acme?chat=h1');
    await userEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Visitor called back');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    expect(await within(dialog).findByText(/3-day window has passed/)).toBeInTheDocument();
    expect(api.to(`POST ${API}/chats/h1/reopen`)[0]?.body).toEqual({ reason: 'Visitor called back' });
  });

  it('shows a chat that failed to load', async () => {
    mockApi({ [`GET ${M('chats')}`]: page([]), [`GET ${API}/chats/h1`]: { status: 404, body: { error: 'Chat not found' } } });
    inbox('/o/acme?chat=h1');
    expect(await screen.findByText('Chat not found')).toBeInTheDocument();
  });
});
