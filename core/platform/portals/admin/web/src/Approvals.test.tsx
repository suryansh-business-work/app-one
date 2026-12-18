import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { details } from './api.ts';
import { Approvals } from './Approvals.tsx';
import { definition, ADMIN, M, member, owner } from './fixtures.ts';

const laptop = record(
  { title: 'New laptop', type: 'purchase', status: 'pending', requestedBy: 'ravi@acme.com', sourcePortal: 'finance', details: 'Amount: ₹82,000\nVendor: Dell' },
  { id: 'a1', version: 2 },
);
const mine = record({ title: 'Access to HR', type: 'access', status: 'pending', requestedBy: 'owner@acme.com' }, { id: 'a2' });
const denied = record({ title: 'Old request', type: 'other', status: 'denied', reviewedBy: 'owner@acme.com', reviewNotes: 'Over budget' }, { id: 'a3' });
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const page = (session = owner) => renderPage(<Approvals title="Approvals" />, { definition, session });

describe('Approvals', () => {
  it('parses detail lines', () => {
    expect(details('Amount: ₹12,000\n\nVendor:  Dell \nfree text')).toEqual([['Amount', '₹12,000'], ['Vendor', 'Dell'], ['', 'free text']]);
    expect(details(undefined)).toEqual([]);
  });

  it('lists pending requests and filters by status', async () => {
    const api = mockApi({ [`GET ${M}/approvals`]: (c: { query: URLSearchParams }) => pageOf(c.query.get('f.status') === 'denied' ? [denied] : c.query.get('f.status') ? [laptop] : []) });
    page();
    expect(await screen.findByText('New laptop')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.status')).toBe('pending');
    await userEvent.click(screen.getByRole('button', { name: 'Denied' }));
    expect(await screen.findByText('Old request')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(await screen.findByText('No requests here.')).toBeInTheDocument();
  });

  it('says when nothing waits', async () => {
    mockApi({ [`GET ${M}/approvals`]: pageOf([]) });
    page();
    expect(await screen.findByText('Nothing is waiting for a decision.')).toBeInTheDocument();
  });

  it('needs a reason to deny, then sends the decision', async () => {
    const api = mockApi({ [`GET ${M}/approvals`]: pageOf([laptop]), [`POST ${ADMIN}/approvals/a1/decide`]: laptop });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New laptop' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('₹82,000')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deny' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deny request' }));
    expect(await within(dialog).findByText('Say why the request is denied')).toBeInTheDocument();
    expect(api.to(`POST ${ADMIN}/approvals/a1/decide`)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText('Reason'), '  Over budget ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deny request' }));
    await screen.findByText('New laptop');
    expect(api.to(`POST ${ADMIN}/approvals/a1/decide`)[0]?.body).toEqual({ decision: 'deny', notes: 'Over budget', version: 2 });
  });

  it('approves without notes', async () => {
    const api = mockApi({ [`GET ${M}/approvals`]: pageOf([laptop]), [`POST ${ADMIN}/approvals/a1/decide`]: laptop });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New laptop' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve request' }));
    await screen.findByText('New laptop');
    expect(api.to(`POST ${ADMIN}/approvals/a1/decide`)[0]?.body).toEqual({ decision: 'approve', notes: null, version: 2 });
  });

  it('shows a server refusal in the dialog', async () => {
    mockApi({
      [`GET ${M}/approvals`]: pageOf([laptop]),
      [`POST ${ADMIN}/approvals/a1/decide`]: { status: 409, body: { error: 'This request has already been reviewed' } },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New laptop' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve request' }));
    expect(await screen.findByText('This request has already been reviewed')).toBeInTheDocument();
  });

  it('does not let anyone decide their own request', async () => {
    mockApi({ [`GET ${M}/approvals`]: pageOf([mine]) });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Access to HR' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('You cannot approve your own request. Another admin has to review it.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument();
  });

  it('lets members read but not decide', async () => {
    mockApi({ [`GET ${M}/approvals`]: pageOf([laptop]) });
    page(member);
    await userEvent.click(await screen.findByRole('button', { name: 'New laptop' }));
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument();
    expect(screen.getByText('Only organization owners and admins can change this. You can look but not edit.')).toBeInTheDocument();
  });
});

describe('Approvals, more cases', () => {
  const reviewed = record(
    {
      title: 'Conference trip', type: 'expense', status: 'approved', requestedBy: 'ravi@acme.com', sourcePortal: 'hr', subjectName: 'Ravi', subjectEmail: 'ravi@acme.com',
      dueDate: '2026-04-10', reviewedBy: 'owner@acme.com', reviewedAt: '2026-04-02T10:00:00Z', reviewNotes: 'Enjoy', summary: 'Two days in Pune',
      details: 'Hotel: Taj\nbring receipts', attachment: { id: 'f1', name: 'quote.pdf', mime: 'application/pdf', size: 10 },
    },
    { id: 'a4' },
  );
  const odd = record({ title: 'Odd one', type: 'travel', status: 'parked' }, { id: 'a5', createdBy: 'system@acme.com' });
  const blank = record({ title: 'No status', subjectEmail: 'x@acme.com' }, { id: 'a6' });

  it('shows a failed list', async () => {
    mockApi({ [`GET ${M}/approvals`]: { status: 500, body: { error: 'Approvals are down' } } });
    page();
    expect(await screen.findByText('Approvals are down')).toBeInTheDocument();
  });

  it('shows everything about a reviewed request, and closes it', async () => {
    mockApi({ [`GET ${M}/approvals`]: pageOf([reviewed]) });
    page();
    const row = (await screen.findByRole('button', { name: 'Conference trip' })).closest('tr')!;
    expect(within(row).getByText('Expense')).toBeInTheDocument();
    expect(within(row).getByText('Approved')).toBeInTheDocument();
    expect(within(row).queryByText('—')).not.toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Conference trip' }));
    const dialog = screen.getByRole('dialog');
    for (const t of ['Ravi · ravi@acme.com', 'Two days in Pune', 'Taj', 'bring receipts', 'Note', 'Enjoy', 'owner@acme.com', 'Reviewed on', 'Due']) {
      expect(within(dialog).getByText(t)).toBeInTheDocument();
    }
    expect(within(dialog).getByRole('link', { name: 'quote.pdf' })).toHaveAttribute('href', expect.stringContaining('f1'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a denial note as a warning', async () => {
    mockApi({ [`GET ${M}/approvals`]: pageOf([denied, record({ title: 'Quiet denial', status: 'denied' }, { id: 'a7' })]) });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Old request' }));
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Over budget');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Quiet denial' }));
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows unknown types and statuses as they are, and who made the record', async () => {
    mockApi({ [`GET ${M}/approvals`]: pageOf([odd, blank]) });
    page();
    const row = (await screen.findByRole('button', { name: 'Odd one' })).closest('tr')!;
    expect(within(row).getByText('travel')).toBeInTheDocument();
    expect(within(row).getByText('parked')).toBeInTheDocument();
    expect(within(row).getByText('system@acme.com')).toBeInTheDocument();
    const blankRow = screen.getByRole('button', { name: 'No status' }).closest('tr')!;
    expect(within(blankRow).getByText('Pending')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Odd one' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('travel')).toBeInTheDocument();
    expect(within(dialog).getByText('system@acme.com')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'No status' }));
    expect(within(screen.getByRole('dialog')).getByText('x@acme.com')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve request' })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
