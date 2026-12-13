import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Expenses } from './Expenses.tsx';
import { admin, byStatus, definition, FIN, M, member } from './fixtures.ts';

const submitted = record({ description: 'Client lunch', amount: 1200, category: 'meals', date: '2026-12-01', submittedBy: 'asha@acme.com', status: 'submitted' }, { id: 'e1' });
const approved = record({ description: 'Train to Pune', amount: 800, category: 'travel', date: '2026-11-20', submittedBy: 'ravi@acme.com', status: 'approved', receipt: 'https://bills.example/1' }, { id: 'e2' });
const page = (session = admin) => renderPage(<Expenses title="Employee expenses" />, { session, definition });
const routes = (over: Record<string, unknown> = {}) => ({ [`GET ${M('expenses')}`]: byStatus({ submitted: [submitted], approved: [approved] }), ...over });

describe('Expenses', () => {
  it('shows claims to review with their receipts', async () => {
    mockApi(routes());
    page();
    const review = await screen.findByRole('table', { name: 'To review' });
    expect(within(review).getByText('Missing')).toBeInTheDocument();
    const toPay = screen.getByRole('table', { name: 'Approved, to pay' });
    expect(within(toPay).getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://bills.example/1');
  });

  it('rejects only with a note to the employee', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/expenses/e1/review`]: { record: submitted } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Decision'));
    await userEvent.click(screen.getByRole('option', { name: 'Reject' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Say why: the employee reads this.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Note to the employee'), 'No receipt');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByRole('table', { name: 'To review' });
    expect(api.to(`POST ${FIN}/expenses/e1/review`)[0]?.body).toEqual({ decision: 'rejected', note: 'No receipt' });
  });

  it('records the payment of an approved claim', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/expenses/e2/paid`]: { record: approved } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark paid' }));
    const dialog = screen.getByRole('dialog');
    const paidOn = within(dialog).getByLabelText('Paid on');
    await userEvent.clear(paidOn);
    await userEvent.type(paidOn, '2026-12-10');
    await userEvent.type(within(dialog).getByLabelText('Payment reference'), 'NEFT-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
    await screen.findByRole('table', { name: 'Approved, to pay' });
    expect(api.to(`POST ${FIN}/expenses/e2/paid`)[0]?.body).toEqual({ paidOn: '2026-12-10', reference: 'NEFT-1' });
  });

  it('keeps members to reading', async () => {
    mockApi(routes());
    page(member);
    await screen.findByRole('table', { name: 'To review' });
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument();
  });

  it('approves without a note, and needs a pay day', async () => {
    const anonymous = record({ description: 'Printer ink', amount: 300, category: 'office', date: '2026-12-02', status: 'submitted' }, { id: 'e3' });
    const api = mockApi(routes({
      [`GET ${M('expenses')}`]: byStatus({ submitted: [anonymous], approved: [approved] }),
      [`POST ${FIN}/expenses/e3/review`]: { record: anonymous },
    }));
    page();
    const review = await screen.findByRole('table', { name: 'To review' });
    expect(within(review).getByText('—')).toBeInTheDocument();
    await userEvent.click(within(review).getByRole('button', { name: 'Review' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/expenses/e3/review`)[0]?.body).toEqual({ decision: 'approved', note: '' });

    await userEvent.click(screen.getByRole('button', { name: 'Mark paid' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText('Paid on'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
    expect(await within(dialog).findByText('Pick the day it was paid.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/expenses/e2/paid`)).toHaveLength(0);
  }, 20_000);
});
