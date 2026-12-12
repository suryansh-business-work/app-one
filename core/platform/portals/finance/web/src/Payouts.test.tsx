import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, byStatus, definition, FIN, M, member, settingsAnswer } from './fixtures.ts';
import { Payouts } from './Payouts.tsx';

const pending = record({ payee: 'Studio Nine', kind: 'partner', collected: 4000, amountRequested: 5000, status: 'pending' }, { id: 'p1' });
const approved = record({ payee: 'Kiln Co', kind: 'supplier', amountRequested: 900, approvedAmount: 900, status: 'approved' }, { id: 'p2' });
const page = (session = admin) => renderPage(<Payouts title="Payouts" />, { session, definition });
const routes = (over: Record<string, unknown> = {}) => ({
  [`GET ${M('payouts')}`]: byStatus({ pending: [pending], approved: [approved] }),
  [`GET ${FIN}/settings`]: settingsAnswer(),
  ...over,
});

describe('Payouts', () => {
  it('lists what waits for review and what waits to be paid', async () => {
    mockApi(routes());
    page();
    const review = await screen.findByRole('table', { name: 'Waiting for review' });
    expect(within(review).getByText('Studio Nine')).toBeInTheDocument();
    expect(within(review).getByRole('button', { name: 'Review' })).toBeInTheDocument();
    const toPay = await screen.findByRole('table', { name: 'Approved, to pay' });
    expect(within(toPay).getByText('Kiln Co')).toBeInTheDocument();
  });

  it('lets members see but not decide', async () => {
    mockApi(routes());
    page(member);
    await screen.findByRole('table', { name: 'Waiting for review' });
    expect(screen.getByText('Only an owner or admin of the organization can make these decisions.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument();
  });

  it('asks who funds a shortfall before approving it', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/payouts/p1/review`]: { record: pending } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/1,000.00 more than was collected/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByText('Say who funds the shortfall (at least 10 characters).')).toBeInTheDocument();
    expect(api.to(`POST ${FIN}/payouts/p1/review`)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText('Who funds the shortfall'), 'Marketing budget covers it');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await screen.findByRole('table', { name: 'Waiting for review' });
    expect(api.to(`POST ${FIN}/payouts/p1/review`)[0]?.body).toEqual({
      status: 'approved', approvalType: 'full', approvedAmount: null, approvalReason: '', fundingNote: 'Marketing budget covers it',
    });
  });

  it('needs a reason to reject', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/payouts/p1/review`]: { record: pending } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Decision'));
    await userEvent.click(screen.getByRole('option', { name: 'Reject' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(api.to(`POST ${FIN}/payouts/p1/review`)).toHaveLength(0);
  });

  it('records a payout with its bank reference', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/payouts/p2/paid`]: { record: approved } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Record payout' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    expect(await within(dialog).findByText('Enter the bank reference (UTR).')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Bank reference (UTR)'), 'UTR123');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    await screen.findByRole('table', { name: 'Waiting for review' });
    expect(api.to(`POST ${FIN}/payouts/p2/paid`)[0]?.body).toEqual({ outcome: 'paid', reference: 'UTR123', note: '' });
  });

  it('shows the payout schedule and saves it for admins', async () => {
    const api = mockApi(routes({ [`PUT ${FIN}/settings`]: settingsAnswer({ partnerPayoutMode: 'weekly' }) }));
    page();
    const time = await screen.findByLabelText('Payout time');
    await userEvent.clear(time);
    await userEvent.type(time, '25:00');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Use a 24-hour time, like 18:00.')).toBeInTheDocument();
    await userEvent.clear(time);
    await userEvent.type(time, '17:30');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/settings`)[0]?.body).toEqual({ partnerPayoutMode: 'immediate', supplierPayoutMode: 'immediate', payoutDay: 'mon', payoutTime: '17:30' });
  });
});
