/** The section for money collected at the door: what is on its way, what couriers still hold, and what they passed on. */
import { formatDate, formatDateTime, FormDate, FormDialog, formatMoney, FormMoney, FormSelect, FormText, notifySuccess, request, rules, SectionHeader, UrlTabs, useSchemaForm, y, type BulkAction, type DataColumn } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useMemo, useRef, useState } from 'react';
import type { CodLedger, CodOrder, CodPayout } from '../api.ts';
import { Choice, RecordLink, useShop } from '../common.tsx';
import { COD_LABELS } from '../labels.ts';
import { AnswerList, Chip, plain, Tiles, useMethods } from '../programs/Answers.tsx';

const ORDERS = plain<CodOrder>([
  { field: 'number', header: 'Order', hideable: false, render: (o) => <RecordLink section="orders" id={o.id}>{o.number}</RecordLink> },
  { field: 'customerName', header: 'Customer' },
  { field: 'amount', header: 'To collect', align: 'right', render: (o) => formatMoney(o.amount) },
  { field: 'stage', header: 'The money is', render: (o) => <Chip labels={COD_LABELS} value={o.stage} /> },
  { field: 'courier', header: 'Courier', value: (o) => [o.courier, o.trackingNumber].filter(Boolean).join(' ') },
  { field: 'shippedAt', header: 'Sent', render: (o) => o.shippedAt && formatDateTime(o.shippedAt) },
  { field: 'deliveredAt', header: 'Delivered', render: (o) => o.deliveredAt && formatDateTime(o.deliveredAt) },
  { field: 'reference', header: 'Payout' },
]);
const PAYOUTS = plain<CodPayout>([
  { field: 'date', header: 'Came on', hideable: false, render: (p) => formatDate(p.date) },
  { field: 'reference', header: 'Reference' },
  { field: 'orders', header: 'Orders', minWidth: 220, value: (p) => p.orders.map((o) => o.number).join(', ') },
  { field: 'amount', header: 'Collected', align: 'right', render: (p) => formatMoney(p.amount) },
  { field: 'received', header: 'Arrived', align: 'right', render: (p) => formatMoney(p.received) },
  { field: 'kept', header: 'The courier kept', align: 'right', render: (p) => p.kept > 0 && formatMoney(p.kept) },
  { field: 'note', header: 'Note' },
  { field: 'by', header: 'Written down by' },
]);
const SPANS = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, 'A year']].map(([value, label]) => ({ value: String(value), label: String(label) }));

export const payoutSchema = (most: number) => y.object({
  method: y.string().required('Choose how the money came.'), reference: rules.text(100), date: rules.day(),
  received: rules.money().required('Enter what arrived.').max(most, `Only ${formatMoney(most)} was collected for these orders.`), note: rules.text(1000),
});

/** Writes down that the courier passed the money of these orders on. */
function Payout({ orders, onSaved, onClose }: Readonly<{ orders: CodOrder[]; onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const { options, first } = useMethods(false);
  const sum = orders.reduce((all, o) => all + Math.round(o.amount * 100), 0) / 100;
  const form = useSchemaForm(payoutSchema(sum), {
    defaultValues: { method: first, reference: '', date: '', received: String(sum), note: '' },
    onSubmit: async ({ received, ...values }) => {
      await request(`${api}/cod/payouts`, { method: 'POST', body: { ...values, received: String(received), orders: orders.map((o) => o.id) } });
      notifySuccess('The orders are paid.');
      onSaved();
      onClose();
    },
  });
  return (
    <FormDialog title="Money from the courier" submitLabel="Write it down" form={form} onClose={onClose}
      description={`${orders.length} ${orders.length === 1 ? 'order' : 'orders'}, ${formatMoney(sum)} collected at the door. Every one of them is paid then.`}>
      <FormMoney name="received" label="What arrived" size="small" required hint="Less when the courier kept a fee." />
      <FormSelect name="method" label="It came by" size="small" options={options} required />
      <FormText name="reference" label="Reference" size="small" hint="The payout’s number at the courier or the bank." />
      <FormDate name="date" label="Came on" size="small" hint="Left empty, today." />
      <FormText name="note" label="Note" size="small" multiline minRows={2} />
    </FormDialog>
  );
}

export function CodPage({ title }: Readonly<{ title: string }>) {
  const [answer, setAnswer] = useState<CodLedger | null>(null);
  const [days, setDays] = useState('30');
  const [paid, setPaid] = useState<CodOrder[] | null>(null);
  const reload = useRef<(() => void) | null>(null);
  const bulk = useMemo<Array<BulkAction<CodOrder>>>(() => [{
    id: 'received', label: 'The courier paid', scopes: ['rows'], keepSelection: true,
    run: (selection) => {
      const { rows } = selection as Extract<typeof selection, { kind: 'rows' }>;
      const early = rows.filter((o) => o.stage !== 'with-courier');
      if (early.length) throw new Error(`Only money the courier holds can be passed on. Take these out: ${early.map((o) => o.number).join(', ')}.`);
      setPaid(rows);
    },
  }], []);
  const query = useMemo(() => ({ days }), [days]);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Orders paid on delivery: what couriers collect, what they still hold, and what they passed on." />
      <Box sx={{ maxWidth: 240 }}><Choice label="Sent in the last" value={days} onChange={setDays} options={SPANS} /></Box>
      {answer && <Tiles items={Object.entries(COD_LABELS).map(([stage, label]) => {
        const { orders, amount } = answer.totals[stage as keyof CodLedger['totals']];
        return { label, value: formatMoney(amount), hint: `${orders} ${orders === 1 ? 'order' : 'orders'}` };
      })} />}
      <UrlTabs label="Money at the door" items={[{ value: 'all', label: 'All' }, ...Object.entries(COD_LABELS).map(([value, label]) => ({ value, label })), { value: 'payouts', label: 'Payouts' }]}>
        {(tab) => (tab === 'payouts'
          ? <AnswerList<CodPayout, { items: CodPayout[]; total: number }> path="cod/payouts" status="" label="Payouts" columns={PAYOUTS} reload={reload} search="Search reference, note or order" empty="No courier paid yet." />
          : <AnswerList<CodOrder, CodLedger> key={`${tab}-${days}`} path="cod" status={tab === 'all' ? '' : tab} query={query} label="Orders paid at the door" columns={ORDERS} onAnswer={setAnswer} reload={reload} bulk={bulk} rowLabel={(o) => o.number}
            search="Search order, customer, courier or tracking number" empty="No orders here." />)}
      </UrlTabs>
      {paid && <Payout orders={paid} onSaved={() => reload.current?.()} onClose={() => setPaid(null)} />}
    </Stack>
  );
}
