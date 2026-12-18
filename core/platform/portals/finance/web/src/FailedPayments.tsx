/**
 * Failed payments: money a customer says left their account although the payment failed. Finance reviews each case
 * (a rejection, or a case with nothing to refund, needs a note the customer reads), then refunds the approved ones.
 * A case opens with the customer, the payment it is about, the proof the customer sent and what was decided.
 */
import { check, DetailDrawer, fileUrl, formatMoney, FormDialog, KeyValues, PanelSection, SectionHeader, usePortal, type FileValue, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { num, refundFailed, reviewFailed, str } from './api.ts';
import type { Step } from './billing.ts';
import { Empty, Log, Queue, ReadOnlyNote, Status, useManager, type Column } from './common.tsx';
import { PaymentDrawer } from './PaymentDetail.tsx';
import { failedReviewSchema, refundNoteSchema } from './schemas.ts';
import { Trail } from './Trail.tsx';

const COLUMNS: Column[] = [
  { label: 'Customer', value: (r) => str(r.values.customer) },
  { label: 'Error', value: (r) => str(r.values.error) || '—' },
  { label: 'Bank says', value: (r) => str(r.values.verification) },
  { label: 'Refundable', value: (r) => (str(r.values.mode) === 'not-refundable' ? 'No' : 'Yes') },
  { label: 'Amount', value: (r) => formatMoney(num(r.values.amount)), align: 'right' },
];

const CHECKS: Record<string, string> = { pending: 'Not checked', captured: 'Money captured', 'not-captured': 'Not captured', 'reversed-by-bank': 'Reversed by the bank' };

/** What happened to a case, oldest first, from what the case itself keeps. */
export function storyOf(r: PortalRecord): Step[] {
  const v = r.values;
  const step = (at: string, what: string, by: string): Step => ({ at, what, by, kind: 'case', amount: null });
  const decided = { approved: 'Approved', rejected: 'Rejected', refunded: 'Approved', closed: 'Closed' }[str(v.status)];
  return [
    step(r.createdAt, 'Claim received', r.createdBy),
    ...(decided && str(v.decidedAt) ? [step(str(v.decidedAt), [decided, str(v.decisionNote)].filter(Boolean).join(': '), str(v.decidedBy))] : []),
    ...(str(v.status) === 'refunded' ? [step(str(v.statusAt) || r.updatedAt, `Refunded ${str(v.refundReference)}`.trim(), '')] : []),
  ];
}

export function FailedPayments({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [acting, setActing] = useState<{ record: PortalRecord; kind: 'review' | 'refund' } | null>(null);
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [tick, setTick] = useState(0);
  const actions = (record: PortalRecord, kind: 'review' | 'refund') => (
    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
      <Button size="small" color="inherit" onClick={() => setOpen(record)}>Details</Button>
      {manager && <Button size="small" onClick={() => setActing({ record, kind })}>{kind === 'review' ? 'Review' : 'Refund'}</Button>}
    </Stack>
  );
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Payment claims to review and refund." />
      {!manager && <ReadOnlyNote />}
      <Queue title="To review" module="failed-payments" status="open" columns={COLUMNS} empty="No failed payment is waiting." tick={tick}
        action={(record) => actions(record, 'review')} />
      <Queue title="Approved, to refund" module="failed-payments" status="approved" columns={COLUMNS} empty="Nothing approved is waiting for a refund." tick={tick}
        action={(record) => actions(record, 'refund')} />
      <Log module="failed-payments" title="All failed payments" />
      {open && <CaseDrawer record={open} manager={manager} onClose={() => setOpen(null)} onAct={(kind) => setActing({ record: open, kind })} onChange={() => setTick((t) => t + 1)} />}
      {acting && (
        <FailedDialog
          record={acting.record}
          kind={acting.kind}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            setOpen(null);
            setTick((t) => t + 1);
          }}
        />
      )}
    </Stack>
  );
}

function CaseDrawer({ record: r, manager, onClose, onAct, onChange }: Readonly<{ record: PortalRecord; manager: boolean; onClose: () => void; onAct: (kind: 'review' | 'refund') => void; onChange: () => void }>) {
  const { org } = usePortal();
  const [payment, setPayment] = useState(false);
  const v = r.values;
  const proof = Array.isArray(v.evidence) ? (v.evidence as FileValue[]) : [];
  const next = str(v.status) === 'open' ? 'review' : 'refund';
  return (
    <DetailDrawer
      open onClose={onClose} title={str(v.customer)} subtitle={formatMoney(num(v.amount))} actions={<Status value={v.status} />}
      footer={(
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
          {manager && <Button size="small" variant="contained" color="inherit" onClick={() => onAct(next)}>{next === 'review' ? 'Review' : 'Refund'}</Button>}
          {str(v.payment) && <Button size="small" color="inherit" onClick={() => setPayment(true)}>Open the payment</Button>}
        </Stack>
      )}
    >
      <KeyValues items={[
        ['Email', str(v.customerEmail)], ['Ticket', str(v.ticketNo)], ['Gateway error', str(v.error)], ['Attempts', num(v.attempts)], ['Bank says', CHECKS[str(v.verification)] ?? 'Not checked'],
        ['Refundable', str(v.mode) === 'not-refundable' ? 'No' : 'Yes'], ['Refund reference', str(v.refundReference)],
      ]} />
      <PanelSection title="Proof from the customer">
        {proof.length === 0 ? <Empty>The customer sent no file.</Empty> : proof.map((f) => <Link key={f.id} sx={{ display: 'block' }} href={fileUrl(org.slug, f.id)} target="_blank" rel="noreferrer">{f.name}</Link>)}
      </PanelSection>
      <PanelSection title="What happened"><Trail steps={storyOf(r)} /></PanelSection>
      {payment && <PaymentDrawer id={str(v.payment)} onClose={() => setPayment(false)} onChange={onChange} />}
    </DetailDrawer>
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
