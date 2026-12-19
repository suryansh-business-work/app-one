import { check } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HR, M, admin, asha, member, page } from '../fixtures.ts';
import { BankRequests, bankDecisionSchema, masked } from './BankRequests.tsx';

const waiting = record({
  employee: 'asha@acme.com', employeeName: 'Asha Rao', accountName: 'Asha Rao', accountNumber: '•••• 5544', ifsc: 'ICIC0000001', bankName: 'ICICI',
  reason: 'New salary account', proofUrl: '/api/o/acme/files/proof.pdf', status: 'pending',
}, { id: 'b1', createdAt: '2026-12-10T09:00:00Z' });
const decided = record({ employee: 'ravi@acme.com', employeeName: 'Ravi Kumar', accountNumber: '1234567890', ifsc: 'HDFC0000001', status: 'rejected', decidedBy: 'asha@acme.com', decisionNote: 'Proof unreadable' }, { id: 'b2', createdAt: '2026-12-11T09:00:00Z' });
const onRecord = record({ ...asha.values, bankAccountName: 'Asha Rao', bankAccountMasked: '•••• 3333', ifsc: 'HDFC0001234', bankName: 'HDFC' }, { id: 'e1' });

const routes = { [`GET ${M('bank-requests')}`]: page([decided, waiting]), [`GET ${M('employees')}`]: page([onRecord]) };
const open = (path = '/o/acme') => renderPage(<BankRequests title="Bank changes" />, { ...admin, path });

describe('Bank changes', () => {
  it('masks account numbers and declines only with a reason', () => {
    expect(masked('998877665544')).toBe('••••5544');
    expect(masked('123')).toBe('123');
    expect(check(bankDecisionSchema, { approve: false, note: '' }).errors).toEqual({ note: 'Say why the request is rejected' });
    expect(check(bankDecisionSchema, { approve: true, note: '' }).value).toEqual({ approve: true });
  });

  it('lists the waiting change first with the account masked', async () => {
    mockApi(routes);
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Asha Rao')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('••••5544')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Waiting for HR')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Declined')).toBeInTheDocument();
  });

  it('compares the asked-for account with the one on record and approves it', async () => {
    const api = mockApi({ ...routes, [`POST ${HR}/bank-requests/b1/decision`]: { request: waiting }, [`POST ${HR}/bank-requests/b1/reveal`]: { accountNumber: '998877665544' } });
    open();
    await userEvent.click(await screen.findByText('••••5544'));
    expect(screen.queryByText('998877665544')).not.toBeInTheDocument();
    expect(await screen.findByText('••••3333')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Reveal' })[0]!);
    expect(await screen.findByText('998877665544')).toBeInTheDocument();
    expect(api.to(`POST ${HR}/bank-requests/b1/reveal`)).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /Open the proof/ })).not.toBeInTheDocument();
    expect(api.to(`GET ${M('employees')}`)[0]!.query.get('q')).toBe('asha@acme.com');
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/bank-requests/b1/decision`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/bank-requests/b1/decision`)[0]!.body).toEqual({ approve: true });
    expect(await screen.findByText('Bank changes')).toBeInTheDocument();
  });

  it('shows the proof in place and who looked at it', async () => {
    const views = JSON.stringify([{ by: 'ravi@acme.com', at: '2026-12-11T09:00:00Z' }]);
    const api = mockApi({ ...routes, [`POST ${HR}/bank-requests/b1/proof`]: { status: 403, body: { error: 'Not for you' } } });
    open('/o/acme?request=b1');
    expect(await screen.findByText('Who looks at it is written down.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show the proof' }));
    expect(await screen.findByText('Not for you')).toBeInTheDocument();
    api.set(`POST ${HR}/bank-requests/b1/proof`, { proofUrl: '/api/o/acme/files/proof.pdf', proofViews: views });
    await userEvent.click(screen.getByRole('button', { name: 'Show the proof' }));
    const picture = await screen.findByRole('img', { name: 'The proof the employee attached' });
    expect(picture).toHaveAttribute('src', '/api/o/acme/files/proof.pdf');
    expect(within(screen.getByRole('list', { name: 'Who looked at the proof' })).getByText(/^Seen by ravi@acme.com/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open the proof/ })).toHaveAttribute('href', '/api/o/acme/files/proof.pdf');
    fireEvent.error(picture);
    expect(screen.getByText('This proof is a document: open it to read it.')).toBeInTheDocument();
  });

  it('declines with the reason', async () => {
    const api = mockApi({ ...routes, [`POST ${HR}/bank-requests/b1/decision`]: { request: waiting } });
    open('/o/acme?request=b1');
    await userEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(within(dialog).getByText('Say why the request is rejected')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Why it is declined'), 'Name does not match');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    await vi.waitFor(() => expect(api.to(`POST ${HR}/bank-requests/b1/decision`)).toHaveLength(1));
    expect(api.to(`POST ${HR}/bank-requests/b1/decision`)[0]!.body).toEqual({ approve: false, note: 'Name does not match' });
  });

  it('shows a decided change without actions', async () => {
    mockApi({ ...routes, [`GET ${M('employees')}`]: page([]) });
    open('/o/acme?request=b2');
    expect(await screen.findByText('Decided by asha@acme.com. Proof unreadable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(await screen.findByText('No salary account on record yet.')).toBeInTheDocument();
    expect(screen.getByText('No proof was attached.')).toBeInTheDocument();
  });

  it('says when nothing was asked for', async () => {
    mockApi({ [`GET ${M('bank-requests')}`]: page([]) });
    open();
    expect(await screen.findByText('No salary-account changes have been asked for.')).toBeInTheDocument();
  });

  it('shows the error when the list cannot load', async () => {
    mockApi({ [`GET ${M('bank-requests')}`]: { status: 500, body: { error: 'Bank changes are unavailable' } } });
    open();
    expect(await screen.findByText('Bank changes are unavailable')).toBeInTheDocument();
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<BankRequests title="Bank changes" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
