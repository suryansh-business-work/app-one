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
    expect(within(rows[2]!).queryByRole('button')).not.toBeInTheDocument();
  });

  it('filters by status', async () => {
    const api = mockApi({ [`GET ${M('leave')}`]: page([waiting]) });
    open();
    await screen.findByText('Asha Rao');
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(screen.getByRole('option', { name: 'Waiting' }));
    await vi.waitFor(() => expect(api.to(`GET ${M('leave')}`).at(-1)!.query.get('f.status')).toBe('pending'));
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
});
