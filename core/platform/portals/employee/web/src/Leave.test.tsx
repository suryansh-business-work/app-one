import { dates } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { meAnswer, member, ME } from './fixtures.ts';
import { canCancel, Leave } from './Leave.tsx';

const today = dates.todayKey();
const later = dates.addDays(today, 10);
const mine = record({ summary: 'Wedding', employee: 'asha@acme.com', leaveType: 'casual', startDate: later, endDate: dates.addDays(later, 1), days: 2, status: 'pending' }, { id: 'l1' });
const routes = (over: Record<string, unknown> = {}) => ({
  [`GET ${ME}`]: meAnswer(),
  [`GET ${ME}/records/leave-requests`]: { items: [mine] },
  [`POST ${ME}/leave/preview`]: { days: 1, dates: [[today, 1]], holidays: [] },
  ...over,
});
const page = () => renderPage(<Leave title="Leave" />, { session: member });

describe('Leave', () => {
  it('lets pending and future approved leave be taken back, nothing else', () => {
    const r = (status: string, startDate: string) => record({ status, startDate });
    expect(canCancel(r('pending', '2026-01-01'), '2026-06-01')).toBe(true);
    expect(canCancel(r('approved', '2026-07-01'), '2026-06-01')).toBe(true);
    expect(canCancel(r('approved', '2026-06-01'), '2026-06-01')).toBe(false);
    expect(canCancel(r('rejected', '2026-07-01'), '2026-06-01')).toBe(false);
  });

  it('shows balances and my requests, and no team tab without reports', async () => {
    mockApi(routes());
    page();
    expect(await screen.findByText('Wedding')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Leave balances' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'My team' })).not.toBeInTheDocument();
  });

  it('says so when there are no requests yet', async () => {
    mockApi(routes({ [`GET ${ME}/records/leave-requests`]: { items: [] } }));
    page();
    expect(await screen.findByText('You have not asked for leave yet.')).toBeInTheDocument();
  });

  it('checks the form, previews the days and sends the request', async () => {
    const api = mockApi(routes({ [`POST ${ME}/leave`]: { status: 201, body: { request: mine } } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for leave' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('status')).toHaveTextContent('This costs 1 day.');
    // A last day before the first, and no reason.
    fireEvent.change(within(dialog).getByLabelText('To'), { target: { value: dates.addDays(today, -1) } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to HR' }));
    expect(await within(dialog).findByText('The last day cannot be before the first day')).toBeInTheDocument();
    expect(within(dialog).getByText('Say why you need the leave')).toBeInTheDocument();
    expect(api.to(`POST ${ME}/leave`)).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('To'), { target: { value: today } });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Doctor visit');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to HR' }));
    await screen.findByText('Wedding');
    expect(api.to(`POST ${ME}/leave`)[0]?.body).toEqual({
      summary: 'Doctor visit', leaveType: 'casual', startDate: today, endDate: today, halfDay: null, handover: '',
    });
    expect(api.to(`POST ${ME}/leave/preview`)[0]?.body).toEqual({ leaveType: 'casual', startDate: today, endDate: today, halfDay: null });
  });

  it('shows what the server refuses', async () => {
    mockApi(routes({ [`POST ${ME}/leave`]: { status: 409, body: { error: `You already have leave on ${today}` } } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for leave' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Errand');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to HR' }));
    expect(await within(dialog).findByText(`You already have leave on ${today}`)).toBeInTheDocument();
  });

  it('cancels a pending request', async () => {
    const api = mockApi(routes({ [`POST ${ME}/leave/l1/cancel`]: { request: { ...mine, values: { ...mine.values, status: 'cancelled' } } } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel leave' }));
    await screen.findByText('Wedding');
    expect(api.to(`POST ${ME}/leave/l1/cancel`)).toHaveLength(1);
  });

  it('shows a manager the team tab with their leave', async () => {
    mockApi(routes({
      [`GET ${ME}`]: meAnswer({ reports: 1 }),
      [`GET ${ME}/team`]: {
        members: [{ name: 'Ravi Kumar', email: 'ravi@acme.com', jobTitle: 'Engineer' }],
        leave: [record({ summary: 'Trip', employee: 'ravi@acme.com', employeeName: 'Ravi Kumar', leaveType: 'earned', startDate: later, endDate: later, days: 1, status: 'approved' }, { id: 'l2' })],
      },
    }));
    page();
    await userEvent.click(await screen.findByRole('tab', { name: 'My team' }));
    expect(await screen.findByText('Ravi Kumar, Engineer')).toBeInTheDocument();
    expect(screen.getByText('Trip')).toBeInTheDocument();
  });

  it('hides asking for leave until HR has added the record', async () => {
    mockApi(routes({ [`GET ${ME}`]: meAnswer({ profile: null, balances: null }) }));
    page();
    expect(await screen.findByText('HR has not added your record yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask for leave' })).not.toBeInTheDocument();
  });
});
