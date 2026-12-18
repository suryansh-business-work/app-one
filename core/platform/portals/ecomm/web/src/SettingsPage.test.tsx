import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { SettingsPage } from './SettingsPage.tsx';
import { click, open, settings, SHOP, type } from './test/fixtures.tsx';

const GET = `GET ${SHOP}/settings`;
const PUT = `PUT ${SHOP}/settings`;
const show = (role: 'admin' | 'member' = 'admin') => open(<SettingsPage title="Shop settings" />, '/o/acme/settings', role);

test('an admin changes the settings; hidden ones stay as they are', async () => {
  const api = mockApi({ [GET]: settings(), [PUT]: settings({ version: 5, shopName: 'Acme Store' }) });
  show();
  fireEvent.change(await screen.findByLabelText('Shop name'), { target: { value: 'Acme Store' } });
  expect(screen.queryByLabelText(/One point is worth/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Round totals to whole units'));
  fireEvent.click(screen.getByLabelText('A photo'));
  fireEvent.click(screen.getByLabelText('A description'));
  click('Save the settings');
  await waitFor(() => expect(api.to(PUT)).toHaveLength(1));
  expect(api.to(PUT)[0]!.body).toMatchObject({ version: 4, shopName: 'Acme Store', roundTotal: true, lowStockAt: 5, minOrder: '0', publishNeeds: ['category', 'description'], loyaltyOn: false });
  expect(api.to(PUT)[0]!.body).not.toHaveProperty('pointValue');
  expect(await screen.findByText('The settings were saved.')).toBeInTheDocument();
  click('Save the settings');
  await waitFor(() => expect(api.to(PUT)[1]!.body).toMatchObject({ version: 5 }));
});

test('wrong numbers are named before anything is sent, and the server has the last word', async () => {
  const api = mockApi({ [GET]: settings({ loyaltyOn: true }), [PUT]: { status: 422, body: { error: 'Look again.', fields: { email: 'Enter a full email address.' } } } });
  show();
  fireEvent.change(await screen.findByLabelText('One point is worth (₹)'), { target: { value: 'x' } });
  type('Days to return after delivery', '1.5');
  click('Save the settings');
  expect(screen.getByText('Enter a number such as 120 or 99.50.')).toBeInTheDocument();
  expect(screen.getByText('Enter a whole number.')).toBeInTheDocument();
  expect(api.to(PUT)).toHaveLength(0);
  type('One point is worth (₹)', '0.5');
  type('Days to return after delivery', '7');
  click('Save the settings');
  expect(await screen.findByText('Enter a full email address.')).toBeInTheDocument();
  expect(api.to(PUT)[0]!.body).toMatchObject({ pointValue: '0.5', returnDays: 7 });
  api.set(PUT, () => { throw new TypeError('No network.'); });
  click('Save the settings');
  expect(await screen.findByText('No network.')).toBeInTheDocument();
});

test('a member only reads them', async () => {
  mockApi({ [GET]: settings() });
  show('member');
  expect(await screen.findByText(/Only owners and admins/)).toBeInTheDocument();
  expect(screen.getByLabelText('Shop name')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save the settings' })).not.toBeInTheDocument();
});
