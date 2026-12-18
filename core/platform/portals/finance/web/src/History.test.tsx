import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, definition, FIN } from './fixtures.ts';
import { changeText, COLUMNS, History } from './History.tsx';

const H = `GET ${FIN}/history`;
const line = (id: string, over: object = {}) => ({ id, module: 'withdrawals', moduleName: 'Withdrawal', record: 'w1', title: 'Asha', action: 'updated', by: 'priya@acme.com', at: '2026-12-02T10:00:00Z', changes: [{ label: 'Approved', money: true, from: null, to: 500 }, { label: 'Account number', hidden: true }], ...over });

describe('Change history', () => {
  it('says each change in words', () => {
    expect(changeText({ label: 'Paid', from: false, to: true })).toBe('Paid: no → yes');
    expect(changeText({ label: 'Status', from: '', to: 'Approved' })).toBe('Status: empty → Approved');
    expect(changeText({ label: 'Status', from: undefined, to: 3 })).toBe('Status: empty → 3');
  });

  it('exports the changes as one text', () => {
    const changes = COLUMNS.find((c) => c.field === 'changes')!;
    expect(changes.value!(line('h1') as never)).toBe('Approved: empty → ₹500.00; Account number changed');
  });

  it('lists the changes by area, day and words, without private values', async () => {
    const api = mockApi({ [H]: { items: [line('h1'), line('h2', { title: '', moduleName: 'Invoice settings', action: 'merged', changes: [] })], total: 2 } });
    renderPage(<History title="Change history" />, { session: admin, definition });
    expect(await screen.findByText('Withdrawal: Asha')).toBeInTheDocument();
    expect(screen.getByText('Approved: empty → ₹500.00')).toBeInTheDocument();
    expect(screen.getByText('Account number changed')).toBeInTheDocument();
    expect(screen.getByText('Changed')).toBeInTheDocument();
    expect(screen.getByText('merged')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Show'));
    await userEvent.click(await screen.findByRole('option', { name: 'Money out' }));
    await userEvent.type(screen.getByLabelText('From'), '2026-12-01');
    await waitFor(() => {
      const q = api.to(H).at(-1)!.query;
      expect([q.get('area'), q.get('from'), q.get('to'), q.get('page')]).toEqual(['out', '2026-12-01', null, '1']);
    });
  });
});
