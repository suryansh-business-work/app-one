/** The sum at the foot of an order, a quote and an invoice. */
import { formatMoney } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Figures } from '../api.ts';

function Sum({ label, value, strong }: Readonly<{ label: string; value: string; strong?: boolean }>) {
  const sx = strong ? { fontWeight: 700 } : undefined;
  return (
    <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', borderTop: strong ? 1 : 0, borderColor: 'divider', pt: strong ? 0.75 : 0 }}>
      <Typography variant="body2" sx={sx}>{label}</Typography>
      <Typography variant="body2" sx={{ ...sx, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</Typography>
    </Stack>
  );
}

/** Each step from the items to the total. What is zero is left out; tax that prices already include is named so. `left`: of an order that is not placed yet, what store credit does not pay. */
export function Totals({ of, paid, refunded, due, left }: Readonly<{ of: Figures; paid?: number; refunded?: number; due?: number; left?: number }>) {
  const { minus, amount } = of.roundOff;
  return (
    <Stack spacing={0.5}>
      <Sum label="Items" value={formatMoney(of.subtotal)} />
      {of.discount > 0 && <Sum label="Discount" value={`− ${formatMoney(of.discount)}`} />}
      {of.pointsUsed > 0 && <Sum label={`${of.pointsUsed} points`} value={`− ${formatMoney(of.pointsWorth)}`} />}
      {of.shippingName && <Sum label={of.shippingName} value={of.shipping > 0 ? formatMoney(of.shipping) : 'Free'} />}
      {of.fee > 0 && <Sum label="Paying on delivery" value={formatMoney(of.fee)} />}
      {of.taxes.map((t) => <Sum key={`${t.name}-${t.rate}`} label={`${t.name} ${t.rate}%${of.pricesIncludeTax ? ' (in the price)' : ''}`} value={formatMoney(t.tax)} />)}
      {amount > 0 && <Sum label="Rounding" value={`${minus ? '− ' : ''}${formatMoney(amount)}`} />}
      <Sum label="Total" value={formatMoney(of.total)} strong />
      {left !== undefined && of.creditUsed > 0 && <><Sum label="Store credit" value={`− ${formatMoney(of.creditUsed)}`} /><Sum label="Still to pay" value={formatMoney(left)} strong /></>}
      {!!paid && <Sum label="Paid" value={formatMoney(paid)} />}
      {!!refunded && <Sum label="Given back" value={`− ${formatMoney(refunded)}`} />}
      {!!due && <Sum label="Still to pay" value={formatMoney(due)} strong />}
    </Stack>
  );
}
