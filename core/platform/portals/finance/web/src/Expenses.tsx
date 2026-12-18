/**
 * Employee expenses: claims employees send from the Employee portal. Finance approves or rejects each (a rejection
 * says why), then records the payment. The decision goes back to the employee's claim.
 */
import { check, dates, formatDate, formatMoney, FormDialog, SectionHeader, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { num, payExpense, reviewExpense, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { requiredNote } from './schemas.ts';

const COLUMNS: Column[] = [
  { label: 'Date', value: (r) => formatDate(str(r.values.date)) },
  { label: 'Employee', value: (r) => str(r.values.submittedBy) || '—' },
  { label: 'What for', value: (r) => str(r.values.description) },
  { label: 'Category', value: (r) => str(r.values.category) },
  { label: 'Receipt', value: (r) => (str(r.values.receipt) ? <Link href={str(r.values.receipt)} target="_blank" rel="noreferrer">Open</Link> : 'Missing') },
  { label: 'Amount', value: (r) => formatMoney(num(r.values.amount)), align: 'right' },
];

export function Expenses({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [acting, setActing] = useState<{ claim: PortalRecord; kind: 'review' | 'pay' } | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Expense claims from employees, to approve and pay." />
      {!manager && <ReadOnlyNote />}
      <Queue title="To review" module="expenses" status="submitted" columns={COLUMNS} empty="No claim is waiting for review." tick={tick}
        action={(claim) => manager && <Button size="small" onClick={() => setActing({ claim, kind: 'review' })}>Review</Button>} />
      <Queue title="Approved, to pay" module="expenses" status="approved" columns={COLUMNS} empty="No approved claim is waiting to be paid." tick={tick}
        action={(claim) => manager && <Button size="small" onClick={() => setActing({ claim, kind: 'pay' })}>Mark paid</Button>} />
      <Log module="expenses" title="All expense claims" />
      {acting && (
        <ClaimDialog
          claim={acting.claim}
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

export function ClaimDialog({ claim, kind, onClose, onDone }: Readonly<{ claim: PortalRecord; kind: 'review' | 'pay'; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ decision: 'approved', note: '', paidOn: dates.todayKey(), reference: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const review = kind === 'review';
  return (
    <FormDialog
      title={review ? 'Review expense claim' : 'Record payment'}
      description={`${str(claim.values.description)} · ${formatMoney(num(claim.values.amount))}`}
      submitLabel={review ? (draft.decision === 'approved' ? 'Approve' : 'Reject') : 'Mark paid'}
      danger={review && draft.decision === 'rejected'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        if (review) {
          if (draft.decision === 'rejected') {
            const checked = check(requiredNote(1000, 'Say why: the employee reads this.'), draft);
            if (!checked.ok) return { fields: checked.errors };
          }
          await reviewExpense(org.slug, claim.id, { decision: draft.decision, note: draft.note.trim() });
        } else {
          if (!dates.isDay(draft.paidOn)) return { fields: { paidOn: 'Pick the day it was paid.' } };
          await payExpense(org.slug, claim.id, { paidOn: draft.paidOn, reference: draft.reference.trim() });
        }
        setErrors({});
        onDone();
      }}
    >
      {review ? (
        <>
          <TextField select label="Decision" value={draft.decision} onChange={(e) => setDraft((d) => ({ ...d, decision: e.target.value }))} size="small" fullWidth>
            <MenuItem value="approved">Approve</MenuItem>
            <MenuItem value="rejected">Reject</MenuItem>
          </TextField>
          <TextField label="Note to the employee" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} error={Boolean(errors.note)} helperText={errors.note} multiline minRows={2} size="small" fullWidth />
        </>
      ) : (
        <>
          <TextField label="Paid on" type="date" value={draft.paidOn} onChange={(e) => setDraft((d) => ({ ...d, paidOn: e.target.value }))} error={Boolean(errors.paidOn)} helperText={errors.paidOn} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="Payment reference" value={draft.reference} onChange={(e) => setDraft((d) => ({ ...d, reference: e.target.value }))} size="small" fullWidth />
        </>
      )}
    </FormDialog>
  );
}
