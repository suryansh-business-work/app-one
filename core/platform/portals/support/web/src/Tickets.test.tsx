import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { definition, agent, API, M, page, ticket, ticketAnswer } from './fixtures.ts';
import { Tickets } from './Tickets.tsx';

const list = () => renderPage(<Tickets title="Tickets" />, { definition, session: agent });
const detail = () => renderPage(<Tickets title="Tickets" />, { definition, session: agent, path: '/o/acme?ticket=t1' });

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
  }, 20000);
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

describe('Tickets queue, more', () => {
  it('shows bare tickets, searches, and opens a ticket from the row or the subject', async () => {
    const byEmail = record({ subject: 'By email only', email: 'kiran@example.com', status: 'open', priority: 'low' }, { id: 't1' });
    const nobody = record({ subject: 'Nobody', status: 'open', priority: 'p9', assignee: 'sam@acme.com' }, { id: 't2' });
    const api = mockApi({ [`GET ${M('tickets')}`]: page([byEmail, nobody]), [`GET ${API}/tickets/t1`]: ticketAnswer() });
    list();
    const first = (await screen.findByRole('button', { name: 'By email only' })).closest('tr')!;
    expect(within(first).getByText('kiran@example.com')).toBeInTheDocument();
    expect(within(first).getAllByText('—')).toHaveLength(2);
    const second = screen.getByRole('button', { name: 'Nobody' }).closest('tr')!;
    expect(within(second).getAllByText('—')).toHaveLength(3);
    expect(within(second).getByText('sam@acme.com')).toBeInTheDocument();
    expect(within(second).getByText('P9')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'kiran' } });
    await waitFor(() => expect(api.to(`GET ${M('tickets')}`).at(-1)?.query.get('q')).toBe('kiran'));
    await userEvent.click(within(screen.getByRole('button', { name: 'By email only' }).closest('tr')!).getByText('kiran@example.com'));
    expect(await screen.findByText('ST-ABC123 · Refund not received')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '← All tickets' }));
    await userEvent.click(await screen.findByRole('button', { name: 'By email only' }));
    expect(await screen.findByText('ST-ABC123 · Refund not received')).toBeInTheDocument();
  });

  it('closes the new ticket form on Cancel', async () => {
    mockApi({ [`GET ${M('tickets')}`]: page([]) });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'New ticket' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('Ticket page, more', () => {
  it('shows a ticket with no messages, no contact details and a reply already made', async () => {
    mockApi({
      [`GET ${API}/tickets/t1`]: ticketAnswer(
        { replies: [], sla: { state: 'met', dueAt: null, firstResponseAt: '2026-12-10T11:00:00Z', hours: 4 } },
        { customer: '', email: '', rating: 3, feedback: 'Slow but fine', status: 'resolved', channel: 'fax' },
      ),
    });
    detail();
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument();
    expect(screen.getByText('The customer has no email on file.')).toBeInTheDocument();
    expect(screen.getByText(formatDateTime('2026-12-10T11:00:00Z'))).toBeInTheDocument();
    expect(screen.getByText('3/5 · Slow but fine')).toBeInTheDocument();
    expect(screen.getByText('fax')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByRole('button', { name: 'Record rating' })).not.toBeInTheDocument();
  });

  it('shows system lines, unnamed authors and agents', async () => {
    mockApi({
      [`GET ${API}/tickets/t1`]: ticketAnswer({
        replies: [
          record({ role: 'system', body: 'Ticket opened by email.' }, { id: 'r1' }),
          record({ author: 'sam@acme.com', role: 'agent', body: 'Looking into it.' }, { id: 'r2' }),
        ],
      }, { channel: null }),
    });
    detail();
    expect(await screen.findByText('Ticket opened by email.')).toBeInTheDocument();
    expect(screen.getByText(/^Someone ·/)).toBeInTheDocument();
    expect(screen.getByText(/^sam@acme.com ·/)).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('shows a ticket that cannot be loaded', async () => {
    mockApi({ [`GET ${API}/tickets/t1`]: { status: 404, body: { error: 'No such ticket' } } });
    detail();
    expect(await screen.findByText('No such ticket')).toBeInTheDocument();
  });

  it('keeps the reply when sending fails', async () => {
    mockApi({ [`GET ${API}/tickets/t1`]: ticketAnswer(), [`POST ${API}/tickets/t1/replies`]: { status: 503, body: { error: 'Mail is down' } } });
    detail();
    fireEvent.change(await screen.findByLabelText('Reply'), { target: { value: 'We are on it.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Mail is down')).toBeInTheDocument();
    expect(screen.getByLabelText('Reply')).toHaveValue('We are on it.');
  });

  it('changes status, priority, category and assignee', async () => {
    const api = mockApi({
      [`GET ${API}/tickets/t1`]: ticketAnswer({}, { assignee: 'agent@acme.com' }),
      [`POST ${API}/tickets/t1/status`]: ticketAnswer({}, { assignee: 'agent@acme.com', status: 'resolved' }),
      [`POST ${API}/tickets/t1/triage`]: ({ body }: { body: unknown }) => ticketAnswer({}, { assignee: 'agent@acme.com', ...(body as Record<string, unknown>) }),
    });
    detail();
    expect(await screen.findByLabelText('Assignee')).toHaveValue('agent@acme.com');
    expect(screen.queryByRole('button', { name: 'Assign to me' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Resolved' }));
    await waitFor(() => expect(api.to(`POST ${API}/tickets/t1/status`)).toHaveLength(1));
    await userEvent.click(screen.getByLabelText('Priority'));
    await userEvent.click(await screen.findByRole('option', { name: 'Urgent' }));
    await waitFor(() => expect(api.to(`POST ${API}/tickets/t1/triage`)).toHaveLength(1));
    await userEvent.click(screen.getByLabelText('Category'));
    await userEvent.click(await screen.findByRole('option', { name: 'Safety' }));
    await waitFor(() => expect(api.to(`POST ${API}/tickets/t1/triage`)).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(api.to(`POST ${API}/tickets/t1/triage`)).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Assignee'), { target: { value: 'sam@acme.com' } });
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByRole('button', { name: 'Assign to me' })).toBeInTheDocument();
    expect(screen.getByLabelText('Assignee')).toHaveValue('sam@acme.com');
    expect(api.to(`POST ${API}/tickets/t1/status`)[0]?.body).toEqual({ status: 'resolved' });
    expect(api.to(`POST ${API}/tickets/t1/triage`).map((c) => c.body)).toEqual([
      { priority: 'urgent' }, { category: 'safety' }, { assignee: 'agent@acme.com' }, { assignee: 'sam@acme.com' },
    ]);
  }, 20000);

  it('checks the rating and reason forms, and closes them on Cancel', async () => {
    const api = mockApi({
      [`GET ${API}/tickets/t1`]: ticketAnswer({ reopen: { days: 3, deadline: null, expired: false } }, { status: 'closed' }),
      [`POST ${API}/tickets/t1/feedback`]: ticketAnswer({}, { status: 'closed', rating: 5, feedback: 'Great' }),
    });
    detail();
    await userEvent.click(await screen.findByRole('button', { name: 'Record rating' }));
    let dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Rating must be 1-5')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'x'.repeat(501) } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    expect(await within(dialog).findByText('Use at most 500 characters')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${API}/tickets/t1/reopen`)).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Record rating' }));
    dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Rating (1-5)'), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByLabelText('Comment'), { target: { value: 'Great' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('5/5 · Great')).toBeInTheDocument();
    expect(api.to(`POST ${API}/tickets/t1/feedback`)[0]?.body).toEqual({ rating: 5, comment: 'Great' });
  }, 20000);
});
