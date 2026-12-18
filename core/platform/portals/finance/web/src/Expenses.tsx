/**
 * Employee expenses: claims employees send from the Employee portal. Finance approves or rejects each (a rejection
 * says why), then records the payment. The decision goes back to the employee's claim. Cards say what waits and what
 * was paid this month; a claim opens with everything on it.
 */
import { check, dates, DetailDrawer, formatDate, formatDateTime, formatMoney, FormDialog, KeyValues, SectionHeader, Stat, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { claimTotalsPath, num, payExpense, reviewExpense, str, type ClaimTotals } from './api.ts';
import { Log, Problem, Queue, ReadOnlyNote, Status, useManager, type Column } from './common.tsx';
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
  const { org } = usePortal();
  const manager = useManager();
  const totals = useApi<ClaimTotals>(claimTotalsPath(org.slug));
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [acting, setActing] = useState<{ claim: PortalRecord; kind: 'review' | 'pay' } | null>(null);
  const [tick, setTick] = useState(0);
  const stat = (label: string, key: keyof ClaimTotals) => {
    const t = totals.data?.[key];
    return <Stat label={label} value={t ? formatMoney(t.total) : '—'} hint={t && `${t.count} ${t.count === 1 ? 'claim' : 'claims'}`} />;
  };
  const actions = (claim: PortalRecord, kind: 'review' | 'pay') => (
    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
      <Button size="small" color="inherit" onClick={() => setOpen(claim)}>Details</Button>
      {manager && <Button size="small" onClick={() => setActing({ claim, kind })}>{kind === 'review' ? 'Review' : 'Mark paid'}</Button>}
    </Stack>
  );
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Expense claims from employees, to approve and pay." />
      {!manager && <ReadOnlyNote />}
      {totals.error ? <Problem error={totals.error} retry={totals.reload} /> : (
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
          {stat('Waiting for review', 'submitted')}
          {stat('Approved, not paid', 'approved')}
          {stat('Paid this month', 'paidThisMonth')}
          {stat('Rejected', 'rejected')}
        </Box>
      )}
      <Queue title="To review" module="expenses" status="submitted" columns={COLUMNS} empty="No claim is waiting for review." tick={tick}
        action={(claim) => actions(claim, 'review')} />
      <Queue title="Approved, to pay" module="expenses" status="approved" columns={COLUMNS} empty="No approved claim is waiting to be paid." tick={tick}
        action={(claim) => actions(claim, 'pay')} />
      <Log module="expenses" title="All expense claims" />
      {open && <ClaimDrawer claim={open} onClose={() => setOpen(null)} />}
      {acting && (
        <ClaimDialog
          claim={acting.claim}
          kind={acting.kind}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            setTick((t) => t + 1);
            totals.reload();
          }}
        />
      )}
    </Stack>
  );
}

function ClaimDrawer({ claim, onClose }: Readonly<{ claim: PortalRecord; onClose: () => void }>) {
  const v = claim.values;
  return (
    <DetailDrawer open onClose={onClose} title={str(v.description)} subtitle={str(v.submittedBy)} actions={<Status value={v.status} />}>
      <KeyValues items={[
        ['Amount', formatMoney(num(v.amount))], ['Spent on', formatDate(str(v.date))], ['Category', str(v.category)], ['Vendor', str(v.vendor)],
        ['Receipt', str(v.receipt) && <Link href={str(v.receipt)} target="_blank" rel="noreferrer">Open the receipt</Link>], ['Sent', formatDateTime(claim.createdAt)],
        ['Reviewed by', str(v.reviewedBy)], ['Reviewed', str(v.reviewedAt) && formatDateTime(str(v.reviewedAt))], ['Note to the employee', str(v.reviewNote)],
        ['Notes', str(v.notes)],
      ]} />
    </DetailDrawer>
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
