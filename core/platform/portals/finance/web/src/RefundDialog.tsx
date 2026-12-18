/** Refunds money of a payment, all of it or a part: never without a reason and never more than is left. Sent twice, it is saved once. */
import { check, formatMoney, FormDialog, moneyLabel, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { num, refundPayment, str } from './api.ts';
import { newRequestId } from './billing.ts';
import { paymentRefundSchema } from './schemas.ts';

export const leftToRefund = (p: PortalRecord): number => Math.round(((num(p.values.total) ?? 0) - (num(p.values.refundedAmount) ?? 0)) * 100) / 100;

export function RefundDialog({ payment, onClose, onDone }: Readonly<{ payment: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const left = leftToRefund(payment);
  const [draft, setDraft] = useState({ amount: String(left), note: '', mode: 'to-source', kind: 'order' });
  const [requestId] = useState(newRequestId);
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
        await refundPayment(org.slug, payment.id, { ...checked.value, amount: Number(checked.value.amount), requestId });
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
