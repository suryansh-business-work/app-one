/** The checkout on one page: who, where to, how it is sent and paid. The server has the last word on every amount. */
import { Card, Loading, Problem } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Row, Toggle } from '../common.tsx';
import { newKey, NOBODY, PLACE_PARTS, post, useStore, type Place } from './api.ts';
import { useForm, useQuote } from './forms.tsx';
import { Nothing, Sums, Title, To, useTitle } from './parts.tsx';

/** Label, what a browser may fill in, and whether it may stay empty. */
const PLACE: Record<(typeof PLACE_PARTS)[number], [string, string, boolean]> = {
  line1: ['Address', 'address-line1', true], line2: ['Address, second line', 'address-line2', false], city: ['City', 'address-level2', true],
  region: ['State or region', 'address-level1', false], postalCode: ['Postal code', 'postal-code', false], country: ['Country', 'country-name', true],
};

type FilledProps = Readonly<{ label: string; fill: string; value: string; onChange: (value: string) => void; error?: string; required?: boolean; type?: string }>;
/** A field a browser can fill in. */
function Filled({ label, fill, value, onChange, error, required, type }: FilledProps) {
  return <TextField label={label} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error} required={required} type={type} size="small" fullWidth autoComplete={fill} />;
}

function PlaceFields({ group, at, value, onChange, errors }: Readonly<{ group: string; at: 'delivery' | 'billing'; value: Place; onChange: (value: Place) => void; errors: Record<string, string> }>) {
  return (
    <Box role="group" aria-label={group}>
      <Row>
        {PLACE_PARTS.map((part) => {
          const [label, fill, required] = PLACE[part];
          const kind = at === 'delivery' ? 'shipping' : 'billing';
          return <Filled key={part} label={label} fill={`${kind} ${fill}`} required={required} value={value[part]} onChange={(v) => onChange({ ...value, [part]: v })} error={errors[`${at}.${part}`]} />;
        })}
      </Row>
    </Box>
  );
}

type Way = { value: string; label: string; help?: string | null; disabled?: boolean };
function Ways({ title, name, value, onChange, ways, error }: Readonly<{ title: string; name: string; value: string; onChange: (value: string) => void; ways: Way[]; error?: string }>) {
  return (
    <Card title={title}>
      <RadioGroup aria-label={title} name={name} value={value} onChange={(_, next) => onChange(next)}>
        {ways.map((w) => (
          <Box key={w.value}>
            <FormControlLabel value={w.value} control={<Radio size="small" />} label={w.label} disabled={w.disabled} />
            {w.help && <Typography variant="body2" color="text.secondary" sx={{ pl: 4, whiteSpace: 'pre-line' }}>{w.help}</Typography>}
          </Box>
        ))}
      </RadioGroup>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Card>
  );
}

export function CheckoutPage() {
  const { api, cart, contact, coupon, facts, money, ordered } = useStore();
  const navigate = useNavigate();
  const [who, setWho] = useState(contact ?? NOBODY);
  const [billing, setBilling] = useState<Place | null>(null);
  const [rate, setRate] = useState('');
  const [pay, setPay] = useState('open');
  const [note, setNote] = useState('');
  const [website, setWebsite] = useState('');
  // The same key for every try: however often the button is pressed, there is one order.
  const [key] = useState(newKey);
  const { errors, busy, problem, submit } = useForm();
  const asked = { delivery: who.delivery, shippingRate: rate, pay, email: who.email, phone: who.phone };
  const { quote, error, fresh, reload } = useQuote(asked);
  useTitle('Checkout');
  if (!cart.length) return <Nothing title="Your cart is empty" text="Put something in it first." />;
  if (!quote) return error ? <Problem error={error} retry={reload} /> : <Loading />;

  const set = (part: 'name' | 'email' | 'phone') => (value: string) => setWho((now) => ({ ...now, [part]: value }));
  const chosen = quote.shippingRate ?? '';
  const cod = quote.cod;
  const pays: Way[] = [
    ...(facts.codOn ? [{
      value: 'delivery', label: cod?.fee ? `Pay when it arrives (${money(cod.fee)} more)` : 'Pay when it arrives', help: cod?.why, disabled: !cod?.ok,
    }] : []),
    ...(facts.payLaterOn ? [{ value: 'later', label: 'Order now, pay by transfer or link', help: facts.payNote }] : []),
  ];
  const place = submit(async () => {
    try {
      const order = await post<{ number: string }>(`${api}/orders`, {
        key, lines: cart, coupon, ...asked, shippingRate: chosen, name: who.name, billing, note, total: quote.total, website,
      });
      ordered({ number: order.number, key }, who);
      void navigate(`/track?order=${encodeURIComponent(order.number)}&new=1`, { replace: true });
    } catch (failed) {
      reload();
      throw failed;
    }
  });

  return (
    <Box component="form" noValidate onSubmit={(event) => void place(event)}>
      <Stack spacing={2}>
        <Title>Checkout</Title>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 340px' }, alignItems: 'start' }}>
          <Stack spacing={2}>
            <Card title="You">
              <Row>
                <Filled label="Name" fill="name" required value={who.name} onChange={set('name')} error={errors.name} />
                <Filled label="Email" fill="email" type="email" required value={who.email} onChange={set('email')} error={errors.email} />
                <Filled label="Phone" fill="tel" type="tel" required value={who.phone} onChange={set('phone')} error={errors.phone} />
              </Row>
              <Box aria-hidden sx={{ position: 'absolute', left: -9999 }}>
                <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
              </Box>
            </Card>
            <Card title="Where to">
              <PlaceFields group="Delivery address" at="delivery" value={who.delivery} onChange={(delivery) => setWho((now) => ({ ...now, delivery }))} errors={errors} />
              <Toggle label="The bill goes to another address" value={billing !== null} onChange={(on) => setBilling(on ? NOBODY.delivery : null)} />
              {billing && <PlaceFields group="Billing address" at="billing" value={billing} onChange={setBilling} errors={errors} />}
            </Card>
            {quote.shippingRates.length > 0 && (
              <Ways title="How it is sent" name="shipping" value={chosen} onChange={setRate} error={errors.shippingRate}
                ways={quote.shippingRates.map((r) => ({ value: r.id, label: `${r.name}: ${r.amount > 0 ? money(r.amount) : 'free'}`, help: r.deliveryTime }))} />
            )}
            {pays.length > 0
              ? <Ways title="How you pay" name="pay" value={pay} onChange={setPay} ways={pays} error={errors.pay} />
              : <Alert severity="info">Orders cannot be paid here yet. Please contact the shop.</Alert>}
            <Card title="Anything the shop should know">
              <TextField label="Note to the shop" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2} size="small" fullWidth />
            </Card>
          </Stack>
          <Card title="Your order">
            <Stack spacing={2} aria-busy={!fresh}>
              <Box component="ul" aria-label="What you order" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {quote.lines.map((l) => <Typography key={l.variant} component="li" variant="body2">{l.quantity} x {l.title ?? 'A product'}{l.problem && `: ${l.problem}`}</Typography>)}
              </Box>
              <To to="/cart">Change the cart</To>
              <Sums of={{ ...quote, code: quote.coupon }} />
              {quote.delivers === undefined && <Typography variant="caption" color="text.secondary">Delivery is added once the country is filled in.</Typography>}
              {quote.couponProblem && <Alert severity="warning">{quote.couponProblem}</Alert>}
              {quote.problem && <Alert severity="warning">{quote.problem}</Alert>}
              {problem}
              {error && <Problem error={error} retry={reload} />}
              <Button type="submit" variant="contained" color="inherit" disabled={busy || !fresh || !!quote.problem || pays.length === 0}>Place the order</Button>
            </Stack>
          </Card>
        </Box>
      </Stack>
    </Box>
  );
}
