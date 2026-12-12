/**
 * Failed payments: money a customer says left their account although the payment failed. Finance reviews each case
 * (a rejection, or a case with nothing to refund, needs a note the customer reads), then refunds the approved ones.
 */
import { check, formatMoney, FormDialog, SectionHeader, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { num, refundFailed, reviewFailed, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { failedReviewSchema, refundNoteSchema } from './schemas.ts';

const COLUMNS: Column[] = [
  { label: 'Customer', value: (r) => str(r.values.customer) },
  { label: 'Error', value: (r) => str(r.values.error) || '—' },
  { label: 'Bank says', value: (r) => str(r.values.verification) },
  { label: 'Refundable', value: (r) => (str(r.values.mode) === 'not-refundable' ? 'No' : 'Yes') },
  { label: 'Amount', value: (r) => formatMoney(num(r.values.amount)), align: 'right' },
];

export function FailedPayments({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [acting, setActing] = useState<{ record: PortalRecord; kind: 'review' | 'refund' } | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Payment claims to review and refund." />
      {!manager && <ReadOnlyNote />}
      <Queue title="To review" module="failed-payments" status="open" columns={COLUMNS} empty="No failed payment is waiting." tick={tick}
        action={(record) => manager && <Button size="small" onClick={() => setActing({ record, kind: 'review' })}>Review</Button>} />
      <Queue title="Approved, to refund" module="failed-payments" status="approved" columns={COLUMNS} empty="Nothing approved is waiting for a refund." tick={tick}
        action={(record) => manager && <Button size="small" onClick={() => setActing({ record, kind: 'refund' })}>Refund</Button>} />
      <Log module="failed-payments" title="All failed payments" />
      {acting && (
        <FailedDialog
          record={acting.record}
          kind={acting.kind}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            setTick((t) => t + 1);
          }}
        />
      )}
    </Stack>
  );
}

export function FailedDialog({ record, kind, onClose, onDone }: Readonly<{ record: PortalRecord; kind: 'review' | 'refund'; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const refundable = str(record.values.mode) !== 'not-refundable';
  const [draft, setDraft] = useState({ decision: 'approved' as 'approved' | 'rejected', note: '', reference: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const review = kind === 'review';
  return (
    <FormDialog
      title={review ? `Review the claim of ${str(record.values.customer)}` : `Refund ${str(record.values.customer)}`}
      description={formatMoney(num(record.values.amount))}
      submitLabel={review ? (draft.decision === 'approved' ? 'Approve' : 'Reject') : 'Mark refunded'}
      danger={review && draft.decision === 'rejected'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = review ? check(failedReviewSchema(refundable), draft) : check(refundNoteSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        if (review) await reviewFailed(org.slug, record.id, { decision: draft.decision, note: draft.note.trim() });
        else await refundFailed(org.slug, record.id, { reference: draft.reference.trim(), note: draft.note.trim() });
        onDone();
      }}
    >
      {review && (
        <TextField select label="Decision" value={draft.decision} onChange={(e) => setDraft((d) => ({ ...d, decision: e.target.value as 'approved' | 'rejected' }))} size="small" fullWidth
          helperText={refundable ? undefined : 'Not refundable: approving closes the case.'}>
          <MenuItem value="approved">Approve</MenuItem>
          <MenuItem value="rejected">Reject</MenuItem>
        </TextField>
      )}
      {!review && <TextField label="Refund reference" value={draft.reference} onChange={(e) => setDraft((d) => ({ ...d, reference: e.target.value }))} size="small" fullWidth />}
      <TextField label={review ? 'Note to the customer' : 'Reason'} value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} error={Boolean(errors.note)} helperText={errors.note} multiline minRows={2} size="small" fullWidth />
    </FormDialog>
  );
}
