/** The papers of many orders at once: invoices, packing slips, address labels, and the list a courier signs. */
import { formatDate, formatMoney, Loading, Problem, ScrollBox, useChoices } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { num, text, yes, type Order } from '../api.ts';
import { AddressText, useShop } from '../common.tsx';
import { Barcode } from '../print/Barcode.tsx';
import { LABELS, PrintDialog } from '../print/PrintDialog.tsx';
import { papersOf } from '../shipping/many.ts';
import { Sheet, shopName } from './Invoice.tsx';

const KINDS = { invoice: 'Invoices', slip: 'Packing slips', address: 'Address labels', manifest: 'Courier list' };
type Kind = keyof typeof KINDS;

/** What the courier takes at the door. */
const toCollect = ({ record }: Order) => (yes(record, 'payOnDelivery') ? num(record, 'due') : 0);
const awbOf = ({ record, parcel }: Order) => parcel.awb || text(record, 'trackingNumber');
const kilos = (grams: number) => `${Math.round(grams / 10) / 100} kg`;

function useCourier() {
  const { label } = useChoices('orders', 'courier');
  return ({ record, parcel }: Order) => parcel.courier || label(record.values.courier);
}

function AddressLabel({ order }: Readonly<{ order: Order }>) {
  const courier = useCourier()(order);
  const { record, delivery, shop, parcel } = order;
  const collect = toCollect(order);
  const number = text(record, 'number');
  return (
    <Box className="print-label" component="article" aria-label={`Address label ${number}`}>
      <Typography variant="caption">To</Typography>
      <AddressText value={{ ...delivery, name: delivery.name || text(record, 'customerName'), phone: delivery.phone || text(record, 'phone') }} />
      {collect > 0 && <Typography sx={{ fontWeight: 700, my: 0.5 }}>Collect {formatMoney(collect)}</Typography>}
      <Barcode text={awbOf(order) || number} />
      <Typography variant="body2">{[courier, number, kilos(parcel.size.weight)].filter(Boolean).join(' · ')}</Typography>
      <Typography variant="caption" component="div" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>From {[shopName(order), shop.address, shop.phone].filter(Boolean).join(', ')}</Typography>
    </Box>
  );
}

/** One courier's parcels, with a place to sign for them. */
function Manifest({ courier, orders }: Readonly<{ courier: string; orders: Order[] }>) {
  const title = courier || 'No courier yet';
  const sum = (of: (o: Order) => number) => orders.reduce((all, o) => all + of(o), 0);
  return (
    <Stack className="print-sheet" component="article" aria-label={title} spacing={1.5}>
      <Box>
        <Typography variant="h2">{title}</Typography>
        <Typography variant="body2">{shopName(orders[0]!)} · {formatDate(new Date().toISOString().slice(0, 10))} · {orders.length} {orders.length === 1 ? 'parcel' : 'parcels'}</Typography>
      </Box>
      <ScrollBox label={title}>
        <Table size="small" aria-label={title}>
          <TableHead>
            <TableRow>
              <TableCell>Order</TableCell><TableCell>Tracking number</TableCell><TableCell>To</TableCell><TableCell align="right">Pieces</TableCell><TableCell align="right">Weight</TableCell>
              <TableCell align="right">To collect</TableCell><TableCell>Signed</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {orders.map((o) => (
              <TableRow key={o.record.id}>
                <TableCell>{text(o.record, 'number')}</TableCell>
                <TableCell>{awbOf(o)}</TableCell>
                <TableCell>{[text(o.record, 'customerName'), o.delivery.city, o.delivery.postalCode].filter(Boolean).join(', ')}</TableCell>
                <TableCell align="right">{num(o.record, 'units')}</TableCell>
                <TableCell align="right">{kilos(o.parcel.size.weight)}</TableCell>
                <TableCell align="right">{toCollect(o) > 0 && formatMoney(toCollect(o))}</TableCell>
                <TableCell sx={{ minWidth: 90 }} />
              </TableRow>
            ))}
            <TableRow sx={{ '& td': { fontWeight: 700 } }}>
              <TableCell colSpan={3}>Together</TableCell>
              <TableCell align="right">{sum((o) => num(o.record, 'units'))}</TableCell>
              <TableCell align="right">{kilos(sum((o) => o.parcel.size.weight))}</TableCell>
              <TableCell align="right">{formatMoney(sum((o) => Math.round(toCollect(o) * 100)) / 100)}</TableCell>
              <TableCell />
            </TableRow>
          </TableBody>
        </Table>
      </ScrollBox>
      <Typography variant="body2" sx={{ pt: 3 }}>Taken by (name, signature, time): ______________________________</Typography>
    </Stack>
  );
}

function Pages({ orders, kind }: Readonly<{ orders: Order[]; kind: Kind }>) {
  const courierOf = useCourier();
  if (kind === 'address') return <Box sx={{ ...LABELS, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>{orders.map((o) => <AddressLabel key={o.record.id} order={o} />)}</Box>;
  if (kind === 'manifest') return [...new Set(orders.map(courierOf))].sort().map((courier) => <Manifest key={courier} courier={courier} orders={orders.filter((o) => courierOf(o) === courier)} />);
  return orders.map((o) => <Sheet key={o.record.id} order={o} kind={kind} />);
}

export function Papers({ ids, onClose }: Readonly<{ ids: string[]; onClose: () => void }>) {
  const { api } = useShop();
  const [kind, setKind] = useState<Kind>('invoice');
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const load = useCallback(() => {
    setError(null);
    papersOf(api, ids).then(setOrders, setError);
  }, [api, ids]);
  useEffect(load, [load]);
  return (
    <PrintDialog title="Papers" onClose={onClose} disabled={!orders} tools={(
      <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, next: Kind | null) => setKind(next ?? kind)} aria-label="Which papers" sx={{ flexWrap: 'wrap' }}>
        {Object.entries(KINDS).map(([value, label]) => <ToggleButton key={value} value={value}>{label}</ToggleButton>)}
      </ToggleButtonGroup>
    )}>
      {error && <Problem error={error} retry={load} />}
      {!error && !orders && <Loading />}
      {orders && <Pages orders={orders} kind={kind} />}
    </PrintDialog>
  );
}
