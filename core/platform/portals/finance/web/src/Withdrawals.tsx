/**
 * Withdrawals: payees take out what they have earned. Finance approves, approves part or rejects each request (an
 * unverified account needs an acknowledgement), then records what the bank did; one the bank sent back can be sent
 * again. Every step lands in the request's log. The minimum a payee may withdraw is set here too.
 */
import { check, formatDateTime, formatMoney, FormDialog, SectionHeader, usePortal, moneyLabel, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { decideWithdrawal, jsonList, num, settleWithdrawal, str } from './api.ts';
import { Empty, Log, PaysTo, Queue, ReadOnlyNote, Status, useManager, type Column } from './common.tsx';
import { DueCard } from './DueCard.tsx';
import { FailedList } from './FailedList.tsx';
import { PaidList } from './PaidList.tsx';
import { minimumsSchema, withdrawalSchema } from './schemas.ts';
import { SettingsForm, type SettingField } from './SettingsForm.tsx';

const MINIMUMS: SettingField[] = [
  { key: 'minWithdrawalPartner', label: 'Partners ({currency})', kind: 'number' },
  { key: 'minWithdrawalSupplier', label: 'Suppliers ({currency})', kind: 'number' },
  { key: 'minWithdrawalAffiliate', label: 'Affiliates ({currency})', kind: 'number' },
  { key: 'minWithdrawalContractor', label: 'Contractors ({currency})', kind: 'number' },
];

export const accountText = (r: PortalRecord): string =>
  str(r.values.method) === 'upi' ? str(r.values.upiId) : `${str(r.values.accountHolder)} ••••${str(r.values.accountNumber).slice(-4)} ${str(r.values.ifsc)}`;

const COLUMNS: Column[] = [
  { label: 'Payee', value: (r) => str(r.values.payee) },
  { label: 'Type', value: (r) => str(r.values.payeeType) },
  { label: 'Account', value: (r) => `${accountText(r)}${r.values.accountVerified === true ? '' : ' (not verified)'}` },
  { label: 'Asked for', value: (r) => formatMoney(num(r.values.amountRequested)), align: 'right' },
];

type LogLine = { at: string; by: string; action: string; note: string | null };

export function Withdrawals({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [deciding, setDeciding] = useState<PortalRecord | null>(null);
  const [settling, setSettling] = useState<PortalRecord | null>(null);
  const [logOf, setLogOf] = useState<PortalRecord | null>(null);
  const [tick, setTick] = useState(0);
  const done = () => {
    setDeciding(null);
    setSettling(null);
    setTick((t) => t + 1);
  };
  const approvedColumns: Column[] = [...COLUMNS.slice(0, 3), { label: 'Approved', value: (r) => formatMoney(num(r.values.approvedAmount)), align: 'right' }, { label: 'Status', value: (r) => <Status value={r.values.status} /> }];
  const settleAction = (r: PortalRecord) => (
    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
      <Button size="small" onClick={() => setLogOf(r)}>Log</Button>
      {manager && <Button size="small" onClick={() => setSettling(r)}>Record payout</Button>}
    </Stack>
  );
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Requests to withdraw earnings, their decisions and payouts, and the minimum per payee type." />
      {!manager && <ReadOnlyNote />}
      <DueCard tick={tick} />
      <Queue title="Waiting for a decision" module="withdrawals" status="pending" columns={COLUMNS} empty="No withdrawal is waiting." tick={tick}
        action={(r) => manager && <Button size="small" onClick={() => setDeciding(r)}>Decide</Button>} />
      <Queue title="Approved, to pay" module="withdrawals" status="approved" columns={approvedColumns} empty="Nothing approved is waiting to be paid." tick={tick} action={settleAction} />
      <Queue title="Approved in part, to pay" module="withdrawals" status="partially-approved" columns={approvedColumns} empty="Nothing approved in part is waiting." tick={tick} action={settleAction} />
      <Queue title="At the bank" module="withdrawals" status="processing" columns={approvedColumns} empty="No payout is at the bank." tick={tick} action={settleAction} />
      <FailedList module="withdrawals" tick={tick} retryLabel="Send again" retry={(r) => settleWithdrawal(org.slug, r.id, { outcome: 'processing', reference: '', note: '' })} onDone={done} />
      <SettingsForm title="Minimum withdrawal" fields={MINIMUMS} schema={minimumsSchema} />
      <PaidList module="withdrawals" tick={tick} />
      <Log module="withdrawals" title="All withdrawals" />
      {deciding && <DecideDialog withdrawal={deciding} onClose={() => setDeciding(null)} onDone={done} />}
      {settling && <SettleDialog withdrawal={settling} onClose={() => setSettling(null)} onDone={done} />}
      {logOf && (
        <Dialog open onClose={() => setLogOf(null)} fullWidth maxWidth="sm">
          <DialogTitle>Log for {str(logOf.values.payee)}</DialogTitle>
          <DialogContent>
            {jsonList<LogLine>(logOf.values.log).length === 0 ? <Empty>Nothing has happened yet.</Empty> : (
              <List dense>
                {jsonList<LogLine>(logOf.values.log).map((l) => (
                  <ListItem key={`${l.at}-${l.action}`} disableGutters>
                    <ListItemText primary={`${l.action} by ${l.by}`} secondary={`${formatDateTime(l.at)}${l.note ? ` · ${l.note}` : ''}`} />
                  </ListItem>
                ))}
              </List>
            )}
          </DialogContent>
          <DialogActions><Button onClick={() => setLogOf(null)}>Close</Button></DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}

export function DecideDialog({ withdrawal, onClose, onDone }: Readonly<{ withdrawal: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const requested = num(withdrawal.values.amountRequested) ?? 0;
  const verified = withdrawal.values.accountVerified === true;
  const [draft, setDraft] = useState({ decision: 'approve' as 'approve' | 'partial' | 'reject', approvedAmount: '', reason: '', acknowledgeUnverifiedAccount: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Withdrawal by ${str(withdrawal.values.payee)}`}
      description={`${formatMoney(requested)} to ${accountText(withdrawal)}.`}
      submitLabel={{ approve: 'Approve', partial: 'Approve part', reject: 'Reject' }[draft.decision]}
      danger={draft.decision === 'reject'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(withdrawalSchema, { ...draft, requested, verified });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await decideWithdrawal(org.slug, withdrawal.id, { decision: draft.decision, approvedAmount: draft.approvedAmount.trim(), reason: draft.reason.trim(), acknowledgeUnverifiedAccount: draft.acknowledgeUnverifiedAccount });
        onDone();
      }}
    >
      {!verified && <Alert severity="warning">This account is not verified.</Alert>}
      <PaysTo record={withdrawal} module="withdrawals" />
      <TextField select label="Decision" value={draft.decision} onChange={(e) => setDraft((d) => ({ ...d, decision: e.target.value as typeof d.decision }))} size="small" fullWidth>
        <MenuItem value="approve">Approve in full</MenuItem>
        <MenuItem value="partial">Approve part</MenuItem>
        <MenuItem value="reject">Reject</MenuItem>
      </TextField>
      {draft.decision === 'partial' && (
        <TextField label={moneyLabel('Amount to approve ({currency})')} value={draft.approvedAmount} onChange={(e) => setDraft((d) => ({ ...d, approvedAmount: e.target.value }))} error={Boolean(errors.approvedAmount)} helperText={errors.approvedAmount} size="small" fullWidth />
      )}
      <TextField label="Reason" value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} error={Boolean(errors.reason)} helperText={errors.reason ?? 'The payee reads this.'} multiline minRows={2} size="small" fullWidth />
      {!verified && draft.decision !== 'reject' && (
        <>
          <FormControlLabel
            control={<Checkbox checked={draft.acknowledgeUnverifiedAccount} onChange={(e) => setDraft((d) => ({ ...d, acknowledgeUnverifiedAccount: e.target.checked }))} />}
            label="I checked this account with the payee"
          />
          {errors.acknowledgeUnverifiedAccount && <FormHelperText error>{errors.acknowledgeUnverifiedAccount}</FormHelperText>}
        </>
      )}
    </FormDialog>
  );
}

function SettleDialog({ withdrawal, onClose, onDone }: Readonly<{ withdrawal: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ outcome: 'paid', reference: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Payout to ${str(withdrawal.values.payee)}`}
      description={`${formatMoney(num(withdrawal.values.approvedAmount))} to ${accountText(withdrawal)}.`}
      submitLabel="Record"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        if (draft.outcome === 'paid' && !draft.reference.trim()) return { fields: { reference: 'Enter the bank reference (UTR).' } as Record<string, string> };
        if (draft.outcome === 'failed' && !draft.note.trim()) return { fields: { note: 'Say why the payout failed.' } as Record<string, string> };
        await settleWithdrawal(org.slug, withdrawal.id, draft);
        onDone();
      }}
    >
      <PaysTo record={withdrawal} module="withdrawals" />
      <TextField select label="Outcome" value={draft.outcome} onChange={(e) => setDraft((d) => ({ ...d, outcome: e.target.value }))} size="small" fullWidth>
        <MenuItem value="processing">Sent to the bank</MenuItem>
        <MenuItem value="paid">Paid</MenuItem>
        <MenuItem value="failed">Failed</MenuItem>
      </TextField>
      {draft.outcome === 'paid' && <TextField label="Bank reference (UTR)" value={draft.reference} onChange={(e) => setDraft((d) => ({ ...d, reference: e.target.value }))} error={Boolean(errors.reference)} helperText={errors.reference} size="small" fullWidth />}
      {draft.outcome === 'failed' && <TextField label="Why it failed" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} error={Boolean(errors.note)} helperText={errors.note} multiline minRows={2} size="small" fullWidth />}
    </FormDialog>
  );
}
