/** The Orders section: the list at `/o/:org/orders`, a new order at `…/new`, one order at `…/:id` and its form at `…/:id/edit`. */
import { errorMessage, ModuleDataTable, notifySuccess, request, SectionHeader, UrlTabs, usePortal, type BulkAction, type ColumnFilter, type PortalRecord, type TableSelection } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useMemo, useRef, useState } from 'react';
import { text } from '../api.ts';
import { Missing, useSection, useShop } from '../common.tsx';
import { CourierLabels } from '../shipping/CourierLabels.tsx';
import { sendOut } from '../shipping/many.ts';
import { ChangeOrder, OrderEditor } from './OrderEditor.tsx';
import { OrderView } from './OrderView.tsx';
import { Papers } from './Papers.tsx';

const is = (field: string, value: string): ColumnFilter => ({ field, op: 'eq', value });
const VIEWS: Array<{ value: string; label: string; filters: ColumnFilter[] }> = [
  { value: 'all', label: 'All', filters: [] },
  { value: 'pending', label: 'Pending', filters: [is('status', 'pending')] },
  { value: 'on-delivery', label: 'Pay on delivery', filters: [is('status', 'pending'), { field: 'payOnDelivery', op: 'is_true' }] },
  { value: 'pack', label: 'To pack', filters: [is('status', 'paid')] },
  { value: 'packed', label: 'To send', filters: [is('status', 'packed')] },
  { value: 'shipped', label: 'On the way', filters: [is('status', 'shipped')] },
  { value: 'delivered', label: 'Delivered', filters: [is('status', 'delivered')] },
  { value: 'cancelled', label: 'Cancelled', filters: [is('status', 'cancelled')] },
  { value: 'unpaid', label: 'Not paid', filters: [is('paymentStatus', 'unpaid')] },
  { value: 'partly-paid', label: 'Partly paid', filters: [is('paymentStatus', 'partly-paid')] },
];

/** Only ticked rows are offered (`scopes`), so a selection always has its rows. */
const ticked = (selection: TableSelection<PortalRecord>) => selection as Extract<typeof selection, { kind: 'rows' }>;

/** Takes the ticked orders one step further. Those that cannot go are named with the reason. */
async function moveAll(api: string, selection: TableSelection<PortalRecord>, status: string, label: string): Promise<void> {
  const failed: string[] = [];
  const { rows } = ticked(selection);
  for (const row of rows) {
    try {
      await request(`${api}/orders/${row.id}/status`, { method: 'POST', body: { status } });
    } catch (error) {
      failed.push(`${text(row, 'number')}: ${errorMessage(error)}`);
    }
  }
  if (rows.length > failed.length) notifySuccess(`${label}: ${rows.length - failed.length}`);
  if (failed.length) throw new Error(failed.join(' '));
}

function OrderList({ title, onOpen, onNew }: Readonly<{ title: string; onOpen: (id: string) => void; onNew: () => void }>) {
  const { api } = useShop();
  const { definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'orders')!;
  const refetch = useRef<(() => void) | null>(null);
  const [open, setOpen] = useState<{ what: 'labels' | 'papers'; ids: string[] } | null>(null);
  const actions = useMemo<BulkAction<PortalRecord>[]>(() => [
    ...[['packed', 'Mark packed'], ['shipped', 'Mark sent'], ['delivered', 'Mark delivered']].map(([status, label]): BulkAction<PortalRecord> => ({
      id: status!, label: label!, scopes: ['rows'], confirm: (count) => `${label}: ${count} ${count === 1 ? 'order' : 'orders'}?`,
      run: (selection) => moveAll(api, selection, status!, label!).finally(() => refetch.current?.()),
    })),
    {
      id: 'book', label: 'Book couriers', scopes: ['rows'],
      confirm: (count) => `Book the recommended courier for ${count === 1 ? 'this order' : `these ${count} orders`}? Each booking costs what the courier asks.`,
      run: (selection) => sendOut(api, ticked(selection).ids).finally(() => refetch.current?.()),
    },
    { id: 'labels', label: 'Courier labels', scopes: ['rows'], keepSelection: true, run: (selection) => setOpen({ what: 'labels', ids: ticked(selection).ids }) },
    { id: 'papers', label: 'Print papers', scopes: ['rows'], keepSelection: true, run: (selection) => setOpen({ what: 'papers', ids: ticked(selection).ids }) },
  ], [api]);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={module.description} actions={<Button variant="contained" color="inherit" startIcon={<Add />} onClick={onNew}>New order</Button>} />
      <UrlTabs label="Orders" items={VIEWS}>
        {(value) => (
          <ModuleDataTable key={value} module={module} tableId="ecomm-orders" externalFilters={VIEWS.find((v) => v.value === value)!.filters} refetchRef={refetch}
            bulkActions={actions} onRowClick={(r) => onOpen(r.id)} searchPlaceholder="Search orders, customers, SKUs" emptyText="No orders here." />
        )}
      </UrlTabs>
      {open?.what === 'labels' && <CourierLabels ids={open.ids} onClose={() => setOpen(null)} />}
      {open?.what === 'papers' && <Papers ids={open.ids} onClose={() => setOpen(null)} />}
    </Stack>
  );
}

export function OrdersPage({ title }: Readonly<{ title: string }>) {
  const { parts, go } = useSection('orders');
  const [id, rest, ...more] = parts;
  const open = (to: string) => go(`/${to}`, true);
  if (!id) return <OrderList title={title} onOpen={(to) => go(`/${to}`)} onNew={() => go('/new')} />;
  if (!rest) return id === 'new' ? <OrderEditor onSaved={open} onCancel={() => go('')} /> : <OrderView key={id} id={id} />;
  if (rest === 'edit' && !more.length) return <ChangeOrder id={id} onSaved={open} onCancel={() => open(id)} />;
  return <Missing onBack={() => go('')} />;
}
