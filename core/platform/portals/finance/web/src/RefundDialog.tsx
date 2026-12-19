/**
 * Refunds money of a payment, all of it or a part: never without a reason and never more than is left. For a
 * cancellation the organization's rule says what is kept, and the form shows what goes back. Sent twice, it is saved once.
 */
import { formatMoney, FormDialog, FormMoney, FormSelect, FormText, useApi, useDebounced, usePortal, useSchemaForm, type PortalRecord } from '@dashapp/platform-ui';
import { useEffect, useState } from 'react';
import { num, refundPayment, str } from './api.ts';
import { newRequestId } from './billing.ts';
import { Loaded } from './common.tsx';
import { cancellationPlanPath, type CancellationPlan } from './desk.ts';
import { Two } from './Dialogs.tsx';
import { RefundParts } from './RefundParts.tsx';
import { paymentRefundSchema } from './schemas.ts';

const REASONS = [{ value: 'order', label: 'The order' }, { value: 'cancellation', label: 'A cancellation' }, { value: 'goodwill', label: 'Goodwill' }, { value: 'other', label: 'Other' }];
const WAYS = [{ value: 'to-source', label: 'The original payment' }, { value: 'bank-transfer', label: 'Bank transfer' }, { value: 'upi', label: 'UPI' }, { value: 'cash', label: 'Cash' }, { value: 'manual', label: 'Manual' }];

export const leftToRefund = (p: PortalRecord): number => Math.round(((num(p.values.total) ?? 0) - (num(p.values.refundedAmount) ?? 0)) * 100) / 100;

export function RefundDialog({ payment, onClose, onDone }: Readonly<{ payment: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const left = leftToRefund(payment);
  const [requestId] = useState(newRequestId);
  const form = useSchemaForm(paymentRefundSchema(left), {
    defaultValues: { amount: String(left), note: '', mode: 'to-source', kind: 'order', cancelled: String(left) },
    onSubmit: async (values) => {
      await refundPayment(org.slug, payment.id, { ...values, requestId });
      onDone();
    },
  });
  const { setValue } = form;
  const cancelling = form.watch('kind') === 'cancellation';
  const worth = useDebounced(Number(form.watch('cancelled')) || 0, 300);
  const plan = useApi<CancellationPlan>(cancelling ? cancellationPlanPath(org.slug, payment.id, worth) : null);
  const back = plan.data?.breakdown.back;
  useEffect(() => {
    if (cancelling && back !== undefined) setValue('amount', String(back));
  }, [cancelling, back, setValue]);
  return (
    <FormDialog form={form} title={`Refund ${str(payment.values.reference)}`} description={`${formatMoney(left)} is left to refund.`} submitLabel="Refund" danger onClose={onClose}>
      {cancelling && (
        <>
          <FormMoney name="cancelled" label="Worth of what is cancelled" />
          <Loaded from={plan}>{(p) => <RefundParts parts={p.breakdown} />}</Loaded>
        </>
      )}
      <FormMoney name="amount" label="Amount" />
      <Two>
        <FormSelect name="kind" label="For" options={REASONS} />
        <FormSelect name="mode" label="Back to" options={WAYS} />
      </Two>
      <FormText name="note" label="Reason" multiline minRows={2} />
    </FormDialog>
  );
}
