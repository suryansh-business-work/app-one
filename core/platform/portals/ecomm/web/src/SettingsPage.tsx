/** The shop's settings: the page shoppers open, how they pay, what stands on invoices, how orders are counted and taxed, returns, stock, emails, and what keeps customers: accounts, points, store credit, gift cards, friends and reminders. */
import { ApiError, Card, errorMessage, moneyLabel, notifySuccess, request, SectionHeader, useApi, useConfirm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { isAmount, isCount, linesOf, type Settings } from './api.ts';
import { act, Choice, Field, Loaded, Row, Toggle, useShop, type Errors } from './common.tsx';

type Key = Exclude<keyof Settings, 'version' | 'publishNeeds'>;
type Form = Record<Key, string | boolean>;
type Item = {
  key: Key; label: string; help?: string; kind?: 'long' | 'lines' | 'amounts' | 'amount' | 'count' | 'switch' | 'choice'; options?: Array<{ value: string; label: string }>;
  /** Shown only while this is on, or while this says so. */
  when?: Key | ((form: Form) => boolean);
};

const CARDS: Array<[string, Item[]]> = [
  ['The shop', [
    { key: 'shopName', label: 'Shop name' },
    { key: 'legalName', label: 'Company name on invoices' },
    { key: 'taxNumber', label: 'Tax number', help: 'Such as a GST or VAT number.' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone' },
    { key: 'website', label: 'Website' },
    { key: 'address', label: 'Address', kind: 'long' },
    { key: 'invoiceNote', label: 'Note under every invoice', kind: 'long' },
  ]],
  ['Shop page', [
    { key: 'pageOn', label: 'Let shoppers open the shop page', kind: 'switch', help: 'Everyone with its address can look and order.' },
    { key: 'tagline', label: 'Line under the shop’s name', when: 'pageOn' },
    { key: 'whatsapp', label: 'WhatsApp number', help: 'With the country code.', when: 'pageOn' },
    { key: 'announcement', label: 'Announcement over every page', help: 'Such as a sale or closing days.', kind: 'long', when: 'pageOn' },
    { key: 'socialLinks', label: 'Social links', kind: 'lines', help: 'One address per line, starting with https://.', when: 'pageOn' },
    { key: 'reviewsOn', label: 'Shoppers may review what they received', kind: 'switch', help: 'Reviews show after someone checked them.', when: 'pageOn' },
    { key: 'stockAlertsOn', label: 'Shoppers may ask for an email when something is back', kind: 'switch', when: 'pageOn' },
    { key: 'shoppersCancel', label: 'Shoppers may cancel an order that is not packed yet', kind: 'switch', when: 'pageOn' },
  ]],
  ['Paying', [
    { key: 'codFee', label: 'Charge for paying on delivery ({currency})', kind: 'amount', help: '0 for none. Also added to orders entered here.' },
    { key: 'codOn', label: 'Shoppers may pay on delivery', kind: 'switch' },
    { key: 'codMin', label: 'Pay on delivery from ({currency})', kind: 'amount', when: 'codOn' },
    { key: 'codMax', label: 'Pay on delivery up to ({currency})', kind: 'amount', help: '0 for any amount.', when: 'codOn' },
    { key: 'codBlocked', label: 'No pay on delivery at postal codes starting with', kind: 'lines', help: 'One per line.', when: 'codOn' },
    { key: 'payLaterOn', label: 'Shoppers may order first and pay afterwards', kind: 'switch', help: 'By a bank transfer or a payment link, say.' },
    { key: 'payNote', label: 'How to pay', kind: 'long', help: 'Shown after ordering and in the email: an account number, a payment link.', when: (f) => f.payLaterOn === true || f.giftCardsOn === true },
    { key: 'holdDays', label: 'Days an unpaid order waits', kind: 'count', help: 'Then it is cancelled and its products are free again. 0 for ever.', when: 'payLaterOn' },
  ]],
  ['Trying the shop out', [
    { key: 'testOn', label: 'Test mode', kind: 'switch', help: 'Every order on the shop page is only a test: nothing is sold, no stock moves and no money is counted.' },
  ]],
  ['Emails', [
    { key: 'customerEmails', label: 'Email customers about their orders, returns and refunds', kind: 'switch', help: 'The Communications portal sends them.' },
    { key: 'teamEmail', label: 'Tell this address about orders from the shop page' },
  ]],
  ['Orders', [
    { key: 'open', label: 'Take new orders', kind: 'switch', help: 'Off while the shop is closed.' },
    { key: 'restockOnCancel', label: 'Put products back in stock when an order is cancelled', kind: 'switch' },
    { key: 'orderPrefix', label: 'Order numbers start with' },
    { key: 'maxPerLine', label: 'Most pieces of one variant in an order', kind: 'count' },
    { key: 'minOrder', label: 'Smallest order ({currency})', kind: 'amount', help: '0 for none.' },
    { key: 'postcodesOnly', label: 'Deliver only to the postal codes of the list', kind: 'switch', help: 'The list is under Postal codes.' },
  ]],
  ['Couriers', [
    { key: 'shippingOn', label: 'Book couriers from the order page', kind: 'switch', help: 'Connect the courier in the Integrations portal first.' },
    { key: 'parcelWeight', label: 'Weight of a product without its own (g)', kind: 'count', when: 'shippingOn' },
    { key: 'parcelLength', label: 'Usual box, length (cm)', kind: 'count', help: 'For products without a size of their own.', when: 'shippingOn' },
    { key: 'parcelWidth', label: 'Usual box, width (cm)', kind: 'count', when: 'shippingOn' },
    { key: 'parcelHeight', label: 'Usual box, height (cm)', kind: 'count', when: 'shippingOn' },
    { key: 'pickupName', label: 'Pickup address', help: 'Its name at the courier. Left empty for the usual one.', when: 'shippingOn' },
    { key: 'pickupPostcode', label: 'Postal code parcels start from', help: 'For the prices. Left empty for the pickup address.', when: 'shippingOn' },
  ]],
  ['Tax and totals', [
    { key: 'pricesIncludeTax', label: 'Product prices already include tax', kind: 'switch', help: 'Orders that exist keep how they were counted.' },
    { key: 'roundTotal', label: 'Round totals to whole units', kind: 'switch' },
    { key: 'shippingTax', label: 'Tax on shipping (%)', kind: 'amount' },
  ]],
  ['Products and stock', [
    { key: 'skuPrefix', label: 'New SKUs start with' },
    { key: 'lowStockAt', label: 'Stock is low at', kind: 'count', help: 'For products without a level of their own.' },
  ]],
  ['Returns', [
    { key: 'returnsOn', label: 'Take returns', kind: 'switch' },
    { key: 'returnDays', label: 'Days to return after delivery', kind: 'count', help: '0 for any time.', when: 'returnsOn' },
    { key: 'returnPrefix', label: 'Return numbers start with', when: 'returnsOn' },
  ]],
  ['Loyalty points', [
    { key: 'loyaltyOn', label: 'Customers earn points', kind: 'switch' },
    { key: 'spendPerPoint', label: 'Spent for one point ({currency})', kind: 'amount', when: 'loyaltyOn' },
    { key: 'pointValue', label: 'One point is worth ({currency})', kind: 'amount', when: 'loyaltyOn' },
    { key: 'minPoints', label: 'Fewest points used at once', kind: 'count', when: 'loyaltyOn' },
    { key: 'maxPointsPercent', label: 'Most of an order points may pay (%)', kind: 'count', when: 'loyaltyOn' },
  ]],
  ['Customer accounts', [
    { key: 'accountsOn', label: 'Shoppers may sign in with a code from their email', kind: 'switch', help: 'They see their orders, returns, addresses, points and store credit.' },
    { key: 'guestCheckout', label: 'Others may order without signing in', kind: 'switch', when: 'accountsOn' },
  ]],
  ['Store credit', [
    { key: 'creditOn', label: 'Customers may pay with store credit on the shop page', kind: 'switch', help: 'They need to sign in for it.' },
    { key: 'creditDays', label: 'Days credit can be used', kind: 'count', help: '0 for ever. For credit that is given from now on.' },
  ]],
  ['Gift cards', [
    { key: 'giftCardsOn', label: 'Shoppers may buy gift cards', kind: 'switch', help: 'The code goes out once you record the payment. How they look is under Gift card designs.' },
    { key: 'giftAmounts', label: 'Amounts to choose from ({currency})', kind: 'amounts', help: 'One per line, at most 12.', when: 'giftCardsOn' },
    { key: 'giftMin', label: 'Own amount from ({currency})', kind: 'amount', when: 'giftCardsOn' },
    { key: 'giftMax', label: 'Own amount up to ({currency})', kind: 'amount', help: '0: only the amounts above.', when: 'giftCardsOn' },
    { key: 'giftDays', label: 'Days a gift card can be used', kind: 'count', help: '0 for ever.', when: 'giftCardsOn' },
    { key: 'giftMost', label: 'Most gift cards bought at once', kind: 'count', when: 'giftCardsOn' },
  ]],
  ['Friends', [
    { key: 'referralsOn', label: 'Customers get something when a friend they sent buys', kind: 'switch', help: 'Once per friend, when the first order is delivered and paid.' },
    { key: 'referralReward', label: 'They get', kind: 'choice', options: [{ value: 'credit', label: 'Store credit' }, { value: 'coupon', label: 'A coupon' }], when: 'referralsOn' },
    { key: 'referralAmount', label: 'Store credit for a friend ({currency})', kind: 'amount', when: (f) => f.referralsOn === true && f.referralReward === 'credit' },
    { key: 'referralCoupon', label: 'Coupon code for a friend', help: 'A code made in Marketing.', when: (f) => f.referralsOn === true && f.referralReward === 'coupon' },
    { key: 'referralFriendCoupon', label: 'Coupon code the friend gets', help: 'For the first order. Left empty for none.', when: 'referralsOn' },
    { key: 'referralMinOrder', label: 'The friend must buy for at least ({currency})', kind: 'amount', help: '0 for any order.', when: 'referralsOn' },
    { key: 'referralMessage', label: 'What customers send to friends', kind: 'long', help: '{shop}, {code} and {link} are filled in. Left empty for a short text.', when: 'referralsOn' },
  ]],
  ['Carts left behind', [
    { key: 'cartsOn', label: 'Keep the carts of shoppers who gave their email', kind: 'switch' },
    { key: 'cartHours', label: 'Hours until one reminder goes out', kind: 'count', help: '0: only by hand, under Carts left behind.', when: 'cartsOn' },
    { key: 'cartCoupon', label: 'Coupon code in the reminder', help: 'Left empty for none.', when: 'cartsOn' },
  ]],
];
const ITEMS = CARDS.flatMap(([, items]) => items);
/** What a product can be asked to have before it goes on sale; it always needs a price. */
const NEEDS: Array<[string, string]> = [['photo', 'A photo'], ['category', 'A category'], ['description', 'A description'], ['stock', 'Something in stock']];

/** What takes the whole width of its card. */
const WIDE = ['long', 'lines', 'amounts', 'switch'];

/** What only matters while something is on is hidden, and left as it is, while it is off. */
const shown = ({ when }: Item, form: Form) => !when || (typeof when === 'function' ? when(form) : form[when] === true);
const formOf = (s: Settings): Form => Object.fromEntries(ITEMS.map(({ key }) => {
  const value = s[key];
  if (Array.isArray(value)) return [key, value.join('\n')];
  return [key, typeof value === 'boolean' ? value : String(value)];
})) as Form;

function SettingsForm({ start, manager }: Readonly<{ start: Settings; manager: boolean }>) {
  const { api, org } = useShop();
  const [version, setVersion] = useState(start.version);
  const [form, setForm] = useState<Form>(() => formOf(start));
  const [needs, setNeeds] = useState(start.publishNeeds);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Errors = {};
    const values = Object.fromEntries(ITEMS.filter((i) => shown(i, form)).map(({ key, kind }) => {
      const value = form[key];
      if (kind === 'amount' && !isAmount(String(value))) found[key] = 'Enter a number such as 120 or 99.50.';
      if (kind === 'count' && !isCount(String(value))) found[key] = 'Enter a whole number.';
      if (kind === 'amounts' && !linesOf(String(value)).every(isAmount)) found[key] = 'Enter one amount per line, such as 500.';
      if (kind === 'lines' || kind === 'amounts') return [key, linesOf(String(value))];
      return [key, kind === 'count' ? Number(value) : value];
    }));
    setErrors(found);
    if (Object.keys(found).length) return setProblem('Some fields need another look.');
    setProblem(null);
    setBusy(true);
    try {
      const saved = await request<Settings>(`${api}/settings`, { method: 'PUT', body: { version, ...values, publishNeeds: needs } });
      setVersion(saved.version);
      setForm(formOf(saved));
      notifySuccess('The settings were saved.');
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(errorMessage(error));
    }
    return setBusy(false);
  };

  const clear = async () => {
    if (!await confirm({ title: 'Delete the test orders?', message: 'Every test order and its returns. Real orders stay.', confirmLabel: 'Delete', destructive: true })) return;
    await act(() => request(`${api}/test-orders/delete`, { method: 'POST', body: {} }), 'The test orders were deleted.');
  };

  const set = (key: Key) => (value: string | boolean) => setForm((now) => ({ ...now, [key]: value }));
  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Stack spacing={1.5}>
        {!manager && <Alert severity="info">Only owners and admins of the organization can change these.</Alert>}
        {CARDS.map(([title, items]) => (
          <Card key={title} title={title}>
            <Row>
              {items.filter((i) => shown(i, form)).map((i) => (
                <Box key={i.key} sx={{ gridColumn: WIDE.includes(i.kind ?? '') ? '1 / -1' : undefined }}>
                  {i.kind === 'choice' && <Choice label={i.label} value={String(form[i.key])} onChange={set(i.key)} options={i.options!} />}
                  {i.kind === 'switch'
                    ? <Toggle label={i.label} value={form[i.key] === true} onChange={set(i.key)} help={errors[i.key] ?? i.help} disabled={!manager} />
                    : i.kind !== 'choice' && <Field label={moneyLabel(i.label)} value={String(form[i.key])} onChange={set(i.key)} help={i.help} error={errors[i.key]} multiline={WIDE.includes(i.kind ?? '')} disabled={!manager} />}
                </Box>
              ))}
            </Row>
            {title === 'Shop page' && form.pageOn === true && (
              <Typography variant="body2" sx={{ mt: 1.5 }}>Its address, once saved: <Link href={`/p/${org}`} target="_blank" rel="noopener">{`${window.location.origin}/p/${org}`}</Link></Typography>
            )}
            {title === 'Trying the shop out' && manager && <Button size="small" color="inherit" onClick={() => void clear()}>Delete the test orders</Button>}
            {title === 'Products and stock' && (
              <Box role="group" aria-label="Before a product goes on sale" sx={{ mt: 1.5 }}>
                <Typography variant="body2">Before a product goes on sale it needs a price and</Typography>
                {NEEDS.map(([value, label]) => (
                  <FormControlLabel key={value} label={label} disabled={!manager}
                    control={<Checkbox size="small" checked={needs.includes(value)} onChange={(e) => setNeeds((now) => (e.target.checked ? [...now, value] : now.filter((n) => n !== value)))} />} />
                ))}
              </Box>
            )}
          </Card>
        ))}
        {problem && <Alert severity="error">{problem}</Alert>}
        {manager && <Box><Button type="submit" variant="contained" color="inherit" disabled={busy}>Save the settings</Button></Box>}
      </Stack>
    </form>
  );
}

export function SettingsPage({ title }: Readonly<{ title: string }>) {
  const { api, manager } = useShop();
  const state = useApi<Settings>(`${api}/settings`);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Categories, brands, shipping and tax rates have their own pages; the choices in drop-downs are under Lists." />
      <Loaded state={state}>{(settings) => <SettingsForm start={settings} manager={manager} />}</Loaded>
    </Stack>
  );
}
