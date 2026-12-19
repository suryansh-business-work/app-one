/** The order form: for a new order, or to change one that is not paid or packed yet. The server works out every amount. */
import { ApiError, Card, Empty, errorMessage, FieldInput, formatMoney, moneyLabel, notifyError, notifySuccess, recordApi, request, SectionHeader, useApi, useChoices, usePortal, useDebounced, type PortalRecord } from '@dashapp/platform-ui';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type FormEvent } from 'react';
import { ADDRESS_PARTS, num, text, type Address, type Order, type Quote } from '../api.ts';
import { useMethods } from '../programs/Answers.tsx';
import { AddressFields, Choice, Field, Loaded, nameOf, Photo, Row, Toggle, useShop, VariantPicker, type Errors } from '../common.tsx';
import { formOf, inputOf, newOrder, problems, withProduct, type FormLine, type OrderForm } from './orderForm.ts';
import { Totals } from './Totals.tsx';

type Worked = { quote: Quote | null; errors: Errors; problem: string | null };
const NOTHING: Worked = { quote: null, errors: {}, problem: null };

/** The server's sums for the form, half a second after the last change. Nothing is asked while a number is wrong. */
function useQuote(path: string, form: OrderForm, version?: number): Worked {
  const [worked, setWorked] = useState<Worked>(NOTHING);
  const ready = form.lines.length > 0 && Object.keys(problems(form)).length === 0;
  const body = useDebounced(ready ? JSON.stringify(inputOf({ ...form, paid: false }, version)) : '', 400);
  useEffect(() => {
    if (!body) return setWorked(NOTHING);
    const stop = new AbortController();
    request<Quote>(path, { method: 'POST', body: JSON.parse(body), signal: stop.signal })
      .then((quote) => setWorked({ quote, errors: {}, problem: null }))
      .catch((error: unknown) => {
        if (stop.signal.aborted) return;
        setWorked({ quote: null, errors: error instanceof ApiError ? error.fields : {}, problem: errorMessage(error) });
      });
    return () => stop.abort();
  }, [path, body]);
  return worked;
}

function Line({ line, of, error, onChange, onRemove }: Readonly<{
  line: FormLine; of?: Quote['lines'][number]; error?: string; onChange: (line: FormLine) => void; onRemove: () => void;
}>) {
  return (
    <Box role="group" aria-label={line.name} sx={{ borderBottom: 1, borderColor: 'divider', py: 1 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ alignItems: { sm: 'center' } }}>
        <Stack direction="row" spacing={1} sx={{ flexGrow: 1, minWidth: 0, alignItems: 'center' }}>
          <Photo id={line.image} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{line.name}</Typography>
            <Typography variant="caption" color="text.secondary">{line.sku}</Typography>
          </Box>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 90 }}><Field label="Pieces" value={line.quantity} onChange={(quantity) => onChange({ ...line, quantity })} /></Box>
          <Box sx={{ width: 130 }}><Field label={moneyLabel('Price ({currency})')} value={line.price} onChange={(price) => onChange({ ...line, price })} /></Box>
          <Typography variant="body2" sx={{ width: 100, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{of ? formatMoney(of.gross) : '—'}</Typography>
          <IconButton aria-label={`Remove ${line.name}`} onClick={onRemove}><DeleteOutline fontSize="small" /></IconButton>
        </Stack>
      </Stack>
      {error && <Typography variant="caption" color="error" role="alert">{error}</Typography>}
      {of?.short && <Typography variant="caption" color="error" role="alert">Only {of.left} in stock.</Typography>}
    </Box>
  );
}

type Set = (change: Partial<OrderForm>) => void;
type PartProps = Readonly<{ form: OrderForm; set: Set; errors: Errors }>;

const under = (errors: Errors, group: string): Errors =>
  Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith(`${group}.`)).map(([k, v]) => [k.slice(group.length + 1), v]));

/** Who buys. Choosing a known customer fills in what is known about them. */
function Buyer({ form, set, errors, isNew }: PartProps & Readonly<{ isNew: boolean }>) {
  const { org } = useShop();
  const { definition } = usePortal();
  const field = definition.modules.find((m) => m.id === 'orders')!.fields.find((f) => f.key === 'customer')!;
  const [has, setHas] = useState({ points: 0, credit: 0 });
  const choose = (id: string) => {
    set({ customer: id, points: '', credit: '' });
    setHas({ points: 0, credit: 0 });
    if (id) request<PortalRecord>(recordApi(org, 'customers', id)).then((c) => {
      setHas({ points: num(c, 'points'), credit: num(c, 'credit') });
      set({
        name: text(c, 'name'), email: text(c, 'email'), phone: text(c, 'phone'),
        delivery: Object.fromEntries(ADDRESS_PARTS.map((part) => [part, text(c, part)])) as Address,
      });
    }).catch((error: unknown) => notifyError(errorMessage(error)));
  };
  return (
    <Card title="Customer">
      <Stack spacing={1.5}>
        {isNew && <FieldInput field={{ ...field, label: 'Known customer' }} value={form.customer} onChange={(id) => choose(String(id))} error={errors.customer} />}
        <Row columns={3}>
          <Field label="Name" value={form.name} onChange={(name) => set({ name })} error={errors.name} help="Left empty: a walk-in customer." />
          <Field label="Email" type="email" value={form.email} onChange={(email) => set({ email })} error={errors.email} />
          <Field label="Phone" value={form.phone} onChange={(phone) => set({ phone })} error={errors.phone} />
        </Row>
        {has.points > 0 && (
          <Field label="Points to use" value={form.points} onChange={(value) => set({ points: value })} error={errors.points} help={`${has.points} points to use.`} />
        )}
        {has.credit > 0 && (
          <Field label={moneyLabel('Store credit to use ({currency})')} value={form.credit} onChange={(value) => set({ credit: value })} error={errors.credit} help={`${formatMoney(has.credit)} to use.`} />
        )}
      </Stack>
    </Card>
  );
}

function Delivery({ form, set, errors, rates }: PartProps & Readonly<{ rates: Quote['shippingRates'] }>) {
  const options = [
    ...rates.map((r) => ({ value: r.id, label: [r.name, r.amount > 0 ? formatMoney(r.amount) : 'free', r.deliveryTime].filter(Boolean).join(' · ') })),
    // A rate chosen before that the list does not know (yet) keeps its place.
    ...(form.shippingRate && form.shippingRate !== 'own' && !rates.some((r) => r.id === form.shippingRate) ? [{ value: form.shippingRate, label: 'The chosen rate' }] : []),
    { value: 'own', label: 'Another charge' },
  ];
  return (
    <Card title="Delivery">
      <Stack spacing={1.5}>
        <AddressFields group="Delivery address" value={form.delivery} onChange={(delivery) => set({ delivery })} errors={under(errors, 'delivery')} />
        <Toggle label="Bill to the same address" value={form.sameBilling} onChange={(sameBilling) => set({ sameBilling })} />
        {!form.sameBilling && <AddressFields group="Billing address" value={form.billing} onChange={(billing) => set({ billing })} errors={under(errors, 'billing')} />}
        <Row>
          <Choice label="Shipping" value={form.shippingRate} onChange={(shippingRate) => set({ shippingRate })} options={options} empty="No shipping charge" error={errors.shippingRate}
            help="The rates that reach this address. Add more in Shipping rates." />
          {form.shippingRate === 'own' && <Field label={moneyLabel('Shipping charge ({currency})')} value={form.shipping} onChange={(shipping) => set({ shipping })} error={errors.shipping} />}
        </Row>
      </Stack>
    </Card>
  );
}

function Terms({ form, set, errors, isNew }: PartProps & Readonly<{ isNew: boolean }>) {
  const channels = useChoices('orders', 'channel');
  const { options } = useMethods(false);
  return (
    <Card title="Payment and details">
      <Stack spacing={1.5}>
        <Field label="Coupon" value={form.coupon} onChange={(coupon) => set({ coupon })} error={errors.coupon} help="A code made in Marketing. It takes the place of a discount." />
        {!form.coupon.trim() && <Row columns={3}>
          <Choice label="Discount is" value={form.discountKind} onChange={(kind) => set({ discountKind: kind as OrderForm['discountKind'] })}
            options={[{ value: 'amount', label: 'An amount' }, { value: 'percent', label: 'A percentage' }]} />
          <Field label={form.discountKind === 'percent' ? 'Discount (%)' : moneyLabel('Discount ({currency})')} value={form.discount} onChange={(discount) => set({ discount })} error={errors.discount} />
          <Field label="Discount code" value={form.discountCode} onChange={(discountCode) => set({ discountCode })} error={errors.discountCode} help="Only written on the order." />
        </Row>}
        <Row>
          <Choice label="Sold through" value={form.channel} onChange={(channel) => set({ channel })} options={channels.offered(form.channel)} empty="Not set" error={errors.channel} />
          <Field label="Reference" value={form.reference} onChange={(reference) => set({ reference })} error={errors.reference} help="The order's number in another system." />
        </Row>
        <Toggle label="Pay on delivery" value={form.payOnDelivery} onChange={(payOnDelivery) => set({ payOnDelivery })} help="It can be sent before it is paid." />
        {isNew && <Toggle label="Already paid" value={form.paid} onChange={(paid) => set({ paid })} />}
        {form.paid && (
          <Row>
            <Choice label="Paid by" value={form.method} onChange={(method) => set({ method })} options={options} error={errors.method} />
            <Field label="Payment reference" value={form.payReference} onChange={(payReference) => set({ payReference })} />
          </Row>
        )}
        <Field label="Note" value={form.note} onChange={(note) => set({ note })} error={errors.note} multiline />
      </Stack>
    </Card>
  );
}

type EditorProps = Readonly<{ order?: Order; onSaved: (id: string) => void; onCancel: () => void }>;

export function OrderEditor({ order, onSaved, onCancel }: EditorProps) {
  const { api } = useShop();
  const channel = useChoices('orders', 'channel').initial('');
  const method = useMethods(false).first;
  const [form, setForm] = useState<OrderForm>(() => (order ? formOf(order) : newOrder(channel, method)));
  const [failed, setFailed] = useState<{ errors: Errors; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${api}/orders${order ? `/${order.record.id}` : ''}`;
  const worked = useQuote(`${url}/quote`, form, order?.record.version);
  const set: Set = (change) => {
    setForm((now) => ({ ...now, ...change }));
    setFailed(null);
  };
  const errors = { ...worked.errors, ...failed?.errors };
  const setLine = (i: number, line: FormLine) => set({ lines: form.lines.map((l, at) => (at === i ? line : l)) });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = problems(form);
    if (!form.lines.length) found.lines = 'Add at least one product.';
    if (Object.keys(found).length) return setFailed({ errors: found, message: 'Some fields need another look.' });
    setBusy(true);
    try {
      const saved = await request<Order>(url, { method: order ? 'PUT' : 'POST', body: inputOf(form, order?.record.version) });
      notifySuccess(order ? 'The order was changed.' : `Order ${text(saved.record, 'number')} was placed.`);
      return onSaved(saved.record.id);
    } catch (error) {
      setBusy(false);
      return setFailed({ errors: error instanceof ApiError ? error.fields : {}, message: errorMessage(error) });
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Stack spacing={1.5}>
        <SectionHeader title={order ? `Change order ${text(order.record, 'number')}` : 'New order'} description="Amounts are worked out as you go." />
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 320px' }, gap: 1.5, alignItems: 'start' }}>
          <Stack spacing={1.5}>
            <Card title="Products">
              <VariantPicker label="Add a product" activeOnly onPick={(level) => set({ lines: withProduct(form.lines, level, nameOf(level)) })} />
              {form.lines.length === 0 && <Empty>Nothing added yet.</Empty>}
              {form.lines.map((line, i) => (
                <Line key={line.variant} line={line} of={worked.quote?.lines[i]} error={errors[`lines.${i}`]} onChange={(next) => setLine(i, next)}
                  onRemove={() => set({ lines: form.lines.filter((_, at) => at !== i) })} />
              ))}
              {errors.lines && <Typography variant="caption" color="error" role="alert">{errors.lines}</Typography>}
            </Card>
            <Buyer form={form} set={set} errors={errors} isNew={!order} />
            <Delivery form={form} set={set} errors={errors} rates={worked.quote?.shippingRates ?? []} />
            <Terms form={form} set={set} errors={errors} isNew={!order} />
          </Stack>
          <Stack spacing={1.5} sx={{ position: { lg: 'sticky' }, top: { lg: 72 } }}>
            <Card title="Summary">
              {worked.quote ? <Totals of={worked.quote} left={worked.quote.due} /> : <Empty>{worked.problem ?? 'Add products to see the total.'}</Empty>}
              {!!worked.quote?.pointsEarned && <Typography variant="caption" color="text.secondary">Earns {worked.quote.pointsEarned} points.</Typography>}
            </Card>
            {failed && <Alert severity="error">{failed.message}</Alert>}
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained" color="inherit" disabled={busy}>{order ? 'Save the order' : 'Place the order'}</Button>
              <Button color="inherit" onClick={onCancel} disabled={busy}>Cancel</Button>
            </Stack>
          </Stack>
        </Box>
      </Stack>
    </form>
  );
}

/** The form of an order that exists, once it is loaded. */
export function ChangeOrder({ id, onSaved, onCancel }: Readonly<{ id: string; onSaved: (id: string) => void; onCancel: () => void }>) {
  const { api } = useShop();
  const state = useApi<Order>(`${api}/orders/${encodeURIComponent(id)}`);
  return (
    <Loaded state={state}>
      {(order) => (order.actions.change
        ? <OrderEditor order={order} onSaved={onSaved} onCancel={onCancel} />
        : <Alert severity="info" action={<Button color="inherit" onClick={onCancel}>Open the order</Button>}>Only an order that is still waiting for its payment can be changed.</Alert>)}
    </Loaded>
  );
}
