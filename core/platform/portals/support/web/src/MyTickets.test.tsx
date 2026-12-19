import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CustomerTicket, TicketLine } from './MyTickets.tsx';
import { PublicPage } from './PublicPage.tsx';

const LINK = '/api/t/abc';
const POST = `POST ${LINK}`;
const org = { name: 'Acme Corp', logo: null };
const line: TicketLine = { id: 't1', ticketNo: 'ST-1', subject: 'Refund not received', status: 'open', openedAt: '2026-12-10T10:00:00Z', lastMessageAt: '2026-12-11T10:00:00Z' };
const full = (over: Partial<CustomerTicket> = {}): CustomerTicket => ({
  ...line,
  messages: [
    { id: 'm1', who: 'you', name: null, body: 'I was charged twice.', files: 1, at: '2026-12-10T10:00:00Z' },
    { id: 'm2', who: 'team', name: 'Ravi', body: null, files: 2, at: '2026-12-10T11:00:00Z' },
  ],
  mayReply: true,
  done: false,
  rating: null,
  ...over,
});
const show = () => render(<PublicPage page={{ kind: 'link', token: 'abc' }} />);
const list = (tickets: TicketLine[]) => ({ kind: 'my-tickets', org, page: { email: 'asha@example.com', tickets } });
const one = (over: Partial<CustomerTicket> = {}) => ({ kind: 'ticket-page', org, page: { ticket: full(over) } });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('A customer’s own tickets', () => {
  it('opens one from the list and goes back', async () => {
    const api = mockApi({ [`GET ${LINK}`]: list([line, { ...line, id: 't2', ticketNo: 'ST-2', subject: null, lastMessageAt: null }]), [POST]: { status: 404, body: { error: 'This ticket is not here any more.' } } });
    show();
    expect(await screen.findByRole('heading', { name: 'My tickets' })).toBeInTheDocument();
    expect(screen.getByText(/Everything asha@example\.com asked us/)).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: 'My tickets' }));
    await userEvent.click(items.getByRole('button', { name: /^ST-2/ }));
    expect(await screen.findByText('This ticket is not here any more.')).toBeInTheDocument();
    api.set(POST, { result: { ticket: full({ status: 'resolved' }) } });
    await userEvent.click(items.getByRole('button', { name: /Refund not received/ }));
    expect(await screen.findByRole('heading', { name: 'Refund not received' })).toBeInTheDocument();
    expect(api.to(POST).at(-1)?.body).toEqual({ action: 'open', ticket: 't1' });
    const talk = within(screen.getByRole('log', { name: 'Conversation' }));
    expect(talk.getByText('I was charged twice.')).toBeInTheDocument();
    expect(talk.getByText(/^You · /)).toBeInTheDocument();
    expect(talk.getByText(/^Ravi · /)).toBeInTheDocument();
    expect(talk.getByText('1 file added')).toBeInTheDocument();
    expect(talk.getByText('2 files added')).toBeInTheDocument();
    await press('← All my tickets');
    expect(within(screen.getByRole('list', { name: 'My tickets' })).getByText('Resolved')).toBeInTheDocument();
    expect(screen.queryByText('This ticket is not here any more.')).not.toBeInTheDocument();
  });

  it('opens a new ticket, with what the server refuses next to its field', async () => {
    const api = mockApi({ [`GET ${LINK}`]: list([]), [POST]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { description: 'Say a little more' } } } });
    show();
    expect(await screen.findByText('No tickets.')).toBeInTheDocument();
    await press('New ticket');
    await press('Cancel');
    await press('New ticket');
    await press('Send');
    expect(await screen.findByText('Subject is required')).toBeInTheDocument();
    expect(screen.getByText('Message is required')).toBeInTheDocument();
    type('What is it about', ' Late delivery ');
    type('Your message', 'It is late');
    await press('Send');
    expect(await screen.findByText('Say a little more')).toBeInTheDocument();
    api.set(POST, { status: 429, body: { error: 'Too many requests' } });
    await press('Send');
    expect(await screen.findByText('Too many requests')).toBeInTheDocument();
    api.set(POST, () => { throw new TypeError('Failed to fetch'); });
    await press('Send');
    expect(await screen.findByText('Failed to fetch')).toBeInTheDocument();
    api.set(POST, { result: { ticket: full({ id: 't9', subject: 'Late delivery' }) } });
    await press('Send');
    expect(await screen.findByRole('heading', { name: 'Late delivery' })).toBeInTheDocument();
    expect(api.to(POST).at(-1)?.body).toEqual({ action: 'new', subject: 'Late delivery', message: 'It is late' });
    await press('← All my tickets');
    expect(screen.getByRole('button', { name: /Late delivery/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New ticket' })).toBeInTheDocument();
  });

  it('answers a ticket from its own link', async () => {
    const api = mockApi({ [`GET ${LINK}`]: one({ subject: null }), [POST]: { status: 503, body: { error: 'Try again in a minute' } } });
    show();
    expect(await screen.findByRole('heading', { name: 'ST-1' })).toBeInTheDocument();
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'How did we do?' })).not.toBeInTheDocument();
    await press('Send answer');
    expect(await screen.findByText('Reply text is required')).toBeInTheDocument();
    type('Your answer', 'Here is the receipt ');
    await press('Send answer');
    expect(await screen.findByText('Try again in a minute')).toBeInTheDocument();
    expect(screen.getByLabelText('Your answer')).toHaveValue('Here is the receipt ');
    api.set(POST, { result: { ticket: full({ messages: [{ id: 'm3', who: 'you', name: null, body: 'It is attached', files: 0, at: '2026-12-12T10:00:00Z' }] }) } });
    await press('Send answer');
    expect(await screen.findByText('It is attached')).toBeInTheDocument();
    expect(api.to(POST).at(-1)?.body).toEqual({ action: 'reply', body: 'Here is the receipt', ticket: 't1' });
    await waitFor(() => expect(screen.getByLabelText('Your answer')).toHaveValue(''));
  });

  it('rates a finished ticket once, and says that an answer opens it again', async () => {
    const api = mockApi({ [`GET ${LINK}`]: one({ done: true, status: 'resolved' }), [POST]: { status: 503, body: { error: 'Try again in a moment.' } } });
    show();
    expect(await screen.findByText('Answering opens this ticket again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send rating' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('5 stars'));
    type('Anything to add? (optional)', ' Quick ');
    await press('Send rating');
    expect(await screen.findByText('Try again in a moment.')).toBeInTheDocument();
    api.set(POST, { result: { ticket: full({ done: true, status: 'resolved', rating: 5 }) } });
    await press('Send rating');
    expect(await screen.findByText('You gave us 5 of 5. Thank you!')).toBeInTheDocument();
    expect(api.to(POST)[0]?.body).toEqual({ action: 'rate', rating: 5, comment: 'Quick', ticket: 't1' });
  });

  it('says when a ticket takes no more answers', async () => {
    mockApi({ [`GET ${LINK}`]: one({ done: true, status: 'closed', mayReply: false, rating: 3 }) });
    show();
    expect(await screen.findByText('This ticket is closed for new messages. Please open a new one.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Your answer')).not.toBeInTheDocument();
  });
});
