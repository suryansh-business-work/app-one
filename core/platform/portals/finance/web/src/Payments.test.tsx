import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, byStatus, definition, FIN, M, member } from './fixtures.ts';
import { leftToRefund, Payments } from './Payments.tsx';

const paid = record({ reference: 'PAY-1', customer: 'Kiran', total: 1180, refundedAmount: 180, status: 'partially-refunded', paidAt: '2026-12-02T10:00:00Z' }, { id: 'p1' });
const page = (session = admin) => renderPage(<Payments title="Payments" />, { session, definition });
const routes = (over: Record<string, unknown> = {}) => ({ [`GET ${M('payments')}`]: byStatus({ 'partially-refunded': [paid] }), ...over });

describe('Payments', () => {
  it('knows what is left to refund', () => {
    expect(leftToRefund(paid)).toBe(1000);
    expect(leftToRefund(record({}, { id: 'p0' }))).toBe(0);
  });

  it('refunds no more than is left, and only with a reason', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/payments/p1/refund`]: { payment: paid, refund: paid } }));
    page();
    const table = await screen.findByRole('table', { name: 'Partly refunded' });
    await userEvent.click(within(table).getByRole('button', { name: 'Refund' }));
    const dialog = screen.getByRole('dialog');
    const amount = within(dialog).getByLabelText('Amount (₹)');
    expect(amount).toHaveValue('1000');
    await userEvent.clear(amount);
    await userEvent.type(amount, '1200');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Refund' }));
    expect(await within(dialog).findByText('At most 1000.00 is left to refund.')).toBeInTheDocument();
    expect(within(dialog).getByText('Say why this is refunded.')).toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '200');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Late delivery');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Refund' }));
    await screen.findByRole('table', { name: 'Partly refunded' });
    expect(api.to(`POST ${FIN}/payments/p1/refund`)[0]?.body).toEqual({ amount: 200, note: 'Late delivery', mode: 'to-source', kind: 'order' });
  });

  it('says when there is nothing yet; members see no refund button', async () => {
    mockApi(routes());
    page(member);
    expect(await screen.findByText('No successful payment yet.')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Partly refunded' });
    expect(within(table).queryByRole('button', { name: 'Refund' })).not.toBeInTheDocument();
  });

  it('names a customer by email or a dash, offers no refund on nothing left, and Cancel closes', async () => {
    const byEmail = record({ reference: 'PAY-2', customerEmail: 'om@mail.in', total: 500, status: 'success', paidAt: '2026-12-03T10:00:00Z' }, { id: 'p2' });
    const nobody = record({ reference: 'PAY-3', status: 'success', paidAt: '2026-12-04T10:00:00Z' }, { id: 'p3' });
    const api = mockApi(routes({ [`GET ${M('payments')}`]: byStatus({ success: [byEmail, nobody] }) }));
    page();
    const table = await screen.findByRole('table', { name: 'Successful payments' });
    expect(within(table).getByText('om@mail.in')).toBeInTheDocument();
    expect(within(within(table).getByText('PAY-3').closest('tr')!).getAllByRole('cell')[1]).toHaveTextContent('—');
    expect(within(table).getAllByRole('button', { name: 'Refund' })).toHaveLength(1);
    await userEvent.click(within(table).getByRole('button', { name: 'Refund' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Amount (₹)')).toHaveValue('500');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
