import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, byStatus, definition, FIN, M, member, settingsAnswer } from './fixtures.ts';
import { Rentals } from './Rentals.tsx';

const booked = record({ item: 'Projector', renter: 'Kiran', rentAmount: 333, depositAmount: 1000, status: 'booked', startDate: '2026-12-01', endDate: '2026-12-03' }, { id: 'r1' });
const page = (session = admin) => renderPage(<Rentals title="Rented items" />, { session, definition });
const routes = (over: Record<string, unknown> = {}) => ({
  [`GET ${M('rentals')}`]: byStatus({ booked: [booked] }),
  [`GET ${FIN}/settings`]: settingsAnswer(),
  ...over,
});

describe('Rentals', () => {
  it('closes a damaged rental only with a claim', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/rentals/r1/close`]: { record: booked } }));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('What happened'));
    await userEvent.click(screen.getByRole('option', { name: 'Returned damaged' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close rental' }));
    expect(await within(dialog).findByText('Enter what the damage costs.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Damage claim (₹)'), '250');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close rental' }));
    await screen.findByRole('table', { name: 'Out on rent' });
    expect(api.to(`POST ${FIN}/rentals/r1/close`)[0]?.body).toEqual({ outcome: 'damaged', damageClaim: 250, notes: '' });
  });

  it('checks the rental settings', async () => {
    const api = mockApi(routes({ [`PUT ${FIN}/settings`]: settingsAnswer() }));
    page();
    const days = await screen.findByLabelText('Release deposits automatically after (days)');
    await userEvent.clear(days);
    await userEvent.type(days, '0');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a whole number from 1 to 60.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/settings`)).toHaveLength(0);
  });

  it('keeps members to reading', async () => {
    mockApi(routes());
    page(member);
    await screen.findByRole('table', { name: 'Out on rent' });
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  it('closes a returned rental with notes and no claim; Cancel closes without saving', async () => {
    const plain = record({ item: 'Tripod', rentAmount: 100, status: 'booked', startDate: '2026-12-05', endDate: '2026-12-06' }, { id: 'r2' });
    const api = mockApi(routes({ [`GET ${M('rentals')}`]: byStatus({ booked: [plain] }), [`POST ${FIN}/rentals/r2/close`]: { record: plain } }));
    page();
    const table = await screen.findByRole('table', { name: 'Out on rent' });
    expect(within(within(table).getByText('Tripod').closest('tr')!).getAllByRole('cell')[1]).toHaveTextContent('—');
    await userEvent.click(within(table).getByRole('button', { name: 'Close' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(table).getByRole('button', { name: 'Close' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Notes'), ' Came back clean ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close rental' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${FIN}/rentals/r2/close`)[0]?.body).toEqual({ outcome: 'returned', damageClaim: 0, notes: 'Came back clean' });
  }, 20_000);
});
