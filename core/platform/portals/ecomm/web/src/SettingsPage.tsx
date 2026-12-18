/** The shop's settings: the page shoppers open, how they pay, what stands on invoices, how orders are counted and taxed, returns, stock, emails and loyalty points. */
import { ApiError, Card, errorMessage, moneyLabel, notifySuccess, request, SectionHeader, useApi } from '@dashapp/platform-ui';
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
import { Field, Loaded, Row, Toggle, useShop, type Errors } from './common.tsx';

type Key = Exclude<keyof Settings, 'version' | 'publishNeeds'>;
type Item = { key: Key; label: string; help?: string; kind?: 'long' | 'lines' | 'amount' | 'count' | 'switch'; when?: Key };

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
    { key: 'payNote', label: 'How to pay', kind: 'long', help: 'Shown after ordering and in the email: an account number, a payment link.', when: 'payLaterOn' },
    { key: 'holdDays', label: 'Days an unpaid order waits', kind: 'count', help: 'Then it is cancelled and its products are free again. 0 for ever.', when: 'payLaterOn' },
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
];
const ITEMS = CARDS.flatMap(([, items]) => items);
/** What a product can be asked to have before it goes on sale; it always needs a price. */
const NEEDS: Array<[string, string]> = [['photo', 'A photo'], ['category', 'A category'], ['description', 'A description'], ['stock', 'Something in stock']];

/** What takes the whole width of its card. */
const WIDE = ['long', 'lines', 'switch'];

type Form = Record<Key, string | boolean>;
/** What only matters while something is on is hidden, and left as it is, while it is off. */
const shown = (item: Item, form: Form) => !item.when || form[item.when] === true;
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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Errors = {};
    const values = Object.fromEntries(ITEMS.filter((i) => shown(i, form)).map(({ key, kind }) => {
      const value = form[key];
      if (kind === 'amount' && !isAmount(String(value))) found[key] = 'Enter a number such as 120 or 99.50.';
      if (kind === 'count' && !isCount(String(value))) found[key] = 'Enter a whole number.';
      if (kind === 'lines') return [key, linesOf(String(value))];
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
                  {i.kind === 'switch'
                    ? <Toggle label={i.label} value={form[i.key] === true} onChange={set(i.key)} help={i.help} disabled={!manager} />
                    : <Field label={moneyLabel(i.label)} value={String(form[i.key])} onChange={set(i.key)} help={i.help} error={errors[i.key]} multiline={i.kind === 'long' || i.kind === 'lines'} disabled={!manager} />}
                </Box>
              ))}
            </Row>
            {title === 'Shop page' && form.pageOn === true && (
              <Typography variant="body2" sx={{ mt: 1.5 }}>Its address, once saved: <Link href={`/p/${org}`} target="_blank" rel="noopener">{`${window.location.origin}/p/${org}`}</Link></Typography>
            )}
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
