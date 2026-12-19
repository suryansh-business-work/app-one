import { formatDate } from '@dashapp/platform-ui';
import { mockApi, record } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { StockPage } from './StockPage.tsx';
import { choose, click, dialog, jar, level, M, open, page, pick, SHOP, type } from './test/fixtures.tsx';

const STOCK = `GET ${SHOP}/stock`;
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

test('lists what is left, what is low and what moved', async () => {
  const api = mockApi({ [STOCK]: { items: [level(), jar], total: 2 }, [`GET ${M('stock-movements')}`]: page([record({ sku: 'SKU-1', kind: 'sold', quantity: -1, balance: 4 })]) });
  open(<StockPage title="Stock" />, '/o/acme/stock');
  expect(await screen.findByRole('link', { name: 'Cotton shirt (M)' })).toHaveAttribute('href', '/o/acme/products/p1');
  expect(screen.getByText('Low stock')).toBeInTheDocument();
  expect(screen.getByText('Not tracked')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /Running low/ }));
  await waitFor(() => expect(api.to(STOCK).at(-1)!.query.get('only')).toBe('low'));
  fireEvent.click(screen.getByRole('tab', { name: 'Movements' }));
  expect(await screen.findByText('Sold')).toBeInTheDocument();
});

test('changes the stock of ticked products', async () => {
  const api = mockApi({ [STOCK]: { items: [level(), jar], total: 2 }, [`POST ${SHOP}/stock`]: { status: 422, body: { error: 'Look again.', fields: { 'lines.0': 'Only 4 are left.' } } } });
  open(<StockPage title="Stock" />, '/o/acme/stock?selectedtab=low');
  await screen.findByRole('link', { name: 'Cotton shirt (M)' });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cotton shirt (M)' }));
  // The one over the table, not the one in the header.
  fireEvent.click(screen.getAllByRole('button', { name: 'Change stock' }).at(-1)!);
  const box = await dialog();
  click('Save the stock', box);
  expect(await within(box).findByText('Enter how many.')).toBeInTheDocument();
  await choose('What happened', 'Goods left', box);
  type('Pieces of Cotton shirt (M)', '9', box);
  expect(within(box).getByText(/4 now, -5 after/)).toBeInTheDocument();
  await choose('Reason', /Damaged/, box);
  type('Note', 'Water', box);
  click('Save the stock', box);
  expect(await within(box).findByText('Only 4 are left.')).toBeInTheDocument();
  type('Pieces of Cotton shirt (M)', '1', box);
  api.set(`POST ${SHOP}/stock`, { lines: [] });
  click('Save the stock', box);
  await gone();
  expect(api.to(`POST ${SHOP}/stock`)[1]!.body).toEqual({ lines: [{ variant: 'v1', change: -1 }], why: 'damaged', note: 'Water' });
});

test('takes goods in and counts the shelf for products that are looked up', async () => {
  const api = mockApi({ [STOCK]: { items: [], total: 0 }, [`POST ${SHOP}/stock`]: { lines: [] } });
  open(<StockPage title="Stock" />, '/o/acme/stock');
  expect(await screen.findByText('No products yet.')).toBeInTheDocument();
  api.set(STOCK, { items: [level(), jar], total: 2 });
  click('Change stock');
  let box = await dialog();
  click('Save the stock', box);
  expect(await within(box).findByText('Add at least one product.')).toBeInTheDocument();
  await pick('Add a product', 'shirt', /Cotton shirt/, box);
  // Picked twice: still one line.
  await pick('Add a product', 'shirt', /Cotton shirt/, box);
  await pick('Add a product', 'jar', /Glass jar/, box);
  click('Leave out Glass jar', box);
  type('Pieces of Cotton shirt (M)', '6', box);
  expect(within(box).getByText(/4 now, 10 after/)).toBeInTheDocument();
  click('Save the stock', box);
  await gone();
  expect(api.to(`POST ${SHOP}/stock`)[0]!.body).toEqual({ lines: [{ variant: 'v1', change: 6 }], why: null, note: '' });

  click('Change stock');
  box = await dialog();
  await choose('What happened', 'I counted the shelf', box);
  await pick('Add a product', 'jar', /Glass jar/, box);
  type('Pieces of Glass jar', '7', box);
  click('Save the stock', box);
  await gone();
  expect(api.to(`POST ${SHOP}/stock`)[1]!.body).toEqual({ lines: [{ variant: 'v2', count: 7 }], why: null, note: '' });
});

test('goods near their date, and labels for them', async () => {
  const old = level({ batch: 'B7', expiresOn: '2026-12-01', expired: true });
  mockApi({ [STOCK]: { items: [old, level({ variant: 'v3', label: 'L', expiresOn: '2027-01-05' }), jar], total: 3 } });
  open(<StockPage title="Stock" />, '/o/acme/stock?selectedtab=expiring');
  expect(await screen.findByText(`Past since ${formatDate('2026-12-01')}`)).toBeInTheDocument();
  expect(screen.getByText(formatDate('2027-01-05'))).toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cotton shirt (M)' }));
  click('Print labels');
  const box = await dialog();
  expect(within(box).getByText(`Batch B7 · Best before ${formatDate('2026-12-01')}`)).toBeInTheDocument();
  click('Close', box);
  await gone();
});

test('nothing is out of stock', async () => {
  mockApi({ [STOCK]: { items: [], total: 0 } });
  open(<StockPage title="Stock" />, '/o/acme/stock?selectedtab=out');
  expect(await screen.findByText('Nothing here. Good.')).toBeInTheDocument();
});
