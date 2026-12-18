/** The cart: what is in it, what it costs now, a coupon, and what keeps it from being ordered. */
import { Card, Loading, Problem } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Field } from '../common.tsx';
import { useStore, type CartLine, type Quote } from './api.ts';
import { Quantity, useQuote } from './forms.tsx';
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
          {!!line.most && <Quantity label={`Quantity of ${name}`} value={quantity} most={line.most} onChange={(n) => setQuantity(line.variant, n)} />}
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

export function CartPage() {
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
