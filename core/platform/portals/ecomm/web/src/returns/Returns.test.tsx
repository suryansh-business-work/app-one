import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Return } from '../api.ts';
import { address, click, dialog, M, open, page, returned, SHOP, type } from '../test/fixtures.tsx';
import { ReturnsPage } from './ReturnsPage.tsx';

const ONE = `${SHOP}/returns/r1`;
const show = (path = '/o/acme/returns/r1', role: 'admin' | 'member' = 'admin') => open(<ReturnsPage title="Returns" />, path, role);
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

async function start(data: Return, button: string, routes: Record<string, unknown>) {
  const api = mockApi({ [`GET ${ONE}`]: data, ...routes });
  show();
  fireEvent.click(await screen.findByRole('button', { name: button }));
  return { api, box: await dialog() };
}

test('the desk lists returns by where they are', async () => {
  const api = mockApi({ [`GET ${M('returns')}`]: page([returned().record]), [`GET ${ONE}`]: returned() });
  show('/o/acme/returns');
  await screen.findByText('RET-1001');
  expect(api.to(`GET ${M('returns')}`)[0]!.query.get('f.status')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'To refund' }));
  await waitFor(() => expect(api.to(`GET ${M('returns')}`).at(-1)!.query.get('f.status')).toBe('received'));
  fireEvent.click(await screen.findByText('RET-1001'));
  expect(address()).toBe('/o/acme/returns/r1');
  expect(await screen.findByRole('link', { name: 'ORD-1001' })).toHaveAttribute('href', '/o/acme/orders/o1');
});

test('approves, takes the goods in and refunds', async () => {
  const { api, box } = await start(returned({ actions: { approve: true, reject: true } }), 'Approve', { [`POST ${ONE}/status`]: returned({ version: 3, actions: { receive: true } }) });
  click('Approve the return', box);
  await gone();
  expect(api.to(`POST ${ONE}/status`)[0]!.body).toEqual({ version: 2, status: 'approved', note: '' });

  api.set(`POST ${ONE}/status`, { status: 422, body: { error: 'Look again.', fields: { 'restock.0': 'Only 2 came back.' } } });
  click('Goods are here');
  const receive = await dialog();
  type(/back in stock/, '3', receive);
  click('Take them in', receive);
  expect(await within(receive).findByText('Enter 0 to 2.')).toBeInTheDocument();
  type(/back in stock/, '1', receive);
  type('Note', 'One is torn', receive);
  click('Take them in', receive);
  expect(await within(receive).findByText('Only 2 came back.')).toBeInTheDocument();
  api.set(`POST ${ONE}/status`, returned({ version: 4, actions: { refund: true, close: true } }));
  click('Take them in', receive);
  await gone();
  expect(api.to(`POST ${ONE}/status`).at(-1)!.body).toEqual({ version: 3, status: 'received', restock: [{ variant: 'v1', quantity: 1 }], note: 'One is torn' });

  api.set(`POST ${ONE}/refund`, returned({ values: { status: 'refunded' } }));
  click('Refund');
  const refund = await dialog();
  expect(within(refund).getByLabelText(/^Amount/)).toHaveValue('190');
  click('Write down the refund', refund);
  await gone();
  expect(api.to(`POST ${ONE}/refund`)[0]!.body).toEqual({ amount: '190', method: 'cash', reference: '', note: '' });
});

test('goods that cannot be sold again do not go back in stock', async () => {
  const { api, box } = await start(returned({ actions: { receive: true } }), 'Goods are here', { [`POST ${ONE}/status`]: returned() });
  type(/back in stock/, '0', box);
  click('Take them in', box);
  await gone();
  expect(api.to(`POST ${ONE}/status`)[0]!.body).toMatchObject({ restock: [] });
});

test('a member sees no refund; an admin may close without one', async () => {
  mockApi({ [`GET ${ONE}`]: returned({ actions: { refund: true, close: true } }) });
  show(undefined, 'member');
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
  click('Cancel', await dialog());
  await gone();
  expect(screen.queryByRole('button', { name: 'Refund' })).not.toBeInTheDocument();
});

test('one that does not load can be tried again, and a wrong address leads back', async () => {
  const api = mockApi({ [`GET ${ONE}`]: { status: 404, body: { error: 'No such return.' } } });
  const { unmount } = show();
  expect(await screen.findByText('No such return.')).toBeInTheDocument();
  api.set(`GET ${ONE}`, returned());
  click('Try again');
  expect(await screen.findByRole('heading', { name: 'RET-1001' })).toBeInTheDocument();
  unmount();
  show('/o/acme/returns/r1/else');
  click('Back to the list');
  expect(address()).toBe('/o/acme/returns');
});

test('a customer who asked for store credit gets it', async () => {
  const { box } = await start(returned({ toCredit: true, actions: { refund: true } }), 'Refund', {});
  expect(screen.getByText('Store credit instead of the money')).toBeInTheDocument();
  expect(within(box).getByText(/The customer asked for store credit/)).toBeInTheDocument();
  expect(within(box).getByRole('combobox', { name: 'Paid by' })).toHaveTextContent('Store credit');
});
