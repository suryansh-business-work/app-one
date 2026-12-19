import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FailedPayments, storyOf } from './FailedPayments.tsx';
import { admin, byStatus, definition, FIN, M, member, toast, noSteps } from './fixtures.ts';

const open = record({ customer: 'Kiran', amount: 499, verification: 'captured', mode: 'refundable', status: 'open' }, { id: 'f1' });
const closedOut = record({ customer: 'Lata', amount: 99, verification: 'not-captured', mode: 'not-refundable', status: 'open' }, { id: 'f2' });
const approved = record({ customer: 'Om', amount: 250, verification: 'captured', mode: 'refundable', status: 'approved' }, { id: 'f3' });
const page = (session = admin) => renderPage(<FailedPayments title="Failed payments" />, { session, definition });
const routes = (over: Record<string, unknown> = {}) => ({ [`GET ${M('failed-payments')}`]: byStatus({ open: [open, closedOut], approved: [approved] }), ...over });

describe('FailedPayments', () => {
  it('approves a refundable case without a note', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/failed-payments/f1/review`]: { record: open } }));
    page();
    const table = await screen.findByRole('table', { name: 'To review' });
    await userEvent.click(within(table).getAllByRole('button', { name: 'Review' })[0]!);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await screen.findByRole('table', { name: 'To review' });
    expect(api.to(`POST ${FIN}/failed-payments/f1/review`)[0]?.body).toEqual({ decision: 'approved', note: '' });
  });

  it('opens a case with the proof, the payment and what happened', async () => {
    const proof = [{ id: 'f1', name: 'statement.pdf', mime: 'application/pdf', size: 10 }];
    const rich = record({ customer: 'Uma', amount: 80, mode: 'refundable', status: 'open', payment: 'p9', evidence: proof, verification: 'captured' }, { id: 'f9' });
    const payment = { record: record({ reference: 'PAY-9', status: 'success', total: 80, customerEmail: 'uma@example.com' }, { id: 'p9' }), free: 0, invoices: [], refunds: [], cases: [], asked: [], story: [], progress: noSteps };
    const api = mockApi(routes({
      [`GET ${M('failed-payments')}`]: byStatus({ open: [rich], approved: [approved] }), [`GET ${FIN}/payments/p9`]: payment, [`POST ${FIN}/failed-payments/f9/review`]: { record: rich }, [`POST ${FIN}/payments/p9/receipt`]: { sent: true }, [`POST ${FIN}/gateway/ask`]: { asked: true },
    }));
    page();
    const details = async (table: string) => userEvent.click(within(await screen.findByRole('table', { name: table })).getByRole('button', { name: 'Details' }));
    await details('To review');
    const drawer = await screen.findByRole('dialog', { name: 'Uma' });
    expect(within(drawer).getByRole('link', { name: 'statement.pdf' })).toHaveAttribute('href', '/api/o/acme/files/f1');
    expect(within(drawer).getByText('Money captured')).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Ask the gateway' }));
    await toast('The gateway is asked. Its answer shows here by itself.');
    expect(api.to(`POST ${FIN}/gateway/ask`)[0]?.body).toEqual({ module: 'failed-payments', id: 'f9' });
    await userEvent.click(within(drawer).getByRole('button', { name: 'Open the payment' }));
    const paid = await screen.findByRole('dialog', { name: 'PAY-9' });
    const before = api.to(`GET ${M('failed-payments')}`).length;
    await userEvent.click(await within(paid).findByRole('button', { name: 'Email receipt' }));
    await toast('The receipt is on its way.');
    expect(api.to(`GET ${M('failed-payments')}`).length).toBeGreaterThan(before);
    await userEvent.click(within(paid).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'PAY-9' })).not.toBeInTheDocument());
    await userEvent.click(within(drawer).getByRole('button', { name: 'Review' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Review the claim of Uma' })).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/failed-payments/f9/review`)).toHaveLength(1);
    await details('Approved, to refund');
    const other = await screen.findByRole('dialog', { name: 'Om' });
    expect(within(other).getByText('The customer sent no file.')).toBeInTheDocument();
    expect(within(other).getByRole('button', { name: 'Refund' })).toBeInTheDocument();
    await userEvent.click(within(other).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }, 30_000);

  it('compares a case with the books and records what the bank says', async () => {
    const verify = `POST ${FIN}/failed-payments/f2/verify`;
    const evidence = {
      suggested: 'captured', now: null, linked: { id: 'p1', reference: 'PAY-1', status: 'failed' },
      same: [{ id: 'p2', reference: 'PAY-2', total: 99, status: 'success', day: '2026-12-01' }, { id: 'p3', reference: null, total: 99, status: 'pending', day: '2026-12-02' }],
    };
    const api = mockApi(routes({ [`GET ${FIN}/failed-payments/f2/evidence`]: evidence, [verify]: { record: closedOut } }));
    page();
    await userEvent.click(within(await screen.findByRole('table', { name: 'To review' })).getAllByRole('button', { name: 'Details' })[1]!);
    const drawer = await screen.findByRole('dialog', { name: 'Lata' });
    const books = await within(drawer).findByRole('table', { name: 'Payments that could be it' });
    expect(within(books).getByText('PAY-2')).toBeInTheDocument();
    expect(within(drawer).getByText(/Its payment PAY-1/)).toBeInTheDocument();
    const start = async () => {
      await userEvent.click(within(drawer).getByRole('button', { name: 'Record what the bank says' }));
      return screen.findByRole('dialog', { name: 'What the bank says about Lata' });
    };
    await userEvent.click(within(await start()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^What the bank/ })).not.toBeInTheDocument());
    const dialog = await start();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    expect(await within(dialog).findByText('Say where you looked.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Found'));
    await userEvent.click(await screen.findByRole('option', { name: 'Reversed by the bank' }));
    await userEvent.type(within(dialog).getByLabelText('Where you looked'), 'Statement of 3 December');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    await toast('Recorded.');
    expect(api.to(verify)[0]?.body).toEqual({ verification: 'reversed-by-bank', note: 'Statement of 3 December' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }, 20_000);

  it('records what the bank says when the books do not answer', async () => {
    mockApi(routes({ [`GET ${FIN}/failed-payments/f1/evidence`]: { status: 500, body: { error: 'Not now.' } } }));
    page();
    await userEvent.click(within(await screen.findByRole('table', { name: 'To review' })).getAllByRole('button', { name: 'Details' })[0]!);
    const drawer = await screen.findByRole('dialog', { name: 'Kiran' });
    expect(await within(drawer).findByText('Not now.')).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Record what the bank says' }));
    expect(await screen.findByLabelText('Found')).toHaveTextContent('Not captured');
  });

  it('says when no other payment fits', async () => {
    mockApi(routes({ [`GET ${FIN}/failed-payments/f1/evidence`]: { suggested: 'not-captured', now: null, linked: null, same: [] } }));
    page(member);
    await userEvent.click(within(await screen.findByRole('table', { name: 'To review' })).getAllByRole('button', { name: 'Details' })[0]!);
    expect(await screen.findByText('No other payment of this customer has this amount.')).toBeInTheDocument();
  });

  it('tells the story of a decided case', () => {
    const of = (values: Record<string, unknown>) => storyOf(record(values, { id: 'f0' })).map((s) => s.what);
    expect(of({ status: 'open' })).toEqual(['Claim received']);
    expect(of({ status: 'rejected', decidedAt: '2026-12-02T10:00:00Z', decidedBy: 'priya@acme.com', decisionNote: 'No debit' })).toEqual(['Claim received', 'Rejected: No debit']);
    expect(of({ status: 'refunded', decidedAt: '2026-12-02T10:00:00Z', refundReference: 'RF-1', statusAt: '2026-12-03T10:00:00Z' })).toEqual(['Claim received', 'Approved', 'Refunded RF-1']);
    expect(of({ status: 'refunded' })).toEqual(['Claim received', 'Refunded']);
  });

  it('shows a case nobody checked with nothing to refund', async () => {
    const odd = record({ customer: 'Vik', amount: 5, mode: 'not-refundable', status: 'open' }, { id: 'f8' });
    mockApi(routes({ [`GET ${M('failed-payments')}`]: byStatus({ open: [odd] }) }));
    page(member);
    await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
    const drawer = await screen.findByRole('dialog', { name: 'Vik' });
    expect(within(drawer).getByText('Not checked')).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Review' })).not.toBeInTheDocument();
  });

  it('needs a note for a case with nothing to refund', async () => {
    const api = mockApi(routes());
    page();
    const table = await screen.findByRole('table', { name: 'To review' });
    await userEvent.click(within(table).getAllByRole('button', { name: 'Review' })[1]!);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Not refundable: approving closes the case.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByText('Add a note: the customer reads it.')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('refunds an approved case with a reason', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/failed-payments/f3/refund`]: { record: approved } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Refund' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Refund reference'), 'RF-9');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Bank captured it');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark refunded' }));
    await screen.findByRole('table', { name: 'Approved, to refund' });
    expect(api.to(`POST ${FIN}/failed-payments/f3/refund`)[0]?.body).toEqual({ reference: 'RF-9', note: 'Bank captured it' });
  });

  it('keeps members to reading', async () => {
    mockApi(routes());
    page(member);
    await screen.findByRole('table', { name: 'To review' });
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument();
  });

  it('rejects a case with a note, and Cancel leaves it open', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/failed-payments/f1/review`]: { record: open } }));
    page();
    const table = await screen.findByRole('table', { name: 'To review' });
    await userEvent.click(within(table).getAllByRole('button', { name: 'Review' })[0]!);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(table).getAllByRole('button', { name: 'Review' })[0]!);
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Decision'));
    await userEvent.click(screen.getByRole('option', { name: 'Reject' }));
    await userEvent.type(within(dialog).getByLabelText('Note to the customer'), 'The bank shows no debit');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/failed-payments/f1/review`)[0]?.body).toEqual({ decision: 'rejected', note: 'The bank shows no debit' });
  }, 20_000);
});
