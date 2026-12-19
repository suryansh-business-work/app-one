/**
 * Send money: pay someone directly (a salary correction, a refund, a reimbursement). The money goes to a verified
 * account, or to one typed in here twice that Finance confirms they checked. A form sent twice (a double click, a
 * retry) makes one transfer, and a last question says what goes where. Every transfer is logged; Finance records what the bank did with it and
 * sends a failed one again.
 */
import { check, formatMoney, FormDialog, SectionHeader, useApi, useConfirm, usePortal, moneyLabel, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { newRequestId } from './billing.ts';
import { accountsPath, num, sendMoney, settleTransfer, str, type Account } from './api.ts';
import { Log, PaysTo, Queue, ReadOnlyNote, Status, useManager, type Column } from './common.tsx';
import { FailedList } from './FailedList.tsx';
import { METHODS, methodsFor } from './methods.ts';
import { PaidList } from './PaidList.tsx';
import { ReferencePicker } from './ReferencePicker.tsx';
import { TRANSFER_CATEGORIES, transferSchema } from './schemas.ts';

const COLUMNS: Column[] = [
  { label: 'Recipient', value: (r) => str(r.values.recipient) },
  { label: 'Category', value: (r) => str(r.values.category) },
  { label: 'Reason', value: (r) => str(r.values.reason) },
  { label: 'Amount', value: (r) => formatMoney(num(r.values.amount)), align: 'right' },
  { label: 'Status', value: (r) => <Status value={r.values.status} /> },
];

export function SendMoney({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [sending, setSending] = useState(false);
  const [settling, setSettling] = useState<PortalRecord | null>(null);
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const action = (r: PortalRecord) => manager && <Button size="small" onClick={() => setSettling(r)}>Record outcome</Button>;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Pay someone directly, to a verified account or one you checked."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setSending(true)}>Send money</Button>}
      />
      {!manager && <ReadOnlyNote />}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
      <Queue title="Queued" module="transfers" status="queued" columns={COLUMNS} empty="No transfer is queued." tick={tick} action={action} />
      <Queue title="At the bank" module="transfers" status="processing" columns={COLUMNS} empty="No transfer is at the bank." tick={tick} action={action} />
      <FailedList module="transfers" tick={tick} retryLabel="Send again" retry={(r) => settleTransfer(org.slug, r.id, { outcome: 'processing', reference: '', note: '' })} onDone={() => setTick((t) => t + 1)} />
      <PaidList module="transfers" tick={tick} />
      <Log module="transfers" title="Send money log" />
      {sending && (
        <SendDialog
          onClose={() => setSending(false)}
          onDone={(repeated) => {
            setSending(false);
            setNotice(repeated ? 'This transfer was already queued.' : 'Transfer queued.');
            setTick((t) => t + 1);
          }}
        />
      )}
      {settling && <SettleDialog transfer={settling} onClose={() => setSettling(null)} onDone={() => { setSettling(null); setTick((t) => t + 1); }} />}
    </Stack>
  );
}

export function SendDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (repeated: boolean) => void }>) {
  const { org } = usePortal();
  const accounts = useApi<{ accounts: Account[] }>(accountsPath(org.slug));
  const [requestId] = useState(newRequestId);
  const methods = methodsFor();
  const confirm = useConfirm();
  const [draft, setDraft] = useState({
    recipient: '', recipientEmail: '', accountId: '', method: methods[0]!, accountHolder: '', accountNumber: '',
    accountNumberConfirm: '', ifsc: '', upiId: '', acknowledgeCustom: false, amount: '', category: 'reimbursement', reason: '', notes: '',
    supportingReference: '', supportingUrl: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const field = (key: keyof typeof draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  const list = accounts.data?.accounts ?? [];
  const way = METHODS[draft.method];

  return (
    <FormDialog
      title="Send money"
      submitLabel="Queue transfer"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(transferSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const account = list.find((a) => a.id === draft.accountId)?.account ?? `${way.label}, ${draft.upiId || `•••• ${draft.accountNumber.slice(-4)}`}`;
        if (!(await confirm({ title: `Send ${formatMoney(Number(draft.amount))} to ${draft.recipient.trim()}?`, message: `To ${account}. Money that is sent cannot be called back.`, confirmLabel: 'Queue it' }))) return undefined;
        const answer = await sendMoney(org.slug, { ...checked.value, requestId });
        onDone(answer.repeated);
      }}
    >
      <TextField
        select
        label="Pay to"
        value={draft.accountId}
        onChange={(e) => {
          const a = list.find((x) => x.id === e.target.value);
          setDraft((d) => ({ ...d, accountId: e.target.value, recipient: a?.payee ?? d.recipient, recipientEmail: a?.payeeEmail ?? d.recipientEmail }));
        }}
        size="small"
        fullWidth
        helperText="A verified account, or one you type in."
      >
        <MenuItem value="">An account I type in</MenuItem>
        {list.map((a) => <MenuItem key={a.id} value={a.id}>{`${a.payee ?? a.holder} · ${a.account}`}</MenuItem>)}
      </TextField>
      <Stack direction="row" spacing={1.5}>
        {field('recipient', 'Recipient')}
        {field('recipientEmail', 'Recipient email')}
      </Stack>
      {errors.accountId && <FormHelperText error>{errors.accountId}</FormHelperText>}
      {!draft.accountId && (
        <>
          <TextField select label="Method" value={draft.method} onChange={set('method')} size="small" fullWidth>
            {methods.map((m) => <MenuItem key={m} value={m}>{METHODS[m].label}</MenuItem>)}
          </TextField>
          {draft.method === 'upi' ? field('upiId', way.number) : (
            <>
              {field('accountHolder', 'Name on the account')}
              <Stack direction="row" spacing={1.5}>
                {field('accountNumber', way.number)}
                {field('accountNumberConfirm', `${way.number} again`)}
              </Stack>
              {field('ifsc', way.code)}
            </>
          )}
          <FormControlLabel
            control={<Checkbox checked={draft.acknowledgeCustom} onChange={(e) => setDraft((d) => ({ ...d, acknowledgeCustom: e.target.checked }))} />}
            label="I checked this account with the recipient"
          />
          {errors.acknowledgeCustom && <FormHelperText error>{errors.acknowledgeCustom}</FormHelperText>}
        </>
      )}
      <Stack direction="row" spacing={1.5}>
        {field('amount', moneyLabel('Amount ({currency})'))}
        <TextField select label="Category" value={draft.category} onChange={set('category')} error={Boolean(errors.category)} helperText={errors.category} size="small" fullWidth>
          {TRANSFER_CATEGORIES.map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
        </TextField>
      </Stack>
      {field('reason', 'Reason')}
      {field('notes', 'Notes', { multiline: true, minRows: 2 })}
      <Stack direction="row" spacing={1.5}>
        <ReferencePicker label="Supporting reference" value={draft.supportingReference} onChange={(supportingReference) => setDraft((d) => ({ ...d, supportingReference }))} error={errors.supportingReference} />
        {field('supportingUrl', 'Supporting link')}
      </Stack>
    </FormDialog>
  );
}

function SettleDialog({ transfer, onClose, onDone }: Readonly<{ transfer: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ outcome: 'paid', reference: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Transfer to ${str(transfer.values.recipient)}`}
      description={formatMoney(num(transfer.values.amount))}
      submitLabel="Record"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        if (draft.outcome === 'paid' && !draft.reference.trim()) return { fields: { reference: 'Enter the bank reference.' } as Record<string, string> };
        if (draft.outcome === 'failed' && !draft.note.trim()) return { fields: { note: 'Say what went wrong.' } as Record<string, string> };
        await settleTransfer(org.slug, transfer.id, draft);
        onDone();
      }}
    >
      <PaysTo record={transfer} module="transfers" />
      <TextField select label="Outcome" value={draft.outcome} onChange={(e) => setDraft((d) => ({ ...d, outcome: e.target.value }))} size="small" fullWidth>
        {str(transfer.values.status) === 'queued' && <MenuItem value="processing">Sent to the bank</MenuItem>}
        <MenuItem value="paid">Paid</MenuItem>
        <MenuItem value="failed">Failed</MenuItem>
      </TextField>
      {draft.outcome === 'paid' && <TextField label="Bank reference" value={draft.reference} onChange={(e) => setDraft((d) => ({ ...d, reference: e.target.value }))} error={Boolean(errors.reference)} helperText={errors.reference} size="small" fullWidth />}
      {draft.outcome === 'failed' && <TextField label="What went wrong" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} error={Boolean(errors.note)} helperText={errors.note} multiline minRows={2} size="small" fullWidth />}
    </FormDialog>
  );
}
