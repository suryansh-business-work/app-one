/**
 * Appeals: someone contests an action taken on their account (points taken away, a penalty, a suspension). An
 * appeal is logged with what happened and why it is contested, then accepted or denied once by an owner or admin;
 * a denial always says why.
 */
import { check, FormDialog, formatDate, formatDateTime, KeyValues, LogView, StatusChip, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, num, str } from './api.ts';
import { OptionField, toneOf, useLabel, useManager, useModule } from './common.tsx';
import { appealSchema, decisionSchema } from './schemas.ts';

export function Appeals({ title }: Readonly<{ title: string }>) {
  const module = useModule('appeals');
  const [logging, setLogging] = useState(false);
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = () => setReloadKey((k) => k + 1);
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      <LogView
        module={module}
        tabs={{ field: 'status', all: 'All appeals' }}
        filters={['action', 'accountType']}
        columns={['subject', 'appealNo', 'appellantEmail', 'action', 'points', 'reason', 'status']}
        tone={toneOf}
        reloadKey={reloadKey}
        onOpen={setOpen}
        empty="No appeals yet."
        actions={<Button variant="contained" color="inherit" onClick={() => setLogging(true)}>Log appeal</Button>}
      />
      {logging && <AppealForm onClose={() => setLogging(false)} onSaved={() => { setLogging(false); refresh(); }} />}
      {open && <AppealDetail key={open.id} appeal={open} onClose={() => setOpen(null)} onChanged={(a) => { refresh(); setOpen(a); }} />}
    </Stack>
  );
}

type Draft = {
  subject: string; account: string; accountType: string; appellantName: string; appellantEmail: string; action: string;
  points: string; remark: string; actionDate: string; reason: string; message: string;
};

export function AppealForm({ onClose, onSaved }: Readonly<{ onClose: () => void; onSaved: (a: PortalRecord) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<Draft>({
    subject: '', account: '', accountType: 'customer', appellantName: '', appellantEmail: '', action: 'deduction', points: '', remark: '', actionDate: '', reason: '', message: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const text = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  const left = 1000 - draft.message.trim().length;
  return (
    <FormDialog
      title="Log appeal"
      submitLabel="Log appeal"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(appealSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const v = checked.value;
        // Points are stored as what was taken away: a negative number.
        onSaved(await api.createAppeal(org.slug, { ...v, points: v.points ? -Math.abs(Number(v.points)) : null, actionDate: v.actionDate || null }));
      }}
    >
      {text('subject', 'What is being appealed')}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('appellantName', 'Name')}
        {text('appellantEmail', 'Email')}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('account', 'Account')}
        <OptionField module="appeals" field="accountType" value={draft.accountType} onChange={(v) => setDraft((d) => ({ ...d, accountType: v }))} />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <OptionField module="appeals" field="action" label="Action taken" value={draft.action} onChange={(v) => setDraft((d) => ({ ...d, action: v }))} />
        {text('points', 'Points taken away', { type: 'number' })}
        {text('actionDate', 'Date of the action', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
      </Stack>
      {text('remark', 'Remark given with the action')}
      <OptionField module="appeals" field="reason" value={draft.reason} onChange={(v) => setDraft((d) => ({ ...d, reason: v }))} error={errors.reason} />
      {text('message', 'Why it should be reversed', { multiline: true, minRows: 3, helperText: errors.message ?? `${left} characters left` })}
    </FormDialog>
  );
}

export function AppealDetail({ appeal, onClose, onChanged }: Readonly<{ appeal: PortalRecord; onClose: () => void; onChanged: (a: PortalRecord) => void }>) {
  const manager = useManager();
  const [a, setA] = useState(appeal);
  const [deciding, setDeciding] = useState(false);
  const status = useLabel('appeals', 'status');
  const action = useLabel('appeals', 'action');
  const reason = useLabel('appeals', 'reason');
  const accountType = useLabel('appeals', 'accountType');
  const pending = a.values.status === 'pending';
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="appeal-title">
      <DialogTitle id="appeal-title">{str(a.values.subject)}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <StatusChip label={status(a.values.status)} tone={toneOf('status', str(a.values.status))} />
          <KeyValues
            items={[
              ['Appeal', str(a.values.appealNo) || '—'],
              ['Filed', formatDateTime(a.createdAt)],
              ['Appellant', [str(a.values.appellantName), str(a.values.appellantEmail)].filter(Boolean).join(' · ')],
              ['Account', [str(a.values.account), accountType(a.values.accountType)].filter(Boolean).join(' · ') || '—'],
              ['Action taken', action(a.values.action) || '—'],
              ['Points', num(a.values.points)?.toString() ?? '—'],
              ['Date of the action', str(a.values.actionDate) ? formatDate(str(a.values.actionDate)) : '—'],
              ['Remark', str(a.values.remark) || '—'],
              ['Reason', reason(a.values.reason) || '—'],
            ]}
          />
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{str(a.values.message)}</Typography>
          {!pending && (
            <Alert severity={a.values.status === 'accepted' ? 'success' : 'warning'}>
              {status(a.values.status)} by {str(a.values.decidedBy) || 'someone'}{a.values.decidedAt ? ` on ${formatDateTime(str(a.values.decidedAt))}` : ''}
              {str(a.values.decisionNote) ? `: ${str(a.values.decisionNote)}` : '.'}
            </Alert>
          )}
          {pending && !manager && <Typography variant="caption" color="text.secondary">Only owners and admins decide appeals.</Typography>}
        </Stack>
      </DialogContent>
      <DialogActions>
        {pending && manager && <Button variant="contained" color="inherit" onClick={() => setDeciding(true)}>Decide</Button>}
        <Button color="inherit" onClick={onClose}>Close</Button>
      </DialogActions>
      {deciding && <DecisionDialog appeal={a} onClose={() => setDeciding(false)} onDecided={(next) => { setA(next); setDeciding(false); onChanged(next); }} />}
    </Dialog>
  );
}

export function DecisionDialog({ appeal, onClose, onDecided }: Readonly<{ appeal: PortalRecord; onClose: () => void; onDecided: (a: PortalRecord) => void }>) {
  const { org } = usePortal();
  const [decision, setDecision] = useState<'accept' | 'deny'>('accept');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Decide appeal"
      description="The decision is final: an appeal is decided once."
      submitLabel={decision === 'accept' ? 'Accept appeal' : 'Deny appeal'}
      danger={decision === 'deny'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(decisionSchema, { decision, note });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        onDecided(await api.decide(org.slug, appeal.id, checked.value.decision, checked.value.note));
      }}
    >
      <RadioGroup row value={decision} onChange={(e) => setDecision(e.target.value as 'accept' | 'deny')} aria-label="Decision">
        <FormControlLabel value="accept" control={<Radio />} label="Accept" />
        <FormControlLabel value="deny" control={<Radio />} label="Deny" />
      </RadioGroup>
      <TextField
        label={decision === 'deny' ? 'Why it is denied' : 'Note (optional)'} value={note} onChange={(e) => setNote(e.target.value)}
        error={Boolean(errors.note)} helperText={errors.note ?? `${1000 - note.trim().length} characters left`} size="small" fullWidth multiline minRows={3}
      />
    </FormDialog>
  );
}
