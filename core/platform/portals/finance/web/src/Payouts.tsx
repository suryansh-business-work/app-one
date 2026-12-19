/**
 * Payment releases: what partners, suppliers and others ask to be paid for a period. Finance approves in full or in
 * part, or rejects; paying out more than was collected needs a note on who funds the gap. Approved releases are then
 * marked paid with the bank reference; one the bank sent back can be paid again. The payout schedule sits alongside
 * and gives each approved release the day it is due. Several payees can be asked for in one request, which has its own page.
 */
import { check, formatDate, formatMoney, FormDialog, SectionHeader, usePortal, moneyLabel, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { num, payRelease, reviewRelease, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { DueCard } from './DueCard.tsx';
import { FailedList } from './FailedList.tsx';
import { PaidList } from './PaidList.tsx';
import { AskDialog, ReleaseDrawer } from './ReleaseRequest.tsx';
import { releaseSchema, scheduleSchema } from './schemas.ts';
import { SettingsForm, type SettingField } from './SettingsForm.tsx';

const MODES = [{ value: 'immediate', label: 'As soon as approved' }, { value: 'weekly', label: 'Weekly' }, { value: 'month-end', label: 'At month end' }];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d, i) => ({ value: d, label: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i]! }));
const SCHEDULE: SettingField[] = [
  { key: 'partnerPayoutMode', label: 'Partner payouts', kind: 'select', options: MODES },
  { key: 'supplierPayoutMode', label: 'Supplier payouts', kind: 'select', options: MODES },
  { key: 'payoutDay', label: 'Payout day (weekly)', kind: 'select', options: DAYS },
  { key: 'payoutTime', label: 'Payout time', kind: 'text', help: '24-hour HH:MM.' },
];

const COLUMNS: Column[] = [
  { label: 'Payee', value: (r) => <>{str(r.values.payee)}{str(r.values.requestTitle) && <Typography variant="caption" color="text.secondary" component="div">{str(r.values.requestTitle)}</Typography>}</> },
  { label: 'Period', value: (r) => [formatDate(str(r.values.periodStart)), formatDate(str(r.values.periodEnd))].filter((x) => x && x !== '—').join(' – ') || '—' },
  { label: 'Collected', value: (r) => formatMoney(num(r.values.collected)), align: 'right' },
  { label: 'Asked for', value: (r) => formatMoney(num(r.values.amountRequested)), align: 'right' },
];

export function Payouts({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [reviewing, setReviewing] = useState<PortalRecord | null>(null);
  const [paying, setPaying] = useState<PortalRecord | null>(null);
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const details = (r: PortalRecord, act: string, start: (r: PortalRecord) => void) => (
    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
      <Button size="small" color="inherit" onClick={() => setOpen(r.id)}>Details</Button>
      {manager && <Button size="small" onClick={() => start(r)}>{act}</Button>}
    </Stack>
  );
  const done = () => {
    setReviewing(null);
    setPaying(null);
    setTick((t) => t + 1);
  };
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Release requests from partners, suppliers and contractors, and when payouts go out." actions={<Button variant="contained" color="inherit" onClick={() => setAsking(true)}>Ask for releases</Button>} />
      {!manager && <ReadOnlyNote />}
      <DueCard tick={tick} />
      <Queue
        title="Waiting for review"
        module="payouts"
        status="pending"
        columns={COLUMNS}
        empty="No release is waiting for review."
        tick={tick}
        action={(r) => details(r, 'Review', setReviewing)}
      />
      <Queue
        title="Approved, to pay"
        module="payouts"
        status="approved"
        columns={[...COLUMNS.slice(0, 1), { label: 'Pay on', value: (r) => formatDate(str(r.values.dueOn)) }, { label: 'Approved', value: (r) => formatMoney(num(r.values.approvedAmount)), align: 'right' }]}
        empty="Nothing approved is waiting to be paid."
        tick={tick}
        action={(r) => details(r, 'Record payout', setPaying)}
      />
      <FailedList module="payouts" tick={tick} retryLabel="Pay again" retry={(r) => payRelease(org.slug, r.id, { outcome: 'retry', reference: '', note: '' })} onDone={done} />
      <SettingsForm title="Payout schedule" fields={SCHEDULE} schema={scheduleSchema} />
      <PaidList module="payouts" tick={tick} />
      <Log module="payouts" title="All payment releases" />
      {asking && <AskDialog onClose={() => setAsking(false)} onDone={(request) => { setAsking(false); setOpen(request); done(); }} />}
      {open && <ReleaseDrawer key={open} id={open} onClose={() => setOpen(null)} onChange={done} />}
      {reviewing && <ReviewDialog release={reviewing} onClose={() => setReviewing(null)} onDone={done} />}
      {paying && <PaidDialog release={paying} onClose={() => setPaying(null)} onDone={done} />}
    </Stack>
  );
}

export function ReviewDialog({ release, onClose, onDone }: Readonly<{ release: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const requested = num(release.values.amountRequested) ?? 0;
  const collected = num(release.values.collected);
  const [draft, setDraft] = useState({ status: 'approved', approvalType: 'full', approvedAmount: '', approvalReason: '', fundingNote: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const amount = draft.status === 'approved' && draft.approvalType === 'partial' ? Number(draft.approvedAmount) || 0 : requested;
  const shortfall = draft.status === 'approved' && collected !== null ? Math.max(0, amount - collected) : 0;

  return (
    <FormDialog
      title={`Review release for ${str(release.values.payee)}`}
      description={`Asked for ${formatMoney(requested)}${collected === null ? '' : `, collected ${formatMoney(collected)}`}.`}
      submitLabel={draft.status === 'approved' ? 'Approve' : 'Reject'}
      danger={draft.status === 'rejected'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(releaseSchema, { ...draft, requested, collected });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await reviewRelease(org.slug, release.id, {
          status: draft.status,
          approvalType: draft.approvalType,
          approvedAmount: draft.approvalType === 'partial' ? Number(draft.approvedAmount) : null,
          approvalReason: draft.approvalReason.trim(),
          fundingNote: draft.fundingNote.trim(),
        });
        onDone();
      }}
    >
      <TextField select label="Decision" value={draft.status} onChange={set('status')} size="small" fullWidth>
        <MenuItem value="approved">Approve</MenuItem>
        <MenuItem value="rejected">Reject</MenuItem>
      </TextField>
      {draft.status === 'approved' && (
        <TextField select label="Release" value={draft.approvalType} onChange={set('approvalType')} size="small" fullWidth>
          <MenuItem value="full">In full</MenuItem>
          <MenuItem value="partial">In part</MenuItem>
        </TextField>
      )}
      {draft.status === 'approved' && draft.approvalType === 'partial' && (
        <TextField label={moneyLabel('Amount to release ({currency})')} type="number" value={draft.approvedAmount} onChange={set('approvedAmount')} error={Boolean(errors.approvedAmount)} helperText={errors.approvedAmount} size="small" fullWidth />
      )}
      <TextField label="Reason" value={draft.approvalReason} onChange={set('approvalReason')} error={Boolean(errors.approvalReason)} helperText={errors.approvalReason ?? 'Required to reject or release in part.'} multiline minRows={2} size="small" fullWidth />
      {shortfall > 0 && (
        <>
          <Alert severity="warning">This pays {formatMoney(shortfall)} more than was collected.</Alert>
          <TextField label="Who funds the shortfall" value={draft.fundingNote} onChange={set('fundingNote')} error={Boolean(errors.fundingNote)} helperText={errors.fundingNote} multiline minRows={2} size="small" fullWidth />
        </>
      )}
    </FormDialog>
  );
}

function PaidDialog({ release, onClose, onDone }: Readonly<{ release: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ outcome: 'paid', reference: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Payout to ${str(release.values.payee)}`}
      description={`Approved: ${formatMoney(num(release.values.approvedAmount))}.`}
      submitLabel="Record"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        if (draft.outcome === 'paid' && !draft.reference.trim()) return { fields: { reference: 'Enter the bank reference.' } };
        await payRelease(org.slug, release.id, draft);
        onDone();
      }}
    >
      <TextField select label="Outcome" value={draft.outcome} onChange={(e) => setDraft((d) => ({ ...d, outcome: e.target.value }))} size="small" fullWidth>
        <MenuItem value="paid">Paid</MenuItem>
        <MenuItem value="failed">Failed</MenuItem>
      </TextField>
      {draft.outcome === 'paid'
        ? <TextField label="Bank reference" value={draft.reference} onChange={(e) => setDraft((d) => ({ ...d, reference: e.target.value }))} error={Boolean(errors.reference)} helperText={errors.reference} size="small" fullWidth />
        : <TextField label="What went wrong" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} multiline minRows={2} size="small" fullWidth />}
    </FormDialog>
  );
}
