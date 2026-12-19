import { dates, formatDate, formatDateTime, formatMoney } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Cancellations } from './Cancellations.tsx';
import type { Difference, MonthRow, OwedOrder } from './desk.ts';
import { admin, definition, FIN, member, noSteps, toast } from './fixtures.ts';
import { leftToAsk, OrderRefunds } from './OrderRefunds.tsx';
import { Reconcile } from './Reconcile.tsx';
import { ThisMonth } from './ThisMonth.tsx';

vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

const owed = (over: Partial<OwedOrder> = {}): OwedOrder => ({
  key: 'cancelled:o1', kind: 'cancelled', order: 'o1', number: 'SO-1', owed: 500, customer: 'Kiran', email: 'kiran@mail.in', items: 'Vase x 2', reason: 'Too late', since: '2026-12-01T10:00:00Z',
  days: 18, stuck: true, paid: 500, refunded: 0, asked: [], ...over,
});
const asked = [{ id: 'r1', reference: 'REF-1', status: 'requested', amount: 120 }];

describe('OrderRefunds', () => {
  const list = `GET ${FIN}/order-refunds`;
  const refund = `POST ${FIN}/order-refunds/${encodeURIComponent('cancelled:o1')}/refund`;
  const rows = [owed(), owed({ key: 'return:o2', kind: 'return', number: 'SO-2', customer: '', reason: '', days: 1, stuck: false, owed: 120, asked }), owed({ key: 'cancelled:o3', number: 'SO-3', customer: '', email: '', days: 1, stuck: true })];
  const answer = { count: 3, owed: 1120, stuck: 2, rows };

  it('lists what is owed on orders, stuck ones marked', async () => {
    expect(leftToAsk(rows[1]!)).toBe(0);
    const api = mockApi({ [list]: answer });
    renderPage(<OrderRefunds title="Order refunds" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'To refund' });
    expect(within(table).getByText('Goods came back')).toBeInTheDocument();
    expect(within(table).getByText('Stuck for 18 days')).toBeInTheDocument();
    expect(within(table).getByText('Stuck for 1 day')).toBeInTheDocument();
    expect(within(table).getByText('Requested')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Refund order/ })).not.toBeInTheDocument();
    expect(api.to(list)[0]?.query.get('today')).toBe(dates.todayKey());
    await userEvent.click(screen.getByLabelText('Only stuck ones'));
    expect(within(table).queryByText('SO-2')).not.toBeInTheDocument();
  });

  it('says when nothing waits, and nothing is stuck', async () => {
    mockApi({ [list]: { count: 0, owed: 0, stuck: 0, rows: [] } });
    renderPage(<OrderRefunds title="Order refunds" />, { session: admin, definition });
    expect(await screen.findByText('No customer waits for money of an order.')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Only stuck ones'));
    expect(screen.getByText('Nothing is stuck.')).toBeInTheDocument();
  });

  it('asks for a refund once, with an amount and a reason', async () => {
    const api = mockApi({ [list]: answer, [refund]: { refunds: [], repeated: false } });
    renderPage(<OrderRefunds title="Order refunds" />, { session: admin, definition });
    const start = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Refund order SO-1' }));
      return screen.findByRole('dialog', { name: 'Refund order SO-1' });
    };
    const send = (dialog: HTMLElement) => userEvent.click(within(dialog).getByRole('button', { name: 'Ask for the refund' }));
    let dialog = await start();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    dialog = await start();
    await userEvent.clear(within(dialog).getByLabelText('Amount'));
    await send(dialog);
    expect(await within(dialog).findByText('Enter an amount greater than 0.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Amount'), '300');
    await userEvent.clear(within(dialog).getByLabelText('Reason'));
    await send(dialog);
    expect(await within(dialog).findByText('Say why this is refunded.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Broken vase');
    await send(dialog);
    await toast('The refund is asked for. Send it from Refunds.');
    expect(api.to(refund)[0]?.body).toEqual({ requestId: expect.stringMatching(/.{20,}/) as string, amount: 300, note: 'Broken vase' });
    expect(api.to(list)).toHaveLength(2);
    api.set(refund, { refunds: [], repeated: true });
    await send(await start());
    await toast('This refund was already asked for.');
  }, 30_000);
});

describe('Cancellations', () => {
  const path = `GET ${FIN}/cancellations`;

  it('adds up the cancellations of a period by month and reason', async () => {
    const rows = [
      { id: '1', from: 'order', what: 'SO-1', customer: 'Kiran', reason: 'Too late', day: '2026-12-01', paid: 500, back: 400, kept: 100, waiting: 0 },
      { id: '1', from: 'refund', what: 'REF-2', customer: null, reason: null, day: '2026-11-02', paid: 90, back: 0, kept: 0, waiting: 90 },
    ];
    const api = mockApi({ [path]: { count: 2, paid: 590, back: 400, waiting: 90, kept: 100, byMonth: [{ key: '2026-11', count: 1, total: 90 }, { key: '2026-12', count: 1, total: 500 }], byReason: [{ key: 'Too late', count: 1, total: 500 }], rows } });
    renderPage(<Cancellations title="Cancellations" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Each cancellation' });
    expect(within(table).getByText('Order SO-1')).toBeInTheDocument();
    expect(within(table).getByText('Refund REF-2')).toBeInTheDocument();
    expect(within(table).getAllByText('—').length).toBeGreaterThan(0);
    expect(api.to(path)[0]?.query.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(api.to(path).at(-1)?.query.get('from')).toBe('2026-01-01'));
  });

  it('says when nothing was cancelled, and shows a failed load', async () => {
    const api = mockApi({ [path]: { count: 0, paid: 0, back: 0, waiting: 0, kept: 0, byMonth: [], byReason: [], rows: [] } });
    const first = renderPage(<Cancellations title="Cancellations" />, { session: member, definition });
    expect(await screen.findByText('Nothing was cancelled in this period.')).toBeInTheDocument();
    first.unmount();
    api.set(path, { status: 500, body: { error: 'Orders are down.' } });
    renderPage(<Cancellations title="Cancellations" />, { session: member, definition });
    expect(await screen.findByText('Orders are down.')).toBeInTheDocument();
  });
});

describe('Reconcile', () => {
  const path = `GET ${FIN}/reconcile`;
  const row = (over: Partial<Difference> = {}): Difference => ({ key: 'k1', kind: 'payment', from: 'shop', number: 'SO-1', reported: 500, recorded: 450, difference: 50, payment: 'p1', since: '2026-12-01T10:00:00Z', note: null, ...over });
  const note = { text: 'Paid in cash', by: 'priya@acme.com', at: '2026-12-02T10:00:00Z' };

  it('shows the differences, explains one and opens its payment', async () => {
    const explain = `POST ${FIN}/reconcile/explain`;
    const payment = { record: record({ reference: 'PAY-1', status: 'success', total: 450 }, { id: 'p1' }), free: 0, invoices: [], refunds: [], cases: [], asked: [], story: [], progress: noSteps };
    const api = mockApi({
      [path]: { open: [row(), row({ key: 'k2', kind: 'waiting', from: 'finance', number: 'PAY-9', reported: null, difference: null, payment: null })], explained: [row({ key: 'k3', kind: 'refund', from: 'client', number: 'C-3', note })], gap: 50, checked: 12 },
      [`GET ${FIN}/payments/p1`]: payment, [explain]: { open: [], explained: [], gap: 0, checked: 12 },
    });
    renderPage(<Reconcile title="Reconcile" />, { session: admin, definition });
    const table = await screen.findByRole('table', { name: 'To look at' });
    expect(within(table).getByText('No answer about the payment')).toBeInTheDocument();
    expect(within(table).getAllByText(formatDate('2026-12-01'))).toHaveLength(2);
    expect(within(screen.getByRole('table', { name: 'Explained' })).getByText(`Paid in cash (priya@acme.com, ${formatDateTime(note.at)})`)).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Open payment of SO-1' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'PAY-1' })).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const start = async () => {
      await userEvent.click(within(table).getByRole('button', { name: 'Explain SO-1' }));
      return screen.findByRole('dialog', { name: 'Explain SO-1' });
    };
    await userEvent.click(within(await start()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const dialog = await start();
    await userEvent.click(within(dialog).getByRole('button', { name: 'It is right' }));
    expect(await within(dialog).findByText('Say why this is right.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Why it is right'), 'A discount at the till');
    await userEvent.click(within(dialog).getByRole('button', { name: 'It is right' }));
    await toast('Explained.');
    expect(api.to(explain)[0]?.body).toEqual({ key: 'k1', note: 'A discount at the till' });
    expect(api.to(path)).toHaveLength(2);
  }, 30_000);

  it('says when all is recorded; members only look', async () => {
    const api = mockApi({ [path]: { open: [], explained: [], gap: 0, checked: 3 } });
    const first = renderPage(<Reconcile title="Reconcile" />, { session: member, definition });
    expect(await screen.findByText('Everything reported is recorded.')).toBeInTheDocument();
    first.unmount();
    api.set(path, { open: [row({ kind: 'twice' }), row({ key: 'k5', kind: 'unsettled', from: 'gateway', number: 'pay_5', reported: null, difference: null })], explained: [], gap: 0, checked: 3 });
    renderPage(<Reconcile title="Reconcile" />, { session: member, definition });
    expect(await screen.findByText('Looks entered twice')).toBeInTheDocument();
    expect(screen.getByText('pay_5, from the payment gateway')).toBeInTheDocument();
    expect(api.to(path).at(-1)?.query.get('from')).toBeNull();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(api.to(path).at(-1)?.query.get('from')).toBe('2026-01-01'));
    expect(api.to(path).at(-1)?.query.get('to')).toBe(dates.todayKey());
    expect(screen.queryByRole('button', { name: /Explain/ })).not.toBeInTheDocument();
  });
});

describe('ThisMonth', () => {
  it('sets the month beside the same days of the last one, and knows good news from bad', async () => {
    const row = (key: string, value: number, before: number, deltaPct: number | null, money = true): MonthRow => ({ key, value, before, deltaPct, money });
    mockApi({
      [`GET ${FIN}/month`]: {
        from: '2026-12-01', to: '2026-12-19', beforeFrom: '2026-11-01', beforeTo: '2026-11-19',
        rows: [row('received', 500, 400, 25), row('net', 450, 450, 0), row('spent', 200, 100, 100), row('refunded', 50, 100, -50), row('payments', 12, 0, null, false), row('tips', 1, 2, -50)],
      },
    });
    renderPage(<ThisMonth title="This month" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'This month against last month' });
    const cells = (name: string) => within(within(table).getByText(name).closest('tr')!).getAllByRole('cell').map((c) => c.textContent);
    expect(cells('Received')).toEqual(['Received', formatMoney(500), formatMoney(400), '+25%']);
    expect(cells('Payments')).toEqual(['Payments', '12', '0', '—']);
    expect(cells('tips')).toHaveLength(4);
  });
});
