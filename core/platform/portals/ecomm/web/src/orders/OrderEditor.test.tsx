import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { address, buyer, choose, click, home, jar, level, line, M, open, order, page, pick, quote, search, SHOP, type } from '../test/fixtures.tsx';
import { OrdersPage } from './OrdersPage.tsx';

const NEW = '/o/acme/orders/new';
const EDIT = '/o/acme/orders/o1/edit';
const stock = { [`GET ${SHOP}/stock`]: { items: [level(), jar], total: 2 } };
const show = (path: string) => open(<OrdersPage title="Orders" />, path);

test('places an order for a known customer with points, a rate and a payment', async () => {
  const api = mockApi({
    ...stock, [`GET ${M('customers')}`]: page([buyer]), [`GET ${M('customers')}/c1`]: buyer, [`POST ${SHOP}/orders/quote`]: quote(), [`POST ${SHOP}/orders`]: order(), [`GET ${SHOP}/orders/o1`]: order(),
  });
  show(NEW);
  click('Place the order');
  expect(await screen.findByText('Add at least one product.')).toBeInTheDocument();

  await pick('Add a product', '890', /Cotton shirt \(M\)/);
  expect(api.to(`GET ${SHOP}/stock`)[0]!.query.get('active')).toBe('true');
  const row = await screen.findByRole('group', { name: 'Cotton shirt (M)' });
  expect(await within(row).findByText('₹200.00')).toBeInTheDocument();
  expect(screen.getByText('Earns 2 points.')).toBeInTheDocument();
  // The same product again is one more piece; another one is a line of its own.
  await pick('Add a product', 'shirt', /Cotton shirt \(M\)/);
  expect(within(row).getByLabelText('Pieces')).toHaveValue('2');
  await pick('Add a product', 'jar', /Glass jar/);
  type(/^Price/, '45.50', await screen.findByRole('group', { name: 'Glass jar' }));
  click('Remove Cotton shirt (M)');

  await pick(/Known customer/, 'asha', 'Asha Rao');
  await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Asha Rao'));
  expect(screen.getByLabelText('Postal code')).toHaveValue('411001');
  type('Points to use', '20');
  await choose('Shipping', 'Courier · ₹40.00 · 3 days');
  fireEvent.click(screen.getByLabelText('Already paid'));
  await choose('Paid by', 'Card');
  type('Payment reference', 'TX1');
  await choose('Discount is', 'A percentage');
  type('Discount (%)', '10');
  type('Discount code', 'XMAS');
  await choose('Sold through', /Phone/i);
  type('Reference', 'WEB-1');
  type('Note', 'Gift');
  fireEvent.click(screen.getByLabelText('Pay on delivery'));
  click('Place the order');
  await waitFor(() => expect(address()).toBe('/o/acme/orders/o1'));
  expect(api.to(`POST ${SHOP}/orders`)[0]!.body).toMatchObject({
    customer: 'c1', name: 'Asha Rao', lines: [{ variant: 'v2', quantity: 1, price: '45.50' }], delivery: { city: 'Pune' }, billing: null, shippingRate: 's1', shipping: null, points: 20,
    discountKind: 'percent', discount: '10', discountCode: 'XMAS', reference: 'WEB-1', note: 'Gift', payOnDelivery: true, payment: { method: 'card', reference: 'TX1' },
  });
  expect(await screen.findByText('Order ORD-1001 was placed.')).toBeInTheDocument();
});

test('says what is short, what does not fit and which numbers are wrong', async () => {
  const api = mockApi({ ...stock, [`POST ${SHOP}/orders/quote`]: quote({ lines: [{ ...line(), left: 1, short: true }], shippingRates: [] }), [`POST ${SHOP}/orders`]: { status: 422, body: { error: 'Look again.', fields: { 'lines.0': 'Only 1 left.', 'delivery.city': 'Use at most 200 characters.', email: 'Enter a full email address.' } } } });
  show(NEW);
  await pick('Add a product', 'shirt', /Cotton shirt/);
  const row = await screen.findByRole('group', { name: 'Cotton shirt (M)' });
  expect(await within(row).findByText('Only 1 in stock.')).toBeInTheDocument();

  type('Pieces', '0', row);
  type('Discount (₹)', 'x');
  await choose('Shipping', 'Another charge');
  click('Place the order');
  expect(within(row).getByText('Enter how many.')).toBeInTheDocument();
  expect(screen.getByText('Enter a number such as 10 or 99.50.')).toBeInTheDocument();
  expect(screen.getByText('Enter an amount such as 120 or 99.50.')).toBeInTheDocument();
  type('Pieces', '2', row);
  type(/^Price/, 'x', row);
  click('Place the order');
  expect(within(row).getByText('Enter a price such as 120 or 99.50.')).toBeInTheDocument();

  type(/^Price/, '100', row);
  type('Discount (₹)', '');
  type('Shipping charge (₹)', '30');
  fireEvent.click(screen.getByLabelText('Bill to the same address'));
  type('City', 'Delhi', screen.getByRole('group', { name: 'Billing address' }));
  type('Name', 'Ravi');
  type('Email', 'ravi');
  type('Phone', '123');
  type('City', 'Pune', screen.getByRole('group', { name: 'Delivery address' }));
  click('Place the order');
  expect(await within(row).findByText('Only 1 left.')).toBeInTheDocument();
  expect(screen.getByText('Use at most 200 characters.')).toBeInTheDocument();
  expect(api.to(`POST ${SHOP}/orders`)[0]!.body).toMatchObject({ customer: null, shipping: '30', shippingRate: null, discount: '0', billing: { city: 'Delhi' }, delivery: { city: 'Pune' }, payment: null });
});

test('a quote the server refuses shows why; so does an answer that never came', async () => {
  const api = mockApi({ ...stock, [`POST ${SHOP}/orders/quote`]: { status: 422, body: { error: 'Look again.', fields: { 'lines.0': 'Cotton shirt is not on sale.' } } } });
  show(NEW);
  await pick('Add a product', 'shirt', /Cotton shirt/);
  expect(await screen.findByText('Cotton shirt is not on sale.')).toBeInTheDocument();
  expect(screen.getByText('Look again.')).toBeInTheDocument();
  const fails = () => { throw new TypeError('No network.'); };
  api.set(`POST ${SHOP}/orders/quote`, fails);
  api.set(`POST ${SHOP}/orders`, fails);
  type('Pieces', '3');
  expect(await screen.findByText('No network.')).toBeInTheDocument();
  click('Place the order');
  await waitFor(() => expect(screen.getAllByText('No network.')).toHaveLength(2));
});

test('a coupon hides the discount; one that does not count says why', async () => {
  const api = mockApi({ ...stock, [`POST ${SHOP}/orders/quote`]: { status: 422, body: { error: 'Look again.', fields: { coupon: 'This coupon has ended.' } } } });
  show(NEW);
  await pick('Add a product', 'shirt', /Cotton shirt/);
  type('Coupon', 'OLD10');
  expect(screen.queryByLabelText('Discount (₹)')).not.toBeInTheDocument();
  expect(await screen.findByText('This coupon has ended.')).toBeInTheDocument();
  api.set(`POST ${SHOP}/orders/quote`, quote({ fee: 25 }));
  type('Coupon', '');
  expect(await screen.findByText('Paying on delivery')).toBeInTheDocument();
  expect(screen.getByLabelText('Discount (₹)')).toBeInTheDocument();
  expect(api.to(`POST ${SHOP}/orders/quote`).some((c) => (c.body as { coupon?: string }).coupon === 'OLD10')).toBe(true);
});

test('a customer that cannot be read leaves the form as it was; leaving the customer out empties the points', async () => {
  const api = mockApi({ ...stock, [`GET ${M('customers')}`]: page([buyer]), [`GET ${M('customers')}/c1`]: { status: 500, body: { error: 'Try later.' } } });
  show(NEW);
  await pick(/Known customer/, 'asha', 'Asha Rao');
  expect(await screen.findByText('Try later.')).toBeInTheDocument();
  expect(screen.getByLabelText('Name')).toHaveValue('');
  api.set(`GET ${M('customers')}/c1`, buyer);
  fireEvent.click(screen.getByTitle('Clear'));
  await pick(/Known customer/, 'asha', 'Asha Rao');
  expect(await screen.findByText('120 points to use.')).toBeInTheDocument();
  type('Points to use', 'many');
  await pick('Add a product', 'shirt', /Cotton shirt/);
  click('Place the order');
  expect(await screen.findByText('Enter a whole number of points.')).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Clear'));
  expect(screen.queryByLabelText('Points to use')).not.toBeInTheDocument();
});

test('changes an order that waits for its payment', async () => {
  const before = order({ actions: { change: true }, shippingRate: 'old', billing: home, values: { payOnDelivery: true } });
  const api = mockApi({ ...stock, [`GET ${SHOP}/orders/o1`]: before, [`POST ${SHOP}/orders/o1/quote`]: quote(), [`PUT ${SHOP}/orders/o1`]: before });
  show('/o/acme/orders/o1');
  fireEvent.click(await screen.findByRole('button', { name: 'Change order' }));
  expect(await screen.findByRole('heading', { name: 'Change order ORD-1001' })).toBeInTheDocument();
  expect(screen.queryByLabelText(/Known customer/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Already paid')).not.toBeInTheDocument();
  // The rate it has is not among those that fit now; it stays chosen.
  expect(screen.getByRole('combobox', { name: 'Shipping' })).toHaveTextContent('The chosen rate');
  type('Pieces', '3');
  click('Save the order');
  await waitFor(() => expect(address()).toBe('/o/acme/orders/o1'));
  expect(api.to(`PUT ${SHOP}/orders/o1`)[0]!.body).toMatchObject({ version: 3, customer: 'c1', lines: [{ variant: 'v1', quantity: 3, price: '100' }], discount: '10', shippingRate: 'old', billing: { city: 'Pune' }, payment: null });
});

test('an order with its own shipping charge keeps it; Cancel goes back', async () => {
  mockApi({ ...stock, [`GET ${SHOP}/orders/o1`]: order({ actions: { change: true }, shipping: 30, discountValue: 0 }), [`POST ${SHOP}/orders/o1/quote`]: quote() });
  show(EDIT);
  expect(await screen.findByLabelText('Shipping charge (₹)')).toHaveValue('30');
  expect(screen.getByLabelText('Discount (₹)')).toHaveValue('');
  click('Cancel');
  expect(address()).toBe('/o/acme/orders/o1');
});

test('an order that was packed cannot be changed', async () => {
  mockApi({ [`GET ${SHOP}/orders/o1`]: order() });
  show(EDIT);
  expect(await screen.findByText(/Only an order that is still waiting/)).toBeInTheDocument();
  click('Open the order');
  expect(address()).toBe('/o/acme/orders/o1');
});

test('the product picker says when nothing matches or the search fails', async () => {
  const api = mockApi({ [`GET ${SHOP}/stock`]: { items: [], total: 0 } });
  show(NEW);
  const input = search('Add a product', 'zzz');
  expect(await screen.findByText('No product matches.')).toBeInTheDocument();
  api.set(`GET ${SHOP}/stock`, { status: 500, body: { error: 'Search is asleep.' } });
  search('Add a product', 'yyy');
  expect(await screen.findByText('Search is asleep.')).toBeInTheDocument();
  fireEvent.blur(input);
});

test('a newer change wins over sums that are still under way', async () => {
  const api = mockApi({ ...stock, [`POST ${SHOP}/orders/quote`]: quote({ total: 570 }) });
  const real = fetch;
  let waiting = 0;
  // The first sums never arrive: they are given up when the form changes.
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => (path.endsWith('/quote') && waiting++ === 0
    ? new Promise((_, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('Given up.', 'AbortError'))); })
    : real(path, init)));
  show(NEW);
  await pick('Add a product', 'shirt', /Cotton shirt/);
  await waitFor(() => expect(waiting).toBe(1));
  type('Pieces', '3');
  expect(await screen.findByText('₹570.00')).toBeInTheDocument();
  expect(screen.queryByText('Given up.')).not.toBeInTheDocument();
  expect(api.to(`POST ${SHOP}/orders/quote`)).toHaveLength(1);
});

test('a customer pays with store credit', async () => {
  const rich = { ...buyer, values: { ...buyer.values, points: 0, credit: 80 } };
  const api = mockApi({ ...stock, [`GET ${M('customers')}`]: page([buyer]), [`GET ${M('customers')}/c1`]: rich, [`POST ${SHOP}/orders/quote`]: quote({ creditUsed: 50, due: 140 }), [`POST ${SHOP}/orders`]: order(), [`GET ${SHOP}/orders/o1`]: order() });
  show(NEW);
  await pick(/Known customer/, 'asha', 'Asha Rao');
  expect(await screen.findByText('₹80.00 to use.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Points to use')).not.toBeInTheDocument();
  await pick('Add a product', 'shirt', /Cotton shirt/);
  type('Store credit to use (₹)', 'x');
  click('Place the order');
  expect(await screen.findByText('Enter an amount such as 120 or 99.50.')).toBeInTheDocument();
  type('Store credit to use (₹)', '50');
  expect(await screen.findByText('− ₹50.00')).toBeInTheDocument();
  expect(screen.getByText('₹140.00')).toBeInTheDocument();
  click('Place the order');
  await waitFor(() => expect(address()).toBe('/o/acme/orders/o1'));
  expect(api.to(`POST ${SHOP}/orders`)[0]!.body).toMatchObject({ credit: '50' });
});
