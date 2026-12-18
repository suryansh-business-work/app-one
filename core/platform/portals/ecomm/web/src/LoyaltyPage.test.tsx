import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { LoyaltyPage } from './LoyaltyPage.tsx';
import { buyer, click, dialog, M, open, page, pick, SHOP, type } from './test/fixtures.tsx';

const numbers = { on: true, members: 3, outstanding: 450, worth: 45, earned: 600, used: 100, givenBack: 10, takenBack: 50, adjusted: -10, top: [buyer] };
const routes = { [`GET ${SHOP}/loyalty`]: numbers, [`GET ${M('loyalty-entries')}`]: page([record({ customerName: 'Asha Rao', kind: 'earned', points: 120, balance: 120 })]), [`GET ${M('customers')}`]: page([buyer]) };

test('shows what customers hold and gives points by hand', async () => {
  const api = mockApi({ ...routes, [`POST ${SHOP}/loyalty`]: { status: 422, body: { error: 'Look again.', fields: { note: 'Say why the points change.' } } } });
  open(<LoyaltyPage title="Loyalty points" />, '/o/acme/loyalty');
  expect(await screen.findByText('Worth ₹45.00')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Asha Rao' })).toHaveAttribute('href', '/o/acme/customers/c1');
  expect(screen.queryByText(/earn no points/)).not.toBeInTheDocument();
  click('Give or take points');
  const box = await dialog();
  type(/Points/, '5.5', box);
  click('Save the points', box);
  expect(await within(box).findByText(/Enter a whole number/)).toBeInTheDocument();
  await pick(/Customer/, 'asha', 'Asha Rao', box);
  type(/Points/, '-50', box);
  click('Save the points', box);
  expect(await within(box).findByText('Say why the points change.')).toBeInTheDocument();
  type(/Why/, 'Wrong order', box);
  api.set(`POST ${SHOP}/loyalty`, { customer: 'c1', points: 70 });
  click('Save the points', box);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.to(`POST ${SHOP}/loyalty`)[1]!.body).toEqual({ customer: 'c1', points: -50, note: 'Wrong order' });
  expect(api.to(`GET ${SHOP}/loyalty`)).toHaveLength(2);
});

test('a member of a shop without points sees how to turn them on', async () => {
  mockApi({ ...routes, [`GET ${SHOP}/loyalty`]: { ...numbers, on: false, top: [] } });
  open(<LoyaltyPage title="Loyalty points" />, '/o/acme/loyalty', 'member');
  expect(await screen.findByRole('link', { name: 'Shop settings' })).toHaveAttribute('href', '/o/acme/settings');
  expect(screen.getByText('Nobody has points yet.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Give or take points' })).not.toBeInTheDocument();
});
