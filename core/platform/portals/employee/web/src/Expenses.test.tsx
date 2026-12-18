import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { canEdit, Expenses } from './Expenses.tsx';
import { definition, member, ME } from './fixtures.ts';

const MINE = `${ME}/records/expense-claims`;
const MODULE = '/api/o/acme/m/expense-claims';
const open = record({ description: 'Client lunch', employee: 'asha@acme.com', amount: 1200, category: 'meals', date: '2026-11-02', status: 'submitted' }, { id: 'e1', version: 3 });
const approved = record({ description: 'Train to Pune', employee: 'asha@acme.com', amount: 800, category: 'travel', date: '2026-10-20', status: 'approved', receipt: 'https://bills.example/1' }, { id: 'e2' });
const paid = record({ description: 'Course', employee: 'asha@acme.com', amount: 5000, category: 'training', date: '2026-09-01', status: 'paid' }, { id: 'e3' });
const page = () => renderPage(<Expenses title="Expenses" />, { definition, session: member });

describe('Expenses', () => {
  it('can change a claim only until Finance decides it', () => {
    expect([open, approved, paid].map(canEdit)).toEqual([true, false, false]);
  });

  it('adds up the claims by where they stand', async () => {
    mockApi({ [`GET ${MINE}`]: { items: [open, approved, paid] } });
    page();
    expect(await screen.findByText('Client lunch')).toBeInTheDocument();
    expect(screen.getByText('Meals')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://bills.example/1');
    expect(screen.getAllByText('Not attached')).toHaveLength(2);
  });

  it('checks a new claim and sends it for the signed-in employee', async () => {
    const api = mockApi({ [`GET ${MINE}`]: { items: [] }, [`POST ${MODULE}`]: { record: open } });
    page();
    expect(await screen.findByText('You have not claimed any expenses yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New claim' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Receipt link'), 'bills.example/9');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Submit claim' }));
    expect(await within(dialog).findByText('Say what the money was spent on')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter an amount greater than 0')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a link starting with https://')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What was it for'), 'Client lunch');
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '1200');
    await userEvent.clear(within(dialog).getByLabelText('Receipt link'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Submit claim' }));
    await screen.findByRole('button', { name: 'New claim' });
    const body = api.to(`POST ${MODULE}`)[0]?.body as { values: Record<string, unknown> };
    expect(body.values).toMatchObject({ description: 'Client lunch', employee: 'asha@acme.com', amount: 1200, category: 'travel', receipt: null, notes: null, status: 'submitted' });
  });

  it('saves an open claim with its version', async () => {
    const api = mockApi({ [`GET ${MINE}`]: { items: [open] }, [`PUT ${MODULE}/e1`]: { record: open } });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    const amount = within(dialog).getByLabelText('Amount (₹)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '1350');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'New claim' });
    expect(api.to(`PUT ${MODULE}/e1`)[0]?.body).toEqual({
      values: { description: 'Client lunch', employee: 'asha@acme.com', amount: 1350, category: 'meals', date: '2026-11-02', receipt: null, notes: null, status: 'submitted' },
      version: 3,
    });
  });

  it('shows a failed load with a retry', async () => {
    const api = mockApi({ [`GET ${MINE}`]: { status: 500, body: { error: 'The server is down.' } } });
    page();
    expect(await screen.findByText('The server is down.')).toBeInTheDocument();
    api.set(`GET ${MINE}`, { items: [open] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Client lunch')).toBeInTheDocument();
  });

  it('shows a category it does not know as it is, and edits a claim with no amount yet', async () => {
    const odd = record({ description: 'Gift for client', employee: 'asha@acme.com', category: 'gifts', date: '2026-11-05', status: 'submitted' }, { id: 'e4' });
    const api = mockApi({ [`GET ${MINE}`]: { items: [odd] } });
    page();
    expect(await screen.findByText('gifts')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Edit expense claim' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Amount (₹)')).toHaveValue(null);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to(`PUT ${MODULE}/e4`)).toHaveLength(0);
  });
});
