import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { agent, API, M, page, ticket, ticketAnswer } from './fixtures.ts';
import { Tickets } from './Tickets.tsx';

const list = () => renderPage(<Tickets title="Tickets" />, { session: agent });
const detail = () => renderPage(<Tickets title="Tickets" />, { session: agent, path: '/o/acme?ticket=t1' });

describe('Tickets queue', () => {
  it('lists tickets and filters to the signed-in agent', async () => {
    const api = mockApi({ [`GET ${M('tickets')}`]: page([ticket]) });
    list();
    expect(await screen.findByText('ST-ABC123')).toBeInTheDocument();
    expect(screen.getByText('Asha')).toBeInTheDocument();
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Assigned to me' }));
    const last = api.to(`GET ${M('tickets')}`).at(-1);
    expect(last?.query.get('f.assignee')).toBe('agent@acme.com');
  });

  it('shows a failed load with a retry, and says so when nothing matches', async () => {
    const api = mockApi({ [`GET ${M('tickets')}`]: { status: 500, body: { error: 'Database down' } } });
    list();
    expect(await screen.findByText('Database down')).toBeInTheDocument();
    api.set(`GET ${M('tickets')}`, page([]));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No tickets match.')).toBeInTheDocument();
  });

  it('checks a new ticket, sends it and opens it', async () => {
    const api = mockApi({
      [`GET ${M('tickets')}`]: page([]),
      [`POST ${API}/tickets`]: { ticket },
      [`GET ${API}/tickets/t1`]: ticketAnswer(),
    });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'New ticket' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Customer email'), 'nope');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open ticket' }));
    expect(await within(dialog).findByText('Subject is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Message is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a valid email')).toBeInTheDocument();
    expect(api.to(`POST ${API}/tickets`)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText('Subject'), 'Refund not received');
    await userEvent.clear(within(dialog).getByLabelText('Customer email'));
    await userEvent.type(within(dialog).getByLabelText('Customer email'), 'asha@example.com');
    await userEvent.type(within(dialog).getByLabelText('Message'), 'I was charged twice.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open ticket' }));
    expect(await screen.findByText('ST-ABC123 · Refund not received')).toBeInTheDocument();
    expect(api.to(`POST ${API}/tickets`)[0]?.body).toEqual({
      subject: 'Refund not received', customer: '', email: 'asha@example.com', phone: '', channel: 'email', category: 'question', priority: 'medium',
      description: 'I was charged twice.', assignee: '',
    });
  });
});

describe('Ticket page', () => {
  it('shows the conversation, the response time and the details', async () => {
    mockApi({ [`GET ${API}/tickets/t1`]: ticketAnswer() });
    detail();
    expect(await screen.findByText('I was charged twice.')).toBeInTheDocument();
    expect(screen.getByText(/internal note/)).toBeInTheDocument();
    expect(screen.getAllByText('On track')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Transcript' })).toHaveAttribute('href', `${API}/tickets/t1/transcript`);
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
  });

  it('needs reply text, then sends a reply or a note', async () => {
    const api = mockApi({
      [`GET ${API}/tickets/t1`]: ticketAnswer(),
      [`POST ${API}/tickets/t1/replies`]: ticketAnswer({}, { status: 'waiting-on-customer' }),
    });
    detail();
    await userEvent.click(await screen.findByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Reply text is required')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Reply'), 'We are on it.');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText('Waiting on customer');
    await userEvent.click(screen.getByRole('button', { name: 'Internal note' }));
    await userEvent.type(screen.getByLabelText('Note'), 'Escalated to billing.');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    const sent = api.to(`POST ${API}/tickets/t1/replies`).map((c) => c.body);
    expect(sent).toEqual([{ body: 'We are on it.', role: 'agent' }, { body: 'Escalated to billing.', role: 'note' }]);
  });

  it('assigns to me and shows a refused change', async () => {
    const api = mockApi({
      [`GET ${API}/tickets/t1`]: ticketAnswer(),
      [`POST ${API}/tickets/t1/triage`]: { status: 409, body: { error: 'This record was changed a moment ago. Reload it and try again.' } },
    });
    detail();
    await userEvent.click(await screen.findByRole('button', { name: 'Assign to me' }));
    expect(await screen.findByText('This record was changed a moment ago. Reload it and try again.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/tickets/t1/triage`)[0]?.body).toEqual({ assignee: 'agent@acme.com' });
  });

  it('reopens a resolved ticket with a reason and records the rating', async () => {
    const resolved = ticketAnswer({ reopen: { days: 3, deadline: '2026-12-13T18:30:00Z', expired: false } }, { status: 'resolved' });
    const api = mockApi({
      [`GET ${API}/tickets/t1`]: resolved,
      [`POST ${API}/tickets/t1/feedback`]: ticketAnswer({}, { status: 'resolved', rating: 4 }),
      [`POST ${API}/tickets/t1/reopen`]: ticketAnswer({}, { status: 'open', reopenCount: 1 }),
    });
    detail();
    await userEvent.click(await screen.findByRole('button', { name: 'Record rating' }));
    let dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Rating (1-5)'), '9');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Rating must be 1-5')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Rating (1-5)'));
    await userEvent.type(within(dialog).getByLabelText('Rating (1-5)'), '4');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByText(/4\/5/);
    expect(api.to(`POST ${API}/tickets/t1/feedback`)[0]?.body).toEqual({ rating: 4, comment: '' });

    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Charged again');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    await screen.findByText('Open');
    expect(api.to(`POST ${API}/tickets/t1/reopen`)[0]?.body).toEqual({ reason: 'Charged again' });
  });

  it('says when the reopen window has passed', async () => {
    mockApi({ [`GET ${API}/tickets/t1`]: ticketAnswer({ reopen: { days: 3, deadline: '2026-12-01T18:30:00Z', expired: true } }, { status: 'closed', rating: 5 }) });
    detail();
    expect(await screen.findByText('The 3-day reopen window has passed: a new message needs a new ticket.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record rating' })).not.toBeInTheDocument();
  });
});
