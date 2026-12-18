/**
 * Payments: every payment the business took, with its detail (the log below), and refunds against the successful
 * ones. A refund never goes without a reason and never exceeds what is left of the payment.
 */
import { check, formatDateTime, formatMoney, FormDialog, SectionHeader, usePortal, moneyLabel, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { num, refundPayment, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { paymentRefundSchema } from './schemas.ts';

const COLUMNS: Column[] = [
  { label: 'Reference', value: (r) => str(r.values.reference) },
  { label: 'Customer', value: (r) => str(r.values.customer) || str(r.values.customerEmail) || '—' },
  { label: 'Paid', value: (r) => formatDateTime(str(r.values.paidAt)) },
  { label: 'Total', value: (r) => formatMoney(num(r.values.total)), align: 'right' },
  { label: 'Refunded', value: (r) => formatMoney(num(r.values.refundedAmount) ?? 0), align: 'right' },
];

export const leftToRefund = (p: PortalRecord): number => Math.round(((num(p.values.total) ?? 0) - (num(p.values.refundedAmount) ?? 0)) * 100) / 100;

export function Payments({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [refunding, setRefunding] = useState<PortalRecord | null>(null);
  const [tick, setTick] = useState(0);
  const action = (p: PortalRecord) => manager && leftToRefund(p) > 0 && <Button size="small" onClick={() => setRefunding(p)}>Refund</Button>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Payments taken, their detail, and refunds against them." />
      {!manager && <ReadOnlyNote />}
      <Queue title="Successful payments" module="payments" status="success" columns={COLUMNS} empty="No successful payment yet." tick={tick} action={action} />
      <Queue title="Partly refunded" module="payments" status="partially-refunded" columns={COLUMNS} empty="No payment is partly refunded." tick={tick} action={action} />
      <Log module="payments" title="Payments log" />
      {refunding && <RefundDialog payment={refunding} onClose={() => setRefunding(null)} onDone={() => { setRefunding(null); setTick((t) => t + 1); }} />}
    </Stack>
  );
}

export function RefundDialog({ payment, onClose, onDone }: Readonly<{ payment: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const left = leftToRefund(payment);
  const [draft, setDraft] = useState({ amount: String(left), note: '', mode: 'to-source', kind: 'order' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  return (
    <FormDialog
      title={`Refund ${str(payment.values.reference)}`}
      description={`${formatMoney(left)} is left to refund.`}
      submitLabel="Refund"
      danger
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(paymentRefundSchema(left), draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await refundPayment(org.slug, payment.id, { ...checked.value, amount: Number(checked.value.amount) });
        onDone();
      }}
    >
      <TextField label={moneyLabel('Amount ({currency})')} value={draft.amount} onChange={set('amount')} error={Boolean(errors.amount)} helperText={errors.amount} size="small" fullWidth />
      <Stack direction="row" spacing={1.5}>
        <TextField select label="For" value={draft.kind} onChange={set('kind')} size="small" fullWidth>
          <MenuItem value="order">The order</MenuItem>
          <MenuItem value="cancellation">A cancellation</MenuItem>
          <MenuItem value="goodwill">Goodwill</MenuItem>
          <MenuItem value="other">Other</MenuItem>
        </TextField>
        <TextField select label="Back to" value={draft.mode} onChange={set('mode')} size="small" fullWidth>
          <MenuItem value="to-source">The original payment</MenuItem>
          <MenuItem value="bank-transfer">Bank transfer</MenuItem>
          <MenuItem value="upi">UPI</MenuItem>
          <MenuItem value="cash">Cash</MenuItem>
          <MenuItem value="manual">Manual</MenuItem>
        </TextField>
      </Stack>
      <TextField label="Reason" value={draft.note} onChange={set('note')} error={Boolean(errors.note)} helperText={errors.note} multiline minRows={2} size="small" fullWidth />
    </FormDialog>
  );
}
