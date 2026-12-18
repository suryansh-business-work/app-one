import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { admin, byStatus, definition, FIN, M, member, toast } from './fixtures.ts';
import { SendMoney } from './SendMoney.tsx';

const queued = record({ recipient: 'Studio Nine', category: 'adjustment', reason: 'Overcharged', amount: 2500, method: 'neft', accountHolder: 'Studio Nine LLP', accountNumber: '•••• 7766', ifsc: 'SBIN0000001', status: 'queued' }, { id: 't1' });
const account = { id: 'w9', payee: 'Studio Nine', payeeEmail: 'hello@studio9.in', method: 'neft', holder: 'Studio Nine LLP', account: '••••7766', ifsc: 'SBIN0000001' };
const page = (session = admin) => renderPage(<SendMoney title="Send money" />, { session, definition });
const routes = (over: Record<string, unknown> = {}) => ({
  [`GET ${M('transfers')}`]: byStatus({ queued: [queued] }),
  [`GET ${FIN}/accounts`]: { accounts: [account] },
  ...over,
});

describe('SendMoney', () => {
  it('lists queued transfers; members cannot send', async () => {
    mockApi(routes());
    page(member);
    const table = await screen.findByRole('table', { name: 'Queued' });
    expect(within(table).getByText('Overcharged')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send money' })).not.toBeInTheDocument();
  });

  it('sends a failed one again', async () => {
    const back = record({ recipient: 'Tara', amount: 90, status: 'failed', failureReason: 'Account closed', attempts: 1 }, { id: 't7' });
    const settle = `POST ${FIN}/transfers/t7/settle`;
    const api = mockApi(routes({ [`GET ${M('transfers')}`]: byStatus({ failed: [back] }), [settle]: { record: back } }));
    page();
    const table = await screen.findByRole('table', { name: 'Failed' });
    expect(within(table).getByText('Account closed')).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Send again' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Send again: Tara?' })).getByRole('button', { name: 'Send again' }));
    await toast('Tara will be paid again.');
    expect(api.to(settle)[0]?.body).toEqual({ outcome: 'processing', reference: '', note: '' });
  }, 20_000);

  it('checks a typed account twice and needs the acknowledgement', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/transfers`]: { record: queued, repeated: false } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Send money' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Recipient'), 'Asha');
    await userEvent.type(within(dialog).getByLabelText('Name on the account'), 'Asha Rao');
    await userEvent.type(within(dialog).getByLabelText('Account number'), '123456789012');
    await userEvent.type(within(dialog).getByLabelText('Account number again'), '123456789013');
    await userEvent.type(within(dialog).getByLabelText('IFSC'), 'hdfc0001234');
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '10.555');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Cab to client');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Queue transfer' }));
    expect(await within(dialog).findByText('The two account numbers do not match.')).toBeInTheDocument();
    expect(within(dialog).getByText('Confirm you checked this account with the recipient.')).toBeInTheDocument();
    expect(within(dialog).getByText('Use at most two decimal places.')).toBeInTheDocument();
    const again = within(dialog).getByLabelText('Account number again');
    await userEvent.clear(again);
    await userEvent.type(again, '123456789012');
    const amount = within(dialog).getByLabelText('Amount (₹)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '450');
    await userEvent.click(within(dialog).getByLabelText('I checked this account with the recipient'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Queue transfer' }));
    expect(await screen.findByText('Transfer queued.')).toBeInTheDocument();
    const body = api.to(`POST ${FIN}/transfers`)[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ recipient: 'Asha', accountId: '', method: 'imps', accountNumber: '123456789012', ifsc: 'HDFC0001234', amount: '450', category: 'reimbursement', acknowledgeCustom: true });
    expect(typeof body.requestId).toBe('string');
  }, 20_000);

  it('sends to a verified account without asking for its details', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/transfers`]: { record: queued, repeated: true } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Send money' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Pay to'));
    await userEvent.click(await screen.findByRole('option', { name: 'Studio Nine · ••••7766' }));
    expect(within(dialog).queryByLabelText('Account number')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Recipient')).toHaveValue('Studio Nine');
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '2500');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Overcharged in November');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Queue transfer' }));
    expect(await screen.findByText('This transfer was already queued.')).toBeInTheDocument();
    expect(api.to(`POST ${FIN}/transfers`)[0]?.body).toMatchObject({ accountId: 'w9', recipientEmail: 'hello@studio9.in' });
  });

  it('shows a server refusal in the form', async () => {
    mockApi(routes({ [`POST ${FIN}/transfers`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { accountId: 'That account is not a verified one any more.' } } } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Send money' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Pay to'));
    await userEvent.click(await screen.findByRole('option', { name: 'Studio Nine · ••••7766' }));
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '2500');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Overcharged');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Queue transfer' }));
    expect(await within(dialog).findByText('Check the highlighted fields.')).toBeInTheDocument();
  });

  it('pays a UPI ID typed in, keeps the typed name for an account without a payee, and makes its own request id', async () => {
    vi.stubGlobal('crypto', {});
    const upi = { id: 'w8', payee: null, payeeEmail: null, method: 'upi', holder: 'Meera K', account: 'meera@okaxis', ifsc: '' };
    const api = mockApi(routes({ [`GET ${FIN}/accounts`]: { accounts: [account, upi] }, [`POST ${FIN}/transfers`]: { record: queued, repeated: false } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Send money' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Recipient'), 'Meera');
    await userEvent.click(within(dialog).getByLabelText('Pay to'));
    await userEvent.click(await screen.findByRole('option', { name: 'Meera K · meera@okaxis' }));
    expect(within(dialog).getByLabelText('Recipient')).toHaveValue('Meera');
    expect(within(dialog).queryByLabelText('Payout method')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Pay to'));
    await userEvent.click(await screen.findByRole('option', { name: 'An account I type in' }));
    await userEvent.click(within(dialog).getByLabelText('Method'));
    await userEvent.click(await screen.findByRole('option', { name: 'UPI' }));
    expect(within(dialog).queryByLabelText('Account number')).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('UPI ID'), 'meera@okaxis');
    await userEvent.click(within(dialog).getByLabelText('I checked this account with the recipient'));
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '300');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Team lunch');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Queue transfer' }));
    const notice = await screen.findByText('Transfer queued.');
    const body = api.to(`POST ${FIN}/transfers`)[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ recipient: 'Meera', accountId: '', method: 'upi', upiId: 'meera@okaxis', amount: '300' });
    expect(body.requestId).toMatch(/^\d+-/);
    await userEvent.click(within(notice.closest('.MuiAlert-root') as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Transfer queued.')).not.toBeInTheDocument();
  }, 20_000);

  it('closes the form on Cancel without sending', async () => {
    const api = mockApi(routes());
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Send money' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('records a queued transfer as paid only with the bank reference', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/transfers/t1/settle`]: { record: queued }, [`POST ${FIN}/transfers/t1/account`]: { accountNumber: '99887766' } }));
    page();
    const table = await screen.findByRole('table', { name: 'Queued' });
    await userEvent.click(within(table).getByRole('button', { name: 'Record outcome' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reveal' }));
    expect(await within(dialog).findByText('99887766')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    expect(await within(dialog).findByText('Enter the bank reference (UTR).')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Bank reference (UTR)'), 'UTR123');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/transfers/t1/settle`)[0]?.body).toEqual({ outcome: 'paid', reference: 'UTR123', note: '' });
  }, 20_000);

  it('marks a queued transfer as sent to the bank', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/transfers/t1/settle`]: { record: queued } }));
    page();
    const table = await screen.findByRole('table', { name: 'Queued' });
    await userEvent.click(within(table).getByRole('button', { name: 'Record outcome' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(table).getByRole('button', { name: 'Record outcome' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Outcome'));
    await userEvent.click(await screen.findByRole('option', { name: 'Sent to the bank' }));
    expect(within(dialog).queryByLabelText('Bank reference (UTR)')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/transfers/t1/settle`)[0]?.body).toEqual({ outcome: 'processing', reference: '', note: '' });
  }, 20_000);

  it('records a transfer at the bank as failed only with what went wrong', async () => {
    const atBank = record({ recipient: 'Ravi', category: 'salary', reason: 'December', amount: 900, method: 'imps', status: 'processing' }, { id: 't2' });
    const api = mockApi(routes({ [`GET ${M('transfers')}`]: byStatus({ processing: [atBank] }), [`POST ${FIN}/transfers/t2/settle`]: { record: atBank } }));
    page();
    const table = await screen.findByRole('table', { name: 'At the bank' });
    await userEvent.click(within(table).getByRole('button', { name: 'Record outcome' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Outcome'));
    expect(screen.queryByRole('option', { name: 'Sent to the bank' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('option', { name: 'Failed' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    expect(await within(dialog).findByText('Say what went wrong.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What went wrong'), 'Account closed');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/transfers/t2/settle`)[0]?.body).toEqual({ outcome: 'failed', reference: '', note: 'Account closed' });
  }, 20_000);
});
