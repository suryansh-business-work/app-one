import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, byStatus, definition, FIN, M, member } from './fixtures.ts';
import { SendMoney } from './SendMoney.tsx';

const queued = record({ recipient: 'Studio Nine', category: 'adjustment', reason: 'Overcharged', amount: 2500, method: 'neft', status: 'queued' }, { id: 't1' });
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
  });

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
});
