import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, definition, FIN, noSteps } from './fixtures.ts';
import { Trace } from './Trace.tsx';

const T = `GET ${FIN}/trace`;
const found = { record: record({ reference: 'PAY-1', status: 'success', total: 100 }, { id: 'p1' }), free: 100, invoices: [], refunds: [], cases: [], asked: [], story: [], progress: noSteps };
const find = async (words: string) => {
  const box = screen.getByLabelText('ID, reference or email');
  await userEvent.clear(box);
  await userEvent.type(box, `${words}{Enter}`);
};

describe('Find a payment', () => {
  it('shows payments with their story and the other records that match', async () => {
    const others = [{ module: 'withdrawals', id: 'w1', title: 'Asha', status: 'paid', amount: 500, day: '2026-12-02', reference: 'UTR9' }, { module: 'invoices', id: 'i1', title: null, status: null, amount: null, day: '2026-12-02', reference: null }];
    const api = mockApi({ [T]: { payments: [found], more: 3, others } });
    renderPage(<Trace title="Find a payment" />, { session: admin, definition });
    expect(screen.getByRole('button', { name: 'Find' })).toBeDisabled();
    expect(screen.getByText(/whole story of a payment/)).toBeInTheDocument();
    await find(' UTR9');
    expect(await screen.findByText('PAY-1')).toBeInTheDocument();
    expect(screen.getByText(/3 more payments match/)).toBeInTheDocument();
    const also = screen.getByText('Also found').closest('.MuiPaper-root') as HTMLElement;
    expect(within(also).getByText('Withdrawal: Asha')).toBeInTheDocument();
    expect(within(also).getByText(/UTR9 · .* · ₹500.00/)).toBeInTheDocument();
    expect(within(also).getByText('Invoice: —')).toBeInTheDocument();
    expect(api.to(T)[0]?.query.get('q')).toBe('UTR9');
  });

  it('says when nothing matches and when the search failed', async () => {
    const api = mockApi({ [T]: { payments: [], more: 0, others: [] } });
    renderPage(<Trace title="Find a payment" />, { session: admin, definition });
    await find('nothing');
    expect(await screen.findByText(/Nothing has “nothing”/)).toBeInTheDocument();
    expect(screen.queryByText('Also found')).not.toBeInTheDocument();
    api.set(T, { status: 500, body: { error: 'Search is not answering.' } });
    await find('again');
    expect(await screen.findByText('Search is not answering.')).toBeInTheDocument();
  });
});
