/** What a person types for an order, and the order the server is sent. */
import { ADDRESS_PARTS, isAmount, isCount, NO_ADDRESS, text, yes, type Address, type Level, type Order } from '../api.ts';
import { isEmptyAddress, type Errors } from '../common.tsx';

export type FormLine = { variant: string; name: string; sku: string; image: string | null; quantity: string; price: string };
export type OrderForm = {
  customer: string; name: string; email: string; phone: string; lines: FormLine[]; delivery: Address; billing: Address; sameBilling: boolean;
  channel: string; payOnDelivery: boolean; discountKind: 'amount' | 'percent'; discount: string; discountCode: string;
  /** The code of a coupon from Marketing; it takes the place of the discount. */
  coupon: string;
  /** A shipping rate's id, `own` for a charge typed here, or '' for none. */
  shippingRate: string; shipping: string; points: string;
  /** Store credit of the known customer to pay with. */
  credit: string; reference: string; note: string; paid: boolean; method: string; payReference: string;
};

export const newOrder = (channel: string, method: string): OrderForm => ({
  customer: '', name: '', email: '', phone: '', lines: [], delivery: NO_ADDRESS, billing: NO_ADDRESS, sameBilling: true, channel, payOnDelivery: false,
  discountKind: 'amount', discount: '', discountCode: '', coupon: '', shippingRate: '', shipping: '', points: '', credit: '', reference: '', note: '', paid: false, method, payReference: '',
});

const amount = (n: number) => (n ? String(n) : '');
const address = (a: Address): Address => ({ ...NO_ADDRESS, ...a });

/** The form of an order that is being changed. */
export const formOf = (order: Order): OrderForm => ({
  ...newOrder(text(order.record, 'channel'), ''),
  customer: text(order.record, 'customer'), name: text(order.record, 'customerName'), email: text(order.record, 'email'), phone: text(order.record, 'phone'),
  lines: order.lines.map((l) => ({ variant: l.variant, name: l.title, sku: l.sku, image: l.image, quantity: String(l.quantity), price: String(l.price) })),
  delivery: address(order.delivery), billing: address(order.billing ?? NO_ADDRESS), sameBilling: !order.billing, payOnDelivery: yes(order.record, 'payOnDelivery'),
  ...(order.coupon
    ? { coupon: order.coupon }
    : { discountKind: order.discountKind, discount: amount(order.discountValue), discountCode: text(order.record, 'discountCode') }),
  shippingRate: order.shippingRate ?? (order.shipping ? 'own' : ''), shipping: order.shippingRate ? '' : amount(order.shipping),
  reference: text(order.record, 'reference'), note: text(order.record, 'note'),
});

/** The lines with one more piece of a product: a new line, or one more on the line it already has. */
export function withProduct(lines: FormLine[], level: Level, name: string): FormLine[] {
  if (lines.some((l) => l.variant === level.variant)) {
    return lines.map((l) => (l.variant === level.variant ? { ...l, quantity: String(Number(l.quantity) + 1) } : l));
  }
  return [...lines, { variant: level.variant, name, sku: level.sku, image: level.image, quantity: '1', price: String(level.price) }];
}

/** What is wrong with the numbers of the form, by field; the server checks everything else. */
export function problems(form: OrderForm): Errors {
  const errors: Errors = {};
  form.lines.forEach((l, i) => {
    if (!isCount(l.quantity) || Number(l.quantity) < 1) errors[`lines.${i}`] = 'Enter how many.';
    else if (!isAmount(l.price)) errors[`lines.${i}`] = 'Enter a price such as 120 or 99.50.';
  });
  if (form.discount && !form.coupon.trim() && !isAmount(form.discount)) errors.discount = 'Enter a number such as 10 or 99.50.';
  if (form.shippingRate === 'own' && !isAmount(form.shipping)) errors.shipping = 'Enter an amount such as 120 or 99.50.';
  if (form.points && !isCount(form.points)) errors.points = 'Enter a whole number of points.';
  if (form.credit && !isAmount(form.credit)) errors.credit = 'Enter an amount such as 120 or 99.50.';
  return errors;
}

/** The order as the server takes it. `version`: of the order that is being changed, which has its points and payments already. */
export function inputOf(form: OrderForm, version?: number): Record<string, unknown> {
  const trimmed = (a: Address) => Object.fromEntries(ADDRESS_PARTS.map((p) => [p, a[p].trim()]));
  return {
    ...(version === undefined ? {} : { version }),
    customer: form.customer || null, name: form.name, email: form.email, phone: form.phone,
    lines: form.lines.map((l) => ({ variant: l.variant, quantity: Number(l.quantity), price: l.price.trim() })),
    delivery: trimmed(form.delivery), billing: form.sameBilling || isEmptyAddress(form.billing) ? null : trimmed(form.billing),
    channel: form.channel || null, payOnDelivery: form.payOnDelivery,
    ...(form.coupon.trim()
      ? { coupon: form.coupon.trim() }
      : { discountKind: form.discountKind, discount: form.discount.trim() || '0', discountCode: form.discountCode }),
    shippingRate: form.shippingRate && form.shippingRate !== 'own' ? form.shippingRate : null,
    shipping: form.shippingRate === 'own' ? form.shipping.trim() : null,
    points: Number(form.points), ...(version === undefined ? { credit: form.credit.trim() || '0' } : {}), reference: form.reference, note: form.note,
    payment: form.paid ? { method: form.method, reference: form.payReference } : null,
  };
}
