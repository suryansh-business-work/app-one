/**
 * Refunds: every one with its steps. Finance marks a refund sent, paid back or failed, sends a failed one again, or
 * drops it, which gives its amount back to the payment.
 */
import { DetailDrawer, formatMoney, FormDialog, KeyValues, ModuleDataTable, PanelSection, SectionHeader, StatusChip, usePortal, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import { jsonList, num, str } from './api.ts';
import { stepRefund, type Step } from './billing.ts';
import { ReadOnlyNote, Status, useManager } from './common.tsx';
import { Field } from './Field.tsx';
import { PaymentDrawer } from './PaymentDetail.tsx';
import { Trail } from './Trail.tsx';

type Outcome = 'processing' | 'refunded' | 'failed' | 'dropped';
const DONE: Record<string, string> = { asked: 'Asked for', processing: 'Sent', refunded: 'Paid back', failed: 'Failed', dropped: 'Dropped' };
const STEPS: Array<{ outcome: Outcome; label: string; from: string[]; note: boolean }> = [
  { outcome: 'processing', label: 'Mark as sent', from: ['requested'], note: false },
  { outcome: 'processing', label: 'Send again', from: ['failed'], note: false },
  { outcome: 'refunded', label: 'Mark as paid back', from: ['requested', 'processing'], note: false },
  { outcome: 'failed', label: 'Mark as failed', from: ['requested', 'processing'], note: true },
  { outcome: 'dropped', label: 'Drop', from: ['requested', 'failed'], note: true },
];

export const isFull = (r: PortalRecord): boolean => num(r.values.amount) !== null && num(r.values.amount) === num(r.values.orderTotal);

/** The kept steps as a trail. */
export const stepsOf = (r: PortalRecord): Step[] =>
  jsonList<{ at: string; by: string; action: string; note?: string }>(r.values.log).map((l) => ({ at: l.at, by: l.by, kind: 'refund', amount: null, what: [DONE[l.action] ?? l.action, l.note].filter(Boolean).join(': ') }));

export const withShare = (columns: DataColumn<PortalRecord>[]): DataColumn<PortalRecord>[] => {
  const share: DataColumn<PortalRecord> = { field: 'share', header: 'Part', sortable: false, filterable: false, value: (r) => (isFull(r) ? 'Full' : 'Partial'), render: (r) => <StatusChip label={isFull(r) ? 'Full' : 'Partial'} tone={isFull(r) ? 'neutral' : 'info'} /> };
  return columns.flatMap((c) => (c.field === 'amount' ? [c, share] : [c]));
};

export function Refunds({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const manager = useManager();
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [payment, setPayment] = useState<string | null>(null);
  const [step, setStep] = useState<(typeof STEPS)[number] | null>(null);
  const refetch = useRef<(() => void) | null>(null);
  const v = open?.values ?? {};
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Money going back to customers, step by step. Start a refund from its payment." />
      {!manager && <ReadOnlyNote />}
      <ModuleDataTable
        module={definition.modules.find((m) => m.id === 'refunds')!} tableId="finance.refunds" refetchRef={refetch} columns={withShare}
        rowLabel={(r) => str(r.values.reference)} onRowClick={setOpen} emptyText="No refund yet."
      />
      {open && (
        <DetailDrawer
          open onClose={() => setOpen(null)} title={str(v.reference)} subtitle={str(v.customer)} actions={<Status value={v.status} />}
          footer={(
            <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
              {manager && STEPS.filter((s) => s.from.includes(str(v.status))).map((s) => <Button key={s.label} size="small" color={s.outcome === 'dropped' ? 'error' : 'inherit'} onClick={() => setStep(s)}>{s.label}</Button>)}
              {str(v.payment) && <Button size="small" color="inherit" onClick={() => setPayment(str(v.payment))}>Open the payment</Button>}
            </Stack>
          )}
        >
          {str(v.error) && <Alert severity="error" sx={{ mb: 2 }}>{str(v.error)}</Alert>}
          <KeyValues items={[
            ['Amount', formatMoney(num(v.amount))], ['Of', formatMoney(num(v.orderTotal))], ['Part', isFull(open) ? 'Full' : 'Partial'], ['Times sent', num(v.attempts) ?? 0],
            ['Reason', str(v.reason)], ['Refund reference', str(v.gatewayRefundId)], ['Asked by', str(v.initiatedBy)], ['Customer email', str(v.customerEmail)],
          ]} />
          <PanelSection title="Steps"><Trail steps={stepsOf(open)} /></PanelSection>
        </DetailDrawer>
      )}
      {open && step && <StepDialog refund={open} step={step} onClose={() => setStep(null)} onDone={(r) => { setOpen(r); setStep(null); refetch.current!(); }} />}
      {payment && <PaymentDrawer id={payment} onClose={() => setPayment(null)} onChange={() => refetch.current!()} />}
    </Stack>
  );
}

function StepDialog({ refund, step, onClose, onDone }: Readonly<{ refund: PortalRecord; step: (typeof STEPS)[number]; onClose: () => void; onDone: (r: PortalRecord) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ reference: str(refund.values.gatewayRefundId), note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`${step.label}: ${str(refund.values.reference)}`}
      description={step.outcome === 'dropped' ? 'It will not be paid, and its amount can be refunded again on the payment.' : 'This writes down what happened. The money itself moves at your bank or gateway.'}
      submitLabel={step.label} danger={step.outcome === 'dropped'} onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => { onDone((await stepRefund(org.slug, refund.id, { outcome: step.outcome, ...draft })).record); }}
    >
      {!step.note && <Field label="Reference" value={draft.reference} onChange={(reference) => setDraft((d) => ({ ...d, reference }))} error={errors.reference} help="The bank's or gateway's number, when there is one." />}
      <Field label={step.note ? 'What went wrong' : 'Note'} rows={2} value={draft.note} onChange={(note) => setDraft((d) => ({ ...d, note }))} error={errors.note} />
    </FormDialog>
  );
}
