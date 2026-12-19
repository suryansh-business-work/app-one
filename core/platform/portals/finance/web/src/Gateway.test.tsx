import { formatDateTime, formatMoney } from '@dashapp/platform-ui';
import { checkForm, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { GatewayPage, ReadyRow, Sent, Settlement } from './desk.ts';
import { admin, definition, FIN, member, toast } from './fixtures.ts';
import { Gateway, RULES } from './Gateway.tsx';

const AT = '2026-12-02T10:00:00Z';
const PAGE = `GET ${FIN}/gateway`;
const READY = `GET ${FIN}/gateway/ready`;
const SEND = `POST ${FIN}/gateway/send`;
const SAVE = `PUT ${FIN}/gateway`;
const SETTLED = `GET ${FIN}/settlements`;

const sent = (id: string, over: Partial<Sent> = {}): Sent => ({
  id, kind: 'payout', module: 'withdrawals', record: 'w1', who: 'Asha Rao', amount: 900, at: AT, by: 'priya@acme.com', status: 'paid', error: null, reference: 'UTR1', ...over,
});
const answer = (over: Partial<GatewayPage> = {}): GatewayPage => ({
  settings: { refunds: 'ask', payouts: 'ask', payoutLimit: 5000, dayLimit: 8000, bookFees: true }, keyed: true, heard: true, problem: null, problemAt: null, today: { count: 2, total: 900 }, recent: [], ...over,
});
const off = { refunds: 'off', payouts: 'off', payoutLimit: 0, dayLimit: 0, bookFees: true } as const;
const row = (id: string, over: Partial<ReadyRow> = {}): ReadyRow => ({ module: 'withdrawals', id, who: 'Asha Rao', amount: 900, status: 'approved', dueOn: '2026-12-01', why: null, ...over });
const rows = [row('w1'), row('r1', { module: 'refunds', who: null, amount: 50, dueOn: null }), row('w2', { who: 'Om', amount: null, why: 'One payout may be up to ₹5,000.' })];
const settlement: Settlement = { id: 'setl_1', provider: 'Razorpay', at: AT, currency: 'INR', bankReference: 'N1', payments: 2, paid: 2000, fee: 47.2, tax: 7.2, refunds: 100, total: 1852.8 };
const routes = (over: Record<string, unknown> = {}) => ({ [PAGE]: answer(), [READY]: { rows }, [SETTLED]: { rows: [] }, ...over });
const page = (session = admin) => renderPage(<Gateway title="Payment gateway" />, { session, definition });

describe('Gateway', () => {
  it('needs limits once payouts go through it', () => {
    const errors = (over: object) => checkForm(RULES, { refunds: 'off', payouts: 'ask', payoutLimit: '10', dayLimit: '20', bookFees: true, ...over }).errors;
    expect(errors({})).toEqual({});
    expect(errors({ payouts: 'off', payoutLimit: '', dayLimit: '' })).toEqual({});
    expect(errors({ payoutLimit: '', dayLimit: '0' })).toEqual({ payoutLimit: 'Enter an amount greater than 0.', dayLimit: 'Enter an amount greater than 0.' });
    expect(errors({ dayLimit: '5' })).toEqual({ dayLimit: 'Not less than the limit of one payout.' });
  });

  it('switches it on with limits', async () => {
    const api = mockApi(routes({ [PAGE]: answer({ settings: off, heard: false, today: { count: 0, total: 0 } }), [READY]: { rows: [] }, [SAVE]: answer() }));
    page();
    const form = await screen.findByRole('form', { name: 'What goes through the gateway' });
    expect(screen.getByText(/^The gateway has not told of a payment yet/)).toBeInTheDocument();
    expect(await screen.findByText('Nothing approved waits for the gateway.')).toBeInTheDocument();
    expect(screen.getByText('Nothing was sent yet.')).toBeInTheDocument();
    expect(await screen.findByText('The gateway has not told of a settlement yet.')).toBeInTheDocument();
    expect(within(form).queryByLabelText(/One payout up to/)).not.toBeInTheDocument();
    await userEvent.click(within(form).getByLabelText('Payouts'));
    await userEvent.click(await screen.findByRole('option', { name: 'Through the gateway, by itself once approved' }));
    expect(within(form).getByText(/leaves your account without another click/)).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findAllByText('Enter an amount greater than 0.')).toHaveLength(2);
    await userEvent.type(within(form).getByLabelText(/One payout up to/), '5000');
    await userEvent.type(within(form).getByLabelText(/All payouts of a day up to/), '8000');
    await userEvent.click(within(form).getByLabelText(/into the expense ledger/));
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await toast('Saved.');
    expect(api.to(SAVE)[0]?.body).toEqual({ refunds: 'off', payouts: 'auto', payoutLimit: 5000, dayLimit: 8000, bookFees: false });
    await waitFor(() => expect(api.to(READY)).toHaveLength(2));
  }, 40_000);

  it('sends what a person chose, once they said yes, and says what stayed', async () => {
    const api = mockApi(routes({ [SEND]: (call: { body: unknown }) => ((call.body as { module: string }).module === 'refunds' ? { sent: 0, skipped: [{ id: 'r1', why: 'This payment is refunded already.' }] } : { sent: 1, skipped: [] }) }));
    page();
    const table = await screen.findByRole('table', { name: 'Ready to send' });
    expect(within(table).getByText('One payout may be up to ₹5,000.')).toBeInTheDocument();
    expect(within(table).getAllByRole('checkbox')).toHaveLength(2);
    const choose = (name: string) => userEvent.click(within(table).getByRole('checkbox', { name }));
    const withdrawal = `Send to Asha Rao, ${formatMoney(900)}`;
    expect(screen.getByRole('button', { name: 'Send chosen (0)' })).toBeDisabled();
    await choose(withdrawal);
    await choose(withdrawal);
    await choose(withdrawal);
    await choose(`Send to Nobody named, ${formatMoney(50)}`);
    const start = async (n: number, total: number) => {
      await userEvent.click(screen.getByRole('button', { name: `Send chosen (${n})` }));
      return screen.findByRole('dialog', { name: `Send ${formatMoney(total)}?` });
    };
    await userEvent.click(within(await start(2, 950)).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(SEND)).toHaveLength(0);
    await userEvent.click(within(await start(2, 950)).getByRole('button', { name: 'Send' }));
    await toast('1 on the way. 1 stayed: This payment is refunded already.');
    expect(api.to(SEND).map((c) => c.body)).toEqual([{ module: 'withdrawals', ids: ['w1'] }, { module: 'refunds', ids: ['r1'] }]);
    expect(await screen.findByRole('button', { name: 'Send chosen (0)' })).toBeDisabled();
    await waitFor(() => expect(api.to(PAGE)).toHaveLength(2));

    await choose(withdrawal);
    api.set(SEND, { status: 422, body: { error: 'Payouts of one day may be up to ₹8,000.' } });
    await userEvent.click(within(await start(1, 900)).getByRole('button', { name: 'Send' }));
    await toast('Payouts of one day may be up to ₹8,000.');
  }, 40_000);

  it('shows what went out, what the gateway paid in, and what went wrong', async () => {
    const recent = [
      sent('1'), sent('2', { by: 'finance@events', status: 'unsent', reference: null, error: 'No payment gateway is connected.' }),
      sent('3', { kind: 'account-check', who: '', status: 'processing', reference: null }), sent('4', { kind: 'refund', module: 'refunds', who: 'Kiran', status: 'by-hand' }),
    ];
    mockApi(routes({ [PAGE]: answer({ keyed: false, problem: 'No payment gateway is connected.', recent }), [SETTLED]: { rows: [settlement, { ...settlement, id: 'setl_2', bankReference: null }] } }));
    page();
    const table = await screen.findByRole('table', { name: 'Sent' });
    for (const said of ['Account check', 'Refund', 'By itself', 'Not sent', 'Settled by hand', 'No payment gateway is connected.']) expect(within(table).getByText(said)).toBeInTheDocument();
    expect(within(table).getAllByText(formatDateTime(AT))).toHaveLength(4);
    expect(screen.getAllByText('No payment gateway is connected.')).toHaveLength(2);
    expect(screen.getByText(/has no key to send bank accounts with/)).toBeInTheDocument();
    const bank = await screen.findByRole('table', { name: 'Paid into the bank' });
    expect(within(bank).getByText('Razorpay · setl_1 · N1')).toBeInTheDocument();
    expect(within(bank).getAllByText(formatMoney(1852.8))).toHaveLength(2);
  });

  it('lets members look', async () => {
    const api = mockApi(routes({ [PAGE]: answer({ today: null }) }));
    page(member);
    expect(await screen.findAllByText('Through the gateway, a person sends each')).toHaveLength(2);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByText('Paid out today')).not.toBeInTheDocument();
    expect(api.to(READY)).toHaveLength(0);
  });
});
