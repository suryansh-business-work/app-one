/** The cart: what is in it, what it costs now, a coupon, and what keeps it from being ordered. */
import { Card, Loading, Problem } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { Field } from '../common.tsx';
import { post, useStore, type CartLine, type Quote } from './api.ts';
import { Quantity, useForm, useQuote } from './forms.tsx';
import type { Want } from './stored.ts';
import { Nothing, Picture, Sums, Title, To, useTitle } from './parts.tsx';

function Line({ line, quantity }: Readonly<{ line: CartLine; quantity: number }>) {
  const { money, setQuantity } = useStore();
  const name = line.title ?? 'A product';
  return (
    <Paper component="li" variant="outlined" sx={{ p: 1.5, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
      <Picture id={line.image} size={72} />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{line.slug ? <To to={`/item/${line.slug}`}>{name}</To> : name}</Typography>
        {line.price !== undefined && <Typography variant="body2" color="text.secondary">{money(line.price)} each</Typography>}
        {line.problem && <Typography variant="body2" color="error">{line.problem}</Typography>}
        <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap', mt: 0.5 }}>
          {!!line.most && <Quantity label={`Quantity of ${name}`} value={quantity} least={line.least} most={line.most} onChange={(n) => setQuantity(line.variant, n)} />}
          <Button size="small" onClick={() => setQuantity(line.variant, 0)} aria-label={`Remove ${name}`}>Remove</Button>
        </Stack>
      </Box>
      {line.total !== undefined && <Typography sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{money(line.total)}</Typography>}
    </Paper>
  );
}

/** A coupon to try, or the one that counts. */
function Coupon({ quote }: Readonly<{ quote: Quote }>) {
  const { coupon, setCoupon } = useStore();
  const [typed, setTyped] = useState(coupon);
  if (quote.coupon) {
    return (
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        <Typography variant="body2" sx={{ flexGrow: 1 }}>Coupon <strong>{quote.coupon}</strong> is used.</Typography>
        <Button size="small" onClick={() => { setCoupon(''); setTyped(''); }}>Remove the coupon</Button>
      </Stack>
    );
  }
  return (
    <Box component="form" noValidate onSubmit={(event) => { event.preventDefault(); setCoupon(typed.trim()); }}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-start' }}>
        <Field label="Coupon code" value={typed} onChange={setTyped} error={quote.couponProblem} />
        <Button type="submit" variant="outlined">Use</Button>
      </Stack>
    </Box>
  );
}

/** A reminder's link: what was left behind comes back into the cart. */
function Restore({ token }: Readonly<{ token: string }>) {
  const { api, refill, setCoupon } = useStore();
  const navigate = useNavigate();
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let current = true;
    post<{ lines: Want[]; coupon: string }>(`${api}/cart/restore`, { token }).then(({ lines, coupon }) => {
      if (!current) return;
      refill(lines);
      if (coupon) setCoupon(coupon);
      void navigate('/cart', { replace: true });
    }, () => { if (current) setGone(true); });
    return () => { current = false; };
  }, [api, token]);
  return gone ? <Nothing title="This cart is no longer there" text="It was ordered already, or the link is old." /> : <Loading />;
}

/** The other link of a reminder: no more of them. */
function Stop({ token }: Readonly<{ token: string }>) {
  const { api, facts } = useStore();
  const [done, setDone] = useState(false);
  const form = useForm();
  if (done) return <Nothing title="No more reminders" text={`${facts.name} will not write to you about carts again.`} />;
  return (
    <Box component="form" onSubmit={form.submit(async () => { await post(`${api}/cart/stop`, { token }); setDone(true); })}>
      <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <Title text="You get no more emails about products you left in your cart. Emails about your orders still come.">Stop the reminders?</Title>
        <Button type="submit" variant="contained" color="inherit" disabled={form.busy}>Stop the reminders</Button>
        {form.problem}
      </Stack>
    </Box>
  );
}

export function CartPage() {
  const [query] = useSearchParams();
  const restore = query.get('restore');
  const stop = query.get('stop');
  if (restore) return <Restore token={restore} />;
  return stop ? <Stop token={stop} /> : <Cart />;
}

function Cart() {
  const { cart } = useStore();
  const { quote, error, fresh, reload } = useQuote();
  useTitle('Cart');
  if (!cart.length) return <Nothing title="Your cart is empty" text="What you put in it stays here, on this device." />;
  // A line that was just removed is not shown until the next answer.
  const lines = quote?.lines.flatMap((l) => {
    const want = cart.find((c) => c.variant === l.variant);
    return want ? [{ line: l, quantity: want.quantity }] : [];
  });
  return (
    <Stack spacing={2}>
      <Title>Cart</Title>
      {error && <Problem error={error} retry={reload} />}
      {!quote && !error && <Loading />}
      {quote && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 340px' }, alignItems: 'start' }}>
          <Box component="ul" aria-label="Products in the cart" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1 }}>
            {lines!.map(({ line, quantity }) => <Line key={line.variant} line={line} quantity={quantity} />)}
          </Box>
          <Card title="Total">
            <Stack spacing={2} aria-busy={!fresh}>
              <Coupon quote={quote} />
              <Sums of={{ ...quote, code: quote.coupon }} />
              <Typography variant="caption" color="text.secondary">Delivery is added once you enter your address.</Typography>
              {quote.problem && <Alert severity="warning">{quote.problem}</Alert>}
              {quote.problem || !fresh
                ? <Button variant="contained" color="inherit" disabled>Go to the checkout</Button>
                : <Button component={RouterLink} to="/checkout" variant="contained" color="inherit">Go to the checkout</Button>}
              <Button component={RouterLink} to="/shop">Keep looking</Button>
            </Stack>
          </Card>
        </Box>
      )}
    </Stack>
  );
}
