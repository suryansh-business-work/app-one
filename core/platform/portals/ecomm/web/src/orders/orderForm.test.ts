import { jar, level, order } from '../test/fixtures.tsx';
import { formOf, inputOf, problems, withProduct } from './orderForm.ts';

test('one more piece goes on the line the product has; other lines stay', () => {
  const lines = withProduct(withProduct(withProduct([], level(), 'Shirt'), jar, 'Jar'), level(), 'Shirt');
  expect(lines.map((l) => [l.name, l.quantity, l.price])).toEqual([['Shirt', '2', '100'], ['Jar', '1', '50.5']]);
});

test('a coupon takes the place of the discount and goes back with every change', () => {
  const form = formOf(order({ coupon: 'XMAS', discountKind: 'percent', discountValue: 10, values: { discountCode: 'XMAS' } }));
  expect([form.coupon, form.discount, form.discountCode]).toEqual(['XMAS', '', '']);
  const sent = inputOf({ ...form, discount: 'x' }, 3);
  expect(sent).toMatchObject({ coupon: 'XMAS' });
  expect(sent).not.toHaveProperty('discount');
  expect(problems({ ...form, discount: 'x' })).toEqual({});
  expect(problems({ ...form, discount: 'x', coupon: ' ' })).toHaveProperty('discount');
});

test('an order without a charge, channel or customer is sent without them', () => {
  const form = formOf(order({ values: { channel: null, customer: null } }));
  expect([form.shippingRate, form.shipping]).toEqual(['', '']);
  expect(inputOf(form, 3)).toMatchObject({ version: 3, channel: null, customer: null, shippingRate: null, shipping: null });
});
