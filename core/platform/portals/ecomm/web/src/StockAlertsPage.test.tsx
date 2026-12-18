import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import { StockAlertsPage } from './StockAlertsPage.tsx';
import { click, M, open, page, SHOP } from './test/fixtures.tsx';

const LIST = `GET ${M('stock-alerts')}`;
const SEND = `POST ${SHOP}/alerts/send`;
const show = () => open(<StockAlertsPage title="Back in stock" />, '/o/acme/stock-alerts');

test('shows who waits and writes to them', async () => {
  const api = mockApi({ [LIST]: page([record({ email: 'asha@acme.com', sku: 'SKU-1', status: 'waiting' })]), [SEND]: { sent: 2 } });
  show();
  expect(await screen.findByText('asha@acme.com')).toBeInTheDocument();
  click('Tell them now');
  expect(await screen.findByText('Emails on their way: 2')).toBeInTheDocument();
  await waitFor(() => expect(api.to(LIST)).toHaveLength(2));
});

test('nothing is back yet', async () => {
  mockApi({ [LIST]: page([]), [SEND]: { sent: 0 } });
  show();
  expect(await screen.findByText('Nobody waits for anything.')).toBeInTheDocument();
  click('Tell them now');
  expect(await screen.findByText('Nothing anyone waits for is back yet.')).toBeInTheDocument();
});

test('a refusal is shown and the button works again', async () => {
  mockApi({ [LIST]: page([]), [SEND]: { status: 500, body: { error: 'Try later.' } } });
  show();
  click('Tell them now');
  expect(await screen.findByText('Try later.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Tell them now' })).toBeEnabled();
});
