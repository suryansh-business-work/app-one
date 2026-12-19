import { mockApi, record } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Collection } from './api.ts';
import { CollectionsPage } from './CollectionsPage.tsx';
import { address, choose, click, dialog, jar, level, M, open, page, pick, SHOP, type } from './test/fixtures.tsx';

const ALL = `${SHOP}/collections`;
const ONE = `${ALL}/s1`;
const PREVIEW = `POST ${ALL}/preview`;
const shirt = { id: 'p1', name: 'Cotton shirt', price: 100, status: 'active', image: 'f1' };
const glass = { id: 'p2', name: 'Glass jar', price: 50.5, status: 'draft', image: null };
const collection = (change: Partial<Collection> = {}, values: Record<string, unknown> = {}): Collection => ({
  record: record({ name: 'Summer', slug: 'summer', kind: 'chosen', active: true, position: 0, ...values }, { id: 's1', version: 2 }), products: [shirt, glass], total: 2, ...change,
});
const stock = { [`GET ${SHOP}/stock`]: { items: [level(), level({ variant: 'v9', label: 'L', sku: 'SKU-9' }), jar], total: 3 } };
const show = (path = '/o/acme/collections/s1') => open(<CollectionsPage title="Collections" />, path);
const names = () => within(screen.getByRole('list')).getAllByRole('listitem').map((li) => within(li).getByText(/shirt|jar/).textContent);

test('lists them and opens one or a new one', async () => {
  const api = mockApi({ [`GET ${M('collections')}`]: page([collection().record]), [`GET ${ONE}`]: collection() });
  show('/o/acme/collections');
  fireEvent.click(await screen.findByText('Summer'));
  expect(await screen.findByRole('heading', { name: 'Summer' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'See it in the shop' })).toHaveAttribute('href', '/p/acme/shop?collection=summer');
  click('Back to the list');
  click('New collection');
  expect(address()).toBe('/o/acme/collections/new');
  expect(screen.getByText('Nothing chosen yet.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  expect(api.to(`GET ${ONE}`)).toHaveLength(1);
});

test('makes one with chosen products in their order', async () => {
  const api = mockApi({ ...stock, [`POST ${ALL}`]: { status: 422, body: { error: 'Look again.', fields: { products: 'Choose existing products.' } } }, [`GET ${ONE}`]: collection() });
  show('/o/acme/collections/new');
  click('Save the collection');
  expect(await screen.findByText('Name is required')).toBeInTheDocument();
  expect(api.to(`POST ${ALL}`)).toHaveLength(0);
  type(/^Name/, 'Summer');
  await pick('Add a product', 'shirt', /Cotton shirt \(M\)/);
  // Another size is the same product.
  await pick('Add a product', 'shirt', /Cotton shirt \(L\)/);
  await pick('Add a product', 'jar', /Glass jar/);
  expect(names()).toEqual(['Cotton shirt', 'Glass jar']);
  expect(screen.getByRole('button', { name: 'Move Cotton shirt up' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Move Glass jar down' })).toBeDisabled();
  click('Move Glass jar up');
  expect(names()).toEqual(['Glass jar', 'Cotton shirt']);
  click('Move Glass jar down');
  click('Move Glass jar up');
  click('Save the collection');
  expect(await screen.findByText('Choose existing products.')).toBeInTheDocument();
  click('Take out Cotton shirt');
  api.set(`POST ${ALL}`, collection());
  click('Save the collection');
  await waitFor(() => expect(address()).toBe('/o/acme/collections/s1'));
  expect(api.to(`POST ${ALL}`).map((c) => (c.body as { products: string[] }).products)).toEqual([['p2', 'p1'], ['p2']]);
  expect(api.to(`POST ${ALL}`)[1]!.body).toMatchObject({ values: { name: 'Summer', kind: 'chosen', active: true, from: null } });
});

test('rules show at once what they find', async () => {
  const api = mockApi({ [`GET ${ONE}`]: collection(), [PREVIEW]: { products: [shirt], total: 30 }, [`PUT ${ONE}`]: collection({}, { kind: 'rules' }) });
  show();
  await screen.findByText('Draft');
  await choose(/^Products are/, /rules/i);
  expect(await screen.findByText('The first 1 of 30.')).toBeInTheDocument();
  api.set(PREVIEW, { products: [shirt], total: 1 });
  type(/Price up to/, '500');
  expect(await screen.findByText('1 in all.')).toBeInTheDocument();
  expect(api.to(PREVIEW).at(-1)!.body).toMatchObject({ values: { kind: 'rules', priceTo: 500, onlyInStock: false } });
  api.set(PREVIEW, { status: 422, body: { error: 'Must be at least the lowest price.' } });
  type(/Price from/, '900');
  expect(await screen.findByText('Must be at least the lowest price.')).toBeInTheDocument();
  api.set(PREVIEW, { products: [], total: 0 });
  type(/Price from/, '400');
  expect(await screen.findByText('No product on sale fits these rules.')).toBeInTheDocument();
  click('Save the collection');
  expect(await screen.findByText('The collection was saved.')).toBeInTheDocument();
  const body = api.to(`PUT ${ONE}`)[0]!.body;
  expect(body).toMatchObject({ version: 2, values: { name: 'Summer', kind: 'rules', priceFrom: 400 } });
  expect(body).not.toHaveProperty('products');
});

test('one with rules starts without chosen products; sums that are late are given up', async () => {
  mockApi({ [`GET ${ONE}`]: collection({}, { kind: 'rules' }), [PREVIEW]: { products: [shirt], total: 1 }, [`PUT ${ONE}`]: () => { throw new TypeError('No network.'); } });
  const real = fetch;
  let waiting = 0;
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => (path.endsWith('/preview') && waiting++ === 0
    ? new Promise((_, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('Given up.', 'AbortError'))); })
    : real(path, init)));
  show();
  await waitFor(() => expect(waiting).toBe(1));
  fireEvent.click(screen.getByLabelText('Only what is in stock'));
  expect(await screen.findByText('1 in all.')).toBeInTheDocument();
  expect(screen.queryByText('Given up.')).not.toBeInTheDocument();
  await choose(/^Products are/, /chosen/i);
  expect(screen.getByText('Nothing chosen yet.')).toBeInTheDocument();
  click('Save the collection');
  expect(await screen.findByText('No network.')).toBeInTheDocument();
});

test('is deleted after saying yes', async () => {
  const api = mockApi({ [`GET ${ONE}`]: collection(), [`GET ${M('collections')}`]: page([]), [`DELETE ${ONE}`]: { status: 409, body: { error: 'Try later.' } } });
  show();
  const remove = async (answer: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    click(answer, await dialog());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  };
  await remove('Cancel');
  expect(api.to(`DELETE ${ONE}`)).toHaveLength(0);
  await remove('Delete');
  expect(await screen.findByText('Try later.')).toBeInTheDocument();
  api.set(`DELETE ${ONE}`, new Response(null, { status: 204 }));
  await remove('Delete');
  await waitFor(() => expect(address()).toBe('/o/acme/collections'));
});

test('a wrong address leads back', async () => {
  mockApi({ [`GET ${M('collections')}`]: page([]) });
  show('/o/acme/collections/s1/else');
  click('Back to the list');
  expect(await screen.findByText('No collections yet.')).toBeInTheDocument();
});
