import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HR, M, admin, member, page } from '../fixtures.ts';
import { LeaveRequests, pendingFirst } from './LeaveRequests.tsx';

const approved = record({ employee: 'e2', employeeName: 'Ravi Kumar', leaveType: 'sick', startDate: '2026-12-20', endDate: '2026-12-21', days: 2, status: 'approved' }, { id: 'l1' });
const waiting = record({ employee: 'e1', employeeName: 'Asha Rao', leaveType: 'casual', startDate: '2026-12-01', endDate: '2026-12-01', halfDay: 'first-half', days: 0.5, reason: 'Doctor', status: 'pending' }, { id: 'l2' });
const open = () => renderPage(<LeaveRequests title="Leave requests" />, admin);

describe('Leave requests', () => {
  it('puts waiting requests first', () => {
    expect(pendingFirst([approved, waiting]).map((r) => r.id)).toEqual(['l2', 'l1']);
  });

  it('lists requests with their status and offers decisions only on waiting ones', async () => {
    mockApi({ [`GET ${M('leave')}`]: page([approved, waiting]) });
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Asha Rao')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Waiting')).toBeInTheDocument();
    expect(within(rows[1]!).getByText(/First half/)).toBeInTheDocument();
    expect(within(rows[1]!).getByText('0.5 days')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Approved')).toBeInTheDocument();
    expect(within(rows[2]!).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel leave']);
  });

  it('filters by status', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([waiting]) });
    open();
    await screen.findByText('Asha Rao');
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(screen.getByRole('option', { name: 'Waiting' }));
    await vi.waitFor(() => expect(api.to(`GET ${M('leave')}`).at(-1)!.query.get('f.status')).toBe('pending'));
  });

  it('shows what the manager answered, in the list and when deciding, and filters by it', async () => {
    const answered = record({ ...waiting.values, managerDecision: 'approved', managerBy: 'ravi@acme.com', managerNote: 'Fine by me' }, { id: 'l2' });
    const declined = record({ ...approved.values, status: 'rejected', managerDecision: 'declined' }, { id: 'l5' });
    const api = mockApi({ [`GET ${M('leave')}`]: page([answered, declined]) });
    open();
    const said = 'ravi@acme.com approved it: Fine by me';
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(screen.getByText('The manager declined it')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(within(screen.getByRole('dialog')).getByText(said)).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    api.set(`GET ${M('leave')}`, page([]));
    await userEvent.click(screen.getByLabelText('Manager’s answer'));
    await userEvent.click(screen.getByRole('option', { name: 'Declined' }));
    expect(await screen.findByText('No request matches.')).toBeInTheDocument();
    expect(api.to(`GET ${M('leave')}`).at(-1)!.query.get('f.managerDecision')).toBe('declined');
  });

  it('approves with an optional note', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([waiting]), [`POST ${HR}/leave/l2/decision`]: { leave: waiting } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Approve 0.5 days of Casual for Asha Rao')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/leave/l2/decision`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/leave/l2/decision`)[0]!.body).toEqual({ approve: true });
  });

  it('declines only with a reason', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([waiting]), [`POST ${HR}/leave/l2/decision`]: { leave: waiting } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(within(dialog).getByText('Say why the request is declined')).toBeInTheDocument();
    expect(api.to(`POST ${HR}/leave/l2/decision`)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText('Why it is declined'), 'Quarter close');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/leave/l2/decision`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/leave/l2/decision`)[0]!.body).toEqual({ approve: false, note: 'Quarter close' });
  });

  it('keeps the dialog open with the server’s answer', async () => {
    mockApi({ [`GET ${M('leave')}`]: page([waiting]), [`POST ${HR}/leave/l2/decision`]: { status: 409, body: { error: 'This request was already decided' } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('This request was already decided')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('says when nothing was asked for, and shows load errors', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([]) });
    open();
    expect(await screen.findByText('No leave has been asked for yet.')).toBeInTheDocument();
    api.set(`GET ${M('leave')}`, { status: 500, body: { error: 'Leave is unavailable' } });
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(screen.getByRole('option', { name: 'Declined' }));
    expect(await screen.findByText('Leave is unavailable')).toBeInTheDocument();
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<LeaveRequests title="Leave requests" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('marks unpaid leave', async () => {
    const types = page([record({ name: 'Casual', code: 'casual', paid: true }), record({ name: 'Sick', code: 'sick', paid: false })]);
    mockApi({ [`GET ${M('leave')}`]: page([approved, waiting]), [`GET ${M('leave-types')}`]: types });
    open();
    expect(await screen.findAllByText('Unpaid')).toHaveLength(1);
    expect(screen.getByText('Unpaid').closest('tr')).toHaveTextContent('Ravi Kumar');
  });

  it('searches, turns pages and starts again from the first page', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: { ...page([waiting]), total: 120 } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Go to next page' }));
    await vi.waitFor(() => expect(api.to(`GET ${M('leave')}`).at(-1)!.query.get('page')).toBe('2'));
    api.set(`GET ${M('leave')}`, page([]));
    await userEvent.type(screen.getByLabelText('Search by employee, reason or who decided'), 'asha');
    await vi.waitFor(() => {
      const last = api.to(`GET ${M('leave')}`).at(-1)!.query;
      expect([last.get('q'), last.get('page')]).toEqual(['asha', '1']);
    });
    expect(await screen.findByText('No request matches.')).toBeInTheDocument();
  });

  it('opens filtered from a link, and shows everything again', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([waiting]) });
    renderPage(<LeaveRequests title="Leave requests" />, { ...admin, path: '/o/acme?status=pending' });
    await screen.findByText('Asha Rao');
    expect(api.to(`GET ${M('leave')}`)[0]!.query.get('f.status')).toBe('pending');
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(screen.getByRole('option', { name: 'All' }));
    await vi.waitFor(() => expect(api.to(`GET ${M('leave')}`).at(-1)!.query.get('f.status')).toBeNull());
  });

  it('cancels approved leave only with a reason', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([approved]), [`POST ${HR}/leave/l1/cancel`]: { leave: approved } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel leave' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('The days go back to their balance, and the employee sees your reason.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel leave' }));
    expect(within(dialog).getByText('Say why the leave is cancelled')).toBeInTheDocument();
    expect(api.to(`POST ${HR}/leave/l1/cancel`)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText('Why it is cancelled'), 'Booked twice');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel leave' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/leave/l1/cancel`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/leave/l1/cancel`)[0]!.body).toEqual({ note: 'Booked twice' });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('closes the cancel form of a waiting request without cancelling', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([waiting]) });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel leave' }));
    expect(screen.getByText(/The request is closed without a decision/)).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
