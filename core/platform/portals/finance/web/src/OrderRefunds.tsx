/**
 * Refunds owed on orders: an order cancelled after it was paid, or goods that came back, until the customer has the
 * money. The oldest stand first; money owed for days is marked stuck. A refund starts here and goes on in Refunds.
 */
import { Card, formatDate, formatMoney, FormDialog, moneyLabel, notifySuccess, SectionHeader, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { newRequestId } from './billing.ts';
import { Loaded, ReadOnlyNote, Rows, Status, Tiles, useManager, type Cell } from './common.tsx';
import { owedOrdersPath, refundOrder, type OwedOrder, type OwedOrders } from './desk.ts';
import { Field } from './Field.tsx';

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

const COLUMNS: Array<Cell<OwedOrder>> = [
  { label: 'Order', value: (r) => <><Typography variant="body2">{r.number}</Typography><Typography variant="caption" color="text.secondary">{r.items}</Typography></> },
  { label: 'Customer', value: (r) => r.customer || r.email || '—' },
  { label: 'Why', value: (r) => [r.kind === 'return' ? 'Goods came back' : 'Cancelled', r.reason].filter(Boolean).join(': ') },
  { label: 'Owed since', value: (r) => <>{formatDate(r.since.slice(0, 10))} {r.stuck && <StatusChip label={`Stuck for ${days(r.days)}`} tone="bad" />}</> },
  { label: 'Refunds asked for', value: (r) => (r.asked.length === 0 ? 'None' : r.asked.map((a) => <span key={a.id}>{`${a.reference} ${formatMoney(a.amount)} `}<Status value={a.status} /></span>)) },
  { label: 'Owed', value: (r) => formatMoney(r.owed), align: 'right' },
];

/** What of an order nobody asked a refund for yet. */
export const leftToAsk = (r: OwedOrder): number => Math.max(0, Math.round((r.owed - r.asked.reduce((sum, a) => sum + a.amount, 0)) * 100) / 100);

export function OrderRefunds({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const owed = useApi<OwedOrders>(owedOrdersPath(org.slug));
  const [stuckOnly, setStuckOnly] = useState(false);
  const [refunding, setRefunding] = useState<OwedOrder | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Cancelled orders and returned goods whose money is not back with the customer yet." />
      {!manager && <ReadOnlyNote />}
      <Loaded from={owed}>
        {(d) => (
          <>
            <Tiles items={[['Orders to refund', d.count], ['Owed to customers', formatMoney(d.owed)], ['Stuck', d.stuck, 'Owed for three days or more']]} />
            <Card title="To refund" action={<FormControlLabel control={<Switch size="small" checked={stuckOnly} onChange={(e) => setStuckOnly(e.target.checked)} />} label="Only stuck ones" />}>
              <Rows
                label="To refund" columns={COLUMNS} keyOf={(r) => r.key} rows={d.rows.filter((r) => r.stuck || !stuckOnly)} empty={stuckOnly ? 'Nothing is stuck.' : 'No customer waits for money of an order.'}
                action={(r) => manager && leftToAsk(r) > 0 && <Button size="small" aria-label={`Refund order ${r.number}`} onClick={() => setRefunding(r)}>Refund</Button>}
              />
            </Card>
          </>
        )}
      </Loaded>
      {refunding && <OrderRefundDialog order={refunding} onClose={() => setRefunding(null)} onDone={() => { setRefunding(null); owed.reload(); }} />}
    </Stack>
  );
}

function OrderRefundDialog({ order, onClose, onDone }: Readonly<{ order: OwedOrder; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const left = leftToAsk(order);
  const [draft, setDraft] = useState({ amount: String(left), note: order.reason });
  const [requestId] = useState(newRequestId);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Refund order ${order.number}`} description={`${formatMoney(left)} is still to be asked for. The refund is taken off the order's own payment.`} submitLabel="Ask for the refund" danger
      onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const amount = Number(draft.amount);
        if (!(amount > 0)) return { fields: { amount: 'Enter an amount greater than 0.' } as Record<string, string> };
        if (!draft.note.trim()) return { fields: { note: 'Say why this is refunded.' } as Record<string, string> };
        setErrors({});
        const answer = await refundOrder(org.slug, order.key, { requestId, amount, note: draft.note.trim() });
        notifySuccess(answer.repeated ? 'This refund was already asked for.' : 'The refund is asked for. Send it from Refunds.');
        onDone();
      }}
    >
      <Field label={moneyLabel('Amount ({currency})')} value={draft.amount} onChange={(amount) => setDraft((d) => ({ ...d, amount }))} error={errors.amount} />
      <Field label="Reason" rows={2} value={draft.note} onChange={(note) => setDraft((d) => ({ ...d, note }))} error={errors.note} />
    </FormDialog>
  );
}
