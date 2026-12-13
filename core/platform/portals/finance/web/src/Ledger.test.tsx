import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Options } from './api.ts';
import { admin, definition, FIN, M } from './fixtures.ts';
import { choices, Ledger } from './Ledger.tsx';

const opt = (kind: string, key: string, label: string, active = true) => ({ kind, key, label, active, sortOrder: 1, id: null, builtIn: true });
const options: Options = {
  category: [opt('category', 'TRANSPORT', 'Transport'), opt('category', 'RENT', 'Rent', false)],
  'payment-method': [opt('payment-method', 'UPI', 'UPI')],
  'compensation-method': [opt('compensation-method', 'BANK_TRANSFER', 'Bank transfer')],
  'related-type': [opt('related-type', 'CLIENT', 'Client')],
};
const refunds = JSON.stringify([{ id: 'x1', date: '2026-12-03', amount: 250, note: 'Part back', at: '' }]);
const entry = record({ description: 'Cab to client', date: '2026-12-02', category: 'TRANSPORT', amount: 1000, paymentMethod: 'UPI', paidBy: 'Dev',
  compensationStatus: 'partial', compensatedAmount: 400, refunds, refundTotal: 250, netAmount: 750 }, { id: 'l1', version: 4 });
const dashboard = { summary: { count: 1, gross: 1000, refunds: 250, net: 750, byCategory: [] }, dashboard: { count: 1, total: 1000, byStatus: {}, totalCompensation: 400, pendingCompensation: 600, currentMonth: 1000, previousMonth: 0, byCategory: [], byRelatedType: [], byCompensationMethod: [] } };
const page = () => renderPage(<Ledger title="Ledger" />, { session: admin, definition });
const routes = (over: Record<string, unknown> = {}) => ({
  [`GET ${M('ledger')}`]: { items: [entry], total: 1, page: 1, pageSize: 100 },
  [`GET ${FIN}/expense-options`]: options,
  [`GET ${FIN}/ledger/dashboard`]: dashboard,
  ...over,
});

describe('Ledger', () => {
  it('offers active options, and the one a record already holds', () => {
    expect(choices(options, 'category').map((o) => o.key)).toEqual(['TRANSPORT']);
    expect(choices(options, 'category', 'RENT').map((o) => o.key)).toEqual(['TRANSPORT', 'RENT']);
    expect(choices(null, 'category', 'OLD')).toEqual([{ key: 'OLD', label: 'OLD' }]);
  });

  it('shows the spend, the net and what is owed back', async () => {
    mockApi(routes());
    page();
    expect(await screen.findByText('Cab to client')).toBeInTheDocument();
    expect(screen.getByText('Partly paid back')).toBeInTheDocument();
    expect(await screen.findByText('Still owed back')).toBeInTheDocument();
  });

  it('checks a new expense and sends it to the ledger route', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/ledger`]: { record: entry } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New expense' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Say what it was for.')).toBeInTheDocument();
    expect(within(dialog).getByText('Pick a category.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What was it for'), 'Team lunch');
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '600');
    await userEvent.click(within(dialog).getByLabelText('Category'));
    await userEvent.click(screen.getByRole('option', { name: 'Transport' }));
    await userEvent.click(within(dialog).getByLabelText('Paid with'));
    await userEvent.click(screen.getByRole('option', { name: 'UPI' }));
    await userEvent.type(within(dialog).getByLabelText('Paid back so far (₹)'), '700');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Cannot be more than the expense.')).toBeInTheDocument();
    const back = within(dialog).getByLabelText('Paid back so far (₹)');
    await userEvent.clear(back);
    await userEvent.type(back, '100');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'New expense' });
    expect(api.to(`POST ${FIN}/ledger`)[0]?.body).toMatchObject({ description: 'Team lunch', amount: 600, category: 'TRANSPORT', paymentMethod: 'UPI', compensatedAmount: 100, compensationRejected: false });
  });

  it('edits with the version and refuses an amount below the refunds', async () => {
    const api = mockApi(routes({ [`PUT ${FIN}/ledger/l1`]: { record: entry } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    const amount = within(dialog).getByLabelText('Amount (₹)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '200');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Cannot be less than the refunds already recorded.')).toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '1200');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'New expense' });
    expect(api.to(`PUT ${FIN}/ledger/l1`)[0]?.body).toMatchObject({ amount: 1200, version: 4, compensatedAmount: 400 });
  });

  it('adds a refund up to what is left, and removes one', async () => {
    const api = mockApi(routes({
      [`POST ${FIN}/ledger/l1/refunds`]: { record: entry },
      [`DELETE ${FIN}/ledger/l1/refunds/x1`]: { record: entry },
    }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Refunds' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Part back')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Refund amount (₹)'), '800');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add refund' }));
    expect(await within(dialog).findByText('Refund cannot exceed the remaining expense amount.')).toBeInTheDocument();
    const amount = within(dialog).getByLabelText('Refund amount (₹)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '100');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add refund' }));
    await within(dialog).findByLabelText('Refund amount (₹)');
    expect(api.to(`POST ${FIN}/ledger/l1/refunds`)[0]?.body).toMatchObject({ amount: 100, note: '' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(api.to(`DELETE ${FIN}/ledger/l1/refunds/x1`)).toHaveLength(1);
  });

  it('shows an empty ledger', async () => {
    mockApi(routes({ [`GET ${M('ledger')}`]: { items: [], total: 0, page: 1, pageSize: 100 } }));
    page();
    expect(await screen.findByText('No expense recorded yet.')).toBeInTheDocument();
  });

  it('shows an entry with no amount or payer, a category no option names, and zero totals when they fail to load', async () => {
    const bare = record({ description: 'Stamp paper', date: '2026-12-04', category: 'OLD_CAT' }, { id: 'l2', version: 1 });
    const api = mockApi(routes({
      [`GET ${M('ledger')}`]: { items: [bare], total: 1, page: 1, pageSize: 100 },
      [`GET ${FIN}/ledger/dashboard`]: { status: 500, body: { error: 'Totals are down.' } },
      [`PUT ${FIN}/ledger/l2`]: { record: bare },
    }));
    page();
    const row = (await screen.findByText('Stamp paper')).closest('tr')!;
    expect(within(row).getByText('OLD_CAT')).toBeInTheDocument();
    expect(within(row).getAllByRole('cell')[3]).toHaveTextContent('—');

    await userEvent.click(within(row).getByRole('button', { name: 'Refunds' }));
    expect(within(screen.getByRole('dialog')).getByText('No refund received yet.')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Amount (₹)')).toHaveValue('');
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '50');
    await userEvent.click(within(dialog).getByLabelText('Paid with'));
    await userEvent.click(screen.getByRole('option', { name: 'UPI' }));
    await userEvent.click(within(dialog).getByLabelText('Will not be paid back'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`PUT ${FIN}/ledger/l2`)[0]?.body).toMatchObject({ amount: 50, category: 'OLD_CAT', paymentMethod: 'UPI', compensatedAmount: 0, compensationRejected: true, version: 1 });
  }, 20_000);

  it('closes a new expense on Cancel without saving', async () => {
    const api = mockApi(routes());
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New expense' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('adds a refund with its date and note to an entry whose refunds have no note', async () => {
    const quiet = JSON.stringify([{ id: 'x2', date: '2026-12-03', amount: 100, note: '', at: '' }]);
    const noted = record({ description: 'Printer', date: '2026-12-02', category: 'TRANSPORT', amount: 1000, refunds: quiet, refundTotal: 100 }, { id: 'l3', version: 2 });
    const api = mockApi(routes({ [`GET ${M('ledger')}`]: { items: [noted], total: 1, page: 1, pageSize: 100 }, [`POST ${FIN}/ledger/l3/refunds`]: { record: noted } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Refunds' }));
    const dialog = screen.getByRole('dialog');
    const list = within(dialog).getByRole('list', { name: 'Refunds' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    const day = within(dialog).getByLabelText('Refund date');
    await userEvent.clear(day);
    await userEvent.type(day, '2026-12-06');
    await userEvent.type(within(dialog).getByLabelText('Refund amount (₹)'), '50');
    await userEvent.type(within(dialog).getByLabelText('Note'), ' Vendor credit ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add refund' }));
    await waitFor(() => expect(api.to(`POST ${FIN}/ledger/l3/refunds`)).toHaveLength(1));
    expect(api.to(`POST ${FIN}/ledger/l3/refunds`)[0]?.body).toEqual({ date: '2026-12-06', amount: 50, note: 'Vendor credit' });
  }, 20_000);

  it('shows a failed load with a retry', async () => {
    mockApi(routes({ [`GET ${M('ledger')}`]: { status: 500, body: { error: 'The ledger is down.' } } }));
    page();
    expect(await screen.findByText('The ledger is down.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
