/**
 * Refunds money of a payment, all of it or a part: never without a reason and never more than is left. For a
 * cancellation the organization's rule says what is kept, and the form shows what goes back. Sent twice, it is saved once.
 */
import { check, formatMoney, FormDialog, moneyLabel, useApi, useDebounced, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useEffect, useState } from 'react';
import { num, refundPayment, str } from './api.ts';
import { newRequestId } from './billing.ts';
import { Loaded } from './common.tsx';
import { cancellationPlanPath, type CancellationPlan } from './desk.ts';
import { RefundParts } from './RefundParts.tsx';
import { paymentRefundSchema } from './schemas.ts';

export const leftToRefund = (p: PortalRecord): number => Math.round(((num(p.values.total) ?? 0) - (num(p.values.refundedAmount) ?? 0)) * 100) / 100;

export function RefundDialog({ payment, onClose, onDone }: Readonly<{ payment: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const left = leftToRefund(payment);
  const [draft, setDraft] = useState({ amount: String(left), note: '', mode: 'to-source', kind: 'order' });
  const [requestId] = useState(newRequestId);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const cancelling = draft.kind === 'cancellation';
  const [cancelled, setCancelled] = useState(String(left));
  const sure = useDebounced(Number(cancelled) || 0, 300);
  const plan = useApi<CancellationPlan>(cancelling ? cancellationPlanPath(org.slug, payment.id, sure) : null);
  const back = plan.data?.breakdown.back;
  useEffect(() => {
    if (cancelling && back !== undefined) setDraft((d) => ({ ...d, amount: String(back) }));
  }, [cancelling, back]);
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
        await refundPayment(org.slug, payment.id, { ...checked.value, amount: Number(checked.value.amount), ...(cancelling && { cancelled: sure }), requestId });
        onDone();
      }}
    >
      {cancelling && (
        <>
          <TextField label={moneyLabel('Worth of what is cancelled ({currency})')} type="number" value={cancelled} onChange={(e) => setCancelled(e.target.value)} size="small" fullWidth />
          <Loaded from={plan}>{(p) => <RefundParts parts={p.breakdown} />}</Loaded>
        </>
      )}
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
