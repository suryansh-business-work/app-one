/** The parcel of an order: what the couriers ask for it, booking one, its label, where it is, and calling it back. Answers come a moment later, so the card looks again while it waits. */
import { Card, formatMoney, KeyValues, request, StatusChip, useConfirm, usePolling, type ConfirmOptions } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { CourierPrice, Order, Parcel } from '../api.ts';
import { act, AskDialog, useShop, type Ask } from '../common.tsx';
import { toneOf } from '../labels.ts';
import { AnswerButtons } from '../shipping/answers.tsx';
import { courierTime, PARCEL_LABELS, ParcelSteps } from '../parcel.tsx';

const SIZE: Ask[] = [
  { key: 'weight', label: 'Weight in grams', required: true },
  { key: 'length', label: 'Length in cm', required: true },
  { key: 'width', label: 'Width in cm', required: true },
  { key: 'height', label: 'Height in cm', required: true },
];
/** What the card says while no answer came. */
const WAITING: Record<string, string> = {
  rates: 'Asking the couriers for their prices.', book: 'Booking the courier.', label: 'Asking for the label.', retry: 'Asking the courier to try again.', return: 'Asking the courier to bring it back.', track: 'Asking where the parcel is.', cancel: 'Calling the parcel back.',
};

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const boxOf = ({ weight, length, width, height }: Parcel['size']) => `${weight / 1000} kg, ${length} x ${width} x ${height} cm`;

function Prices({ parcel, onBook }: Readonly<{ parcel: Parcel; onBook: (price: CourierPrice) => void }>) {
  const { currency, rates } = parcel.prices!;
  if (!rates.length) return <Typography variant="body2">No courier takes this parcel there.</Typography>;
  return (
    <Box component="ul" aria-label="Couriers" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {rates.map((r) => {
        const able = r.cod || parcel.collect === 0;
        return (
          <Stack key={r.courier} component="li" direction="row" sx={{ gap: 1, py: 0.75, alignItems: 'center', borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{r.name}</Typography>
              <Typography variant="caption" color="text.secondary">
                {[formatMoney(r.price, currency), r.days !== null && days(r.days), r.recommended && 'Recommended', !able && 'Does not collect money at the door'].filter(Boolean).join(' · ')}
              </Typography>
            </Box>
            {able && <Button size="small" variant="outlined" color="inherit" aria-label={`Book ${r.name}`} onClick={() => onBook(r)}>Book</Button>}
          </Stack>
        );
      })}
    </Box>
  );
}

const linkTo = (url: string, label: string) => url && <Link key={url} href={url} target="_blank" rel="noopener noreferrer">{label}</Link>;

function Booked({ parcel }: Readonly<{ parcel: Parcel }>) {
  const items = [
    ['Courier', parcel.courier], ['Price', parcel.price !== null && formatMoney(parcel.price, parcel.currency)], ['Last news', parcel.text],
    ['Fetched on', parcel.pickupAt && courierTime(parcel.pickupAt)], ['Expected', parcel.eta && courierTime(parcel.eta)], ['Label', linkTo(parcel.labelUrl, 'Open the label')],
  ] as const;
  return <KeyValues columns={1} items={items.flatMap(([label, value]) => (value ? [[label, value]] : []))} />;
}

export function ParcelCard({ order, parcel, onChange }: Readonly<{ order: Order; parcel: Parcel; onChange: (order: Order) => void }>) {
  const { api } = useShop();
  const confirm = useConfirm();
  const [asking, setAsking] = useState(false);
  const path = `${api}/orders/${order.record.id}`;
  const waiting = parcel.waiting !== null;
  usePolling(async () => onChange(await request<Order>(path)), { intervalMs: 3000, enabled: waiting });
  if (!parcel.on && !parcel.status) return null;

  const send = async (what: string, body: Record<string, unknown> = {}) => onChange(await request<Order>(`${path}/parcel/${what}?n=${parcel.n}`, { method: 'POST', body }));
  const sure = async (question: ConfirmOptions, what: string, done: string, body?: Record<string, unknown>) => {
    if (await confirm(question)) await act(() => send(what, body), done);
  };
  const book = (r: CourierPrice) => sure({
    title: `Book ${r.name}?`, confirmLabel: 'Book the courier',
    message: `It costs ${formatMoney(r.price, parcel.prices!.currency)}.${parcel.collect > 0 ? ` The courier collects ${formatMoney(parcel.collect)} at the door.` : ''} The order becomes packed once it is booked.`,
  }, 'book', 'The courier was asked.', { courier: r.courier });
  const callBack = () => sure({
    title: 'Cancel the parcel?', confirmLabel: 'Cancel the parcel', destructive: true, message: `The courier does not fetch parcel ${parcel.number}. The order stays and can be booked again.`,
  }, 'cancel', 'The courier was asked to cancel.');
  const { can } = parcel;
  const several = order.otherParcels.length > 0;
  const none = ['', 'asked', 'failed', 'cancelled'].includes(parcel.status);
  return (
    <Card title={several ? `Parcel ${parcel.number}` : 'Parcel'}>
      <Stack spacing={1.25} sx={{ alignItems: 'stretch' }}>
        {parcel.warehouse && <Typography variant="body2" color="text.secondary">Fetched at {parcel.warehouse}</Typography>}
        {several && <Typography variant="body2">{parcel.lines.map((l) => `${l.quantity} x ${l.title}`).join(', ')}</Typography>}
        {parcel.status && <Box><StatusChip label={PARCEL_LABELS[parcel.status] ?? parcel.status} tone={toneOf(parcel.status)} /></Box>}
        {waiting && <Alert severity="info" role="status">{WAITING[parcel.waiting!] ?? 'Waiting for the courier.'}</Alert>}
        {parcel.cancelling && <Alert severity="info">The order is cancelled as soon as the courier says the parcel stays.</Alert>}
        {parcel.error && <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>{parcel.error}</Alert>}
        {!none && <Booked parcel={parcel} />}
        {can.rates && <Typography variant="body2" color="text.secondary">Weight and size: {boxOf(parcel.size)}</Typography>}
        {parcel.prices && !waiting && <Prices parcel={parcel} onBook={(r) => void book(r)} />}
        {!waiting && (
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            {can.rates && <Button size="small" variant="outlined" color="inherit" onClick={() => setAsking(true)}>{parcel.prices ? 'Ask again' : 'Ask couriers for prices'}</Button>}
            {can.answer && <AnswerButtons id={order.record.id} n={parcel.n} number={parcel.number} onAnswered={onChange} />}
            {can.track && <Button size="small" variant="outlined" color="inherit" onClick={() => void act(() => send('track'), 'The courier was asked.')}>Where is it?</Button>}
            {can.label && <Button size="small" variant="outlined" color="inherit" onClick={() => void act(() => send('label'), 'The courier was asked.')}>{parcel.labelUrl ? 'New label' : 'Get the label'}</Button>}
            {can.cancel && <Button size="small" variant="outlined" color="error" onClick={() => void callBack()}>Cancel the parcel</Button>}
          </Stack>
        )}
        {none && !can.rates && !waiting && <Typography variant="body2" color="text.secondary">A courier can be booked once the order is paid, or paid on delivery, until it is sent.</Typography>}
        {parcel.steps.length > 0 && <ParcelSteps steps={parcel.steps} />}
      </Stack>
      {asking && (
        <AskDialog title="Ask couriers for prices" description="Nothing is booked by asking. Weigh and measure the packed parcel: a courier can charge more when it is not right."
          asks={SIZE} start={Object.fromEntries(SIZE.map(({ key }) => [key, String(parcel.size[key as keyof Parcel['size']])]))} submitLabel="Ask for prices" onClose={() => setAsking(false)}
          onSubmit={(values) => send('rates', Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)])))} />
      )}
    </Card>
  );
}
