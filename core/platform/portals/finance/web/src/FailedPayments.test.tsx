import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FailedPayments } from './FailedPayments.tsx';
import { admin, byStatus, definition, FIN, M, member } from './fixtures.ts';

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
