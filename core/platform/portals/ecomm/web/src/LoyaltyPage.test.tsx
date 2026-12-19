import { mockApi, record } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Programs } from './api.ts';
import { LoyaltyPage } from './LoyaltyPage.tsx';
import { buyer, click, dialog, M, open, page, pick, SHOP, type } from './test/fixtures.tsx';

vi.mock('react-chartjs-2', () => import('./test/charts.tsx'));

const programs: Programs = {
  months: [{ month: '2026-11', earned: 100, used: 20 }, { month: '2026-12', earned: 500, used: 80 }], credit: 250, creditHolders: 1, giftCards: 500, giftCardCount: 2, owed: 795,
  insights: [{ tone: 'warning', text: 'Nobody used points in the last 90 days.' }, { tone: 'good', text: 'Most points are used.' }, { tone: 'info', text: 'Two gift cards run out soon.' }],
};
const numbers = { on: true, members: 3, outstanding: 450, worth: 45, earned: 600, used: 100, givenBack: 10, takenBack: 50, adjusted: -10, top: [buyer], programs };
const routes = { [`GET ${SHOP}/loyalty`]: numbers, [`GET ${M('loyalty-entries')}`]: page([record({ customerName: 'Asha Rao', kind: 'earned', points: 120, balance: 120 })]), [`GET ${M('customers')}`]: page([buyer]) };

test('shows what customers hold and gives points by hand', async () => {
  const api = mockApi({ ...routes, [`POST ${SHOP}/loyalty`]: { status: 422, body: { error: 'Look again.', fields: { points: 'The customer has 120 points.' } } } });
  open(<LoyaltyPage title="Loyalty points" />, '/o/acme/loyalty');
  expect(await screen.findByText('Worth ₹45.00')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Asha Rao' })).toHaveAttribute('href', '/o/acme/customers/c1');
  expect(screen.queryByText(/earn no points/)).not.toBeInTheDocument();
  expect(screen.getByText('₹795.00')).toBeInTheDocument();
  expect(screen.getByText('1 customer')).toBeInTheDocument();
  expect(screen.getByText('Nobody used points in the last 90 days.')).toBeInTheDocument();
  expect(screen.getByText(JSON.stringify([['November 2026', 'December 2026'], [100, 500], [20, 80]]))).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: 'Table' })[0]!);
  expect(await screen.findByRole('cell', { name: '₹250.00' })).toBeInTheDocument();
  click('Give or take points');
  const box = await dialog();
  type(/Points/, '5.5', box);
  click('Save the points', box);
  expect(await within(box).findByText(/Enter a whole number/)).toBeInTheDocument();
  expect(within(box).getByText('Choose a customer.')).toBeInTheDocument();
  expect(within(box).getByText('Say why the points change.')).toBeInTheDocument();
  await pick(/Customer/, 'asha', 'Asha Rao', box);
  type(/Points/, '-500', box);
  type(/Why/, 'Wrong order', box);
  click('Save the points', box);
  expect(await within(box).findByText('The customer has 120 points.')).toBeInTheDocument();
  type(/Points/, '-50', box);
  api.set(`POST ${SHOP}/loyalty`, { customer: 'c1', points: 70 });
  click('Save the points', box);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.to(`POST ${SHOP}/loyalty`)[1]!.body).toEqual({ customer: 'c1', points: -50, note: 'Wrong order' });
  expect(api.to(`GET ${SHOP}/loyalty`)).toHaveLength(2);
});

test('a member of a shop without points sees how to turn them on', async () => {
  mockApi({ ...routes, [`GET ${SHOP}/loyalty`]: { ...numbers, on: false, top: [], programs: { ...programs, creditHolders: 3, insights: [] } } });
  open(<LoyaltyPage title="Loyalty points" />, '/o/acme/loyalty', 'member');
  expect(await screen.findByRole('link', { name: 'Shop settings' })).toHaveAttribute('href', '/o/acme/settings');
  expect(screen.getByText('Nobody has points yet.')).toBeInTheDocument();
  expect(screen.getByText('3 customers')).toBeInTheDocument();
  expect(screen.queryByText('Worth a look')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Give or take points' })).not.toBeInTheDocument();
});
