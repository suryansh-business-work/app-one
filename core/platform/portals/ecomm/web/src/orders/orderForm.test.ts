import { jar, level, order } from '../test/fixtures.tsx';
import { formOf, inputOf, withProduct } from './orderForm.ts';

test('one more piece goes on the line the product has; other lines stay', () => {
  const lines = withProduct(withProduct(withProduct([], level(), 'Shirt'), jar, 'Jar'), level(), 'Shirt');
  expect(lines.map((l) => [l.name, l.quantity, l.price])).toEqual([['Shirt', '2', '100'], ['Jar', '1', '50.5']]);
});

test('an order without a charge, channel or customer is sent without them', () => {
  const form = formOf(order({ values: { channel: null, customer: null } }));
  expect([form.shippingRate, form.shipping]).toEqual(['', '']);
  expect(inputOf(form, 3)).toMatchObject({ version: 3, channel: null, customer: null, shippingRate: null, shipping: null });
});
