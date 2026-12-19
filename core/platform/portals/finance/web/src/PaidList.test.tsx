import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { admin, byStatus, definition, FIN, M, mockDownloads, pdfResponse, toast } from './fixtures.ts';
import { PaidList } from './PaidList.tsx';

describe('Paid', () => {
  beforeEach(mockDownloads);

  it('lists what was paid and downloads its statement', async () => {
    const paid = [record({ payee: 'Asha', utr: 'UTR9', approvedAmount: 500 }, { id: 'w1' }), record({ recipient: 'Dev', amount: 70, payoutReference: 'PO1' }, { id: 'w2' }), record({ payee: 'Om' }, { id: 'w3' })];
    const api = mockApi({ [`GET ${M('withdrawals')}`]: byStatus({ paid }), [`GET ${FIN}/statements/withdrawals/w1`]: pdfResponse });
    renderPage(<PaidList module="withdrawals" tick={0} />, { session: admin, definition });
    const row = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;
    expect(await row('Asha')).toHaveTextContent('UTR9₹500.00');
    expect(await row('Dev')).toHaveTextContent('PO1₹70.00');
    expect(await row('Om')).toHaveTextContent('—');
    await userEvent.click(within(await row('Asha')).getByRole('button', { name: 'Statement PDF' }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    api.set(`GET ${FIN}/statements/withdrawals/w1`, { status: 404, body: { error: 'This statement is not available.' } });
    await userEvent.click(within(await row('Asha')).getByRole('button', { name: 'Statement PDF' }));
    await toast('This statement is not available.');
  });
});
