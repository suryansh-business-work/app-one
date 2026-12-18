/** The ledger's forms: an expense with its bill and how it was paid back, and the refunds received against it. */
import { check, dates, FieldInput, formatDate, formatMoney, FormDialog, moneyLabel, usePortal, type FileValue, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { addLedgerRefund, createLedger, jsonList, num, removeLedgerRefund, str, updateLedger, type LedgerNames, type LedgerRefund, type Options } from './api.ts';
import { Empty } from './common.tsx';
import { choices } from './LedgerFilters.tsx';
import { ledgerRefundSchema, ledgerSchema } from './schemas.ts';

/** The bill of an expense: one file. */
export const billOf = (r: PortalRecord | null): FileValue[] => {
  const v = r?.values.attachment;
  return Array.isArray(v) ? (v as unknown as FileValue[]) : [];
};

type Draft = {
  description: string; date: string; category: string; amount: string; vendor: string; paymentMethod: string; reference: string;
  relatedType: string; relatedTo: string; paidBy: string; compensationMethod: string; compensatedAmount: string; compensationDate: string;
  compensationReference: string; compensationRejected: boolean;
};

const draftOf = (r: PortalRecord | null): Draft => ({
  description: str(r?.values.description), date: str(r?.values.date) || dates.todayKey(), category: str(r?.values.category),
  amount: r ? String(num(r.values.amount) ?? '') : '', vendor: str(r?.values.vendor), paymentMethod: str(r?.values.paymentMethod),
  reference: str(r?.values.reference), relatedType: str(r?.values.relatedType), relatedTo: str(r?.values.relatedTo), paidBy: str(r?.values.paidBy),
  compensationMethod: str(r?.values.compensationMethod), compensatedAmount: r && num(r.values.compensatedAmount) ? String(num(r.values.compensatedAmount)) : '',
  compensationDate: str(r?.values.compensationDate), compensationReference: str(r?.values.compensationReference),
  compensationRejected: r?.values.compensationStatus === 'rejected',
});

export function LedgerDialog({ entry, options, names, onClose, onDone }: Readonly<{ entry: PortalRecord | null; options: Options | null; names: LedgerNames | null; onClose: () => void; onDone: (saved: PortalRecord) => void }>) {
  const { org, definition } = usePortal();
  const [draft, setDraft] = useState<Draft>(() => draftOf(entry));
  const [bill, setBill] = useState<FileValue[]>(() => billOf(entry));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const text = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  const pick = (key: keyof Draft, label: string, kind: string, optional = false) => (
    <TextField select label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth>
      {optional && <MenuItem value="">None</MenuItem>}
      {choices(options, kind, String(draft[key])).map((o) => <MenuItem key={o.key} value={o.key}>{o.label}</MenuItem>)}
    </TextField>
  );
  // A name the ledger already uses is offered, so one project does not end up under two spellings.
  const named = (key: 'vendor' | 'relatedTo' | 'paidBy', label: string, offered: string[], help?: string) => (
    <Autocomplete
      freeSolo fullWidth size="small" options={[...new Set(offered)]} inputValue={draft[key]} onInputChange={(_, next) => setDraft((d) => ({ ...d, [key]: next }))}
      renderInput={(params) => <TextField {...params} label={label} error={Boolean(errors[key])} helperText={errors[key] ?? help} />}
    />
  );
  const related = (names?.related ?? []).filter((r) => !draft.relatedType || r.type === draft.relatedType);
  const known = related.find((r) => r.name === draft.relatedTo.trim() && r.type === draft.relatedType);
  const refunded = num(entry?.values.refundTotal) ?? 0;
  const billField = definition.modules.find((m) => m.id === 'ledger')!.fields.find((f) => f.key === 'attachment')!;
  return (
    <FormDialog
      title={entry ? 'Edit expense' : 'New expense'}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(ledgerSchema, { ...draft, refunded });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const body = { ...draft, amount: Number(draft.amount), compensatedAmount: Number(draft.compensatedAmount || 0), attachment: bill };
        const saved = entry ? await updateLedger(org.slug, entry.id, { ...body, version: entry.version }) : await createLedger(org.slug, body);
        onDone(saved.record);
      }}
    >
      {text('description', 'What was it for')}
      <Stack direction="row" spacing={1.5}>
        {text('date', 'Spent on', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
        {text('amount', moneyLabel('Amount ({currency})'))}
      </Stack>
      <Stack direction="row" spacing={1.5}>
        {pick('category', 'Category', 'category')}
        {pick('paymentMethod', 'Paid with', 'payment-method')}
      </Stack>
      <Stack direction="row" spacing={1.5}>
        {named('vendor', 'Vendor', names?.vendors ?? [])}
        {text('reference', 'Bill or reference')}
      </Stack>
      <FieldInput field={billField} value={bill} onChange={(next) => setBill(next as FileValue[])} error={errors.attachment} module="ledger" />
      <Stack direction="row" spacing={1.5}>
        {pick('relatedType', 'Spent on a', 'related-type', true)}
        {named('relatedTo', 'Which one', related.map((r) => r.name), known && `${known.count} ${known.count === 1 ? 'expense' : 'expenses'} so far, ${formatMoney(known.net)}`)}
      </Stack>
      {named('paidBy', 'Paid by (if someone paid from their pocket)', names?.people ?? [])}
      <Typography variant="subtitle2">Paying them back</Typography>
      <Stack direction="row" spacing={1.5}>
        {text('compensatedAmount', moneyLabel('Paid back so far ({currency})'))}
        {pick('compensationMethod', 'How', 'compensation-method', true)}
      </Stack>
      <Stack direction="row" spacing={1.5}>
        {text('compensationDate', 'Paid back on', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
        {text('compensationReference', 'Reference')}
      </Stack>
      <FormControlLabel control={<Checkbox checked={draft.compensationRejected} onChange={(e) => setDraft((d) => ({ ...d, compensationRejected: e.target.checked }))} />} label="Will not be paid back" />
    </FormDialog>
  );
}

export function RefundsDialog({ entry, onClose, onChanged }: Readonly<{ entry: PortalRecord; onClose: () => void; onChanged: (next: PortalRecord) => void }>) {
  const { org } = usePortal();
  const refunds = jsonList<LedgerRefund>(entry.values.refunds);
  const left = Math.round(((num(entry.values.amount) ?? 0) - (num(entry.values.refundTotal) ?? 0)) * 100) / 100;
  const [draft, setDraft] = useState({ date: dates.todayKey(), amount: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const remove = async (id: string) => {
    setProblem('');
    try {
      onChanged((await removeLedgerRefund(org.slug, entry.id, id)).record);
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  return (
    <FormDialog
      title={`Refunds on “${str(entry.values.description)}”`}
      description={`${formatMoney(left)} of ${formatMoney(num(entry.values.amount))} can still be refunded.`}
      submitLabel="Add refund"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(ledgerRefundSchema(left), draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const saved = await addLedgerRefund(org.slug, entry.id, { date: draft.date, amount: Number(draft.amount), note: draft.note.trim() });
        setDraft({ date: dates.todayKey(), amount: '', note: '' });
        onChanged(saved.record);
      }}
    >
      {problem && <Alert severity="error">{problem}</Alert>}
      {refunds.length === 0 ? <Empty>No refund received yet.</Empty> : (
        <List dense aria-label="Refunds">
          {refunds.map((r) => (
            <ListItem key={r.id} disableGutters secondaryAction={<Button size="small" onClick={() => void remove(r.id)}>Remove</Button>}>
              <ListItemText primary={`${formatMoney(r.amount)} on ${formatDate(r.date)}`} secondary={r.note || undefined} />
            </ListItem>
          ))}
        </List>
      )}
      <Stack direction="row" spacing={1.5}>
        <TextField label="Refund date" type="date" value={draft.date} onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))} error={Boolean(errors.date)} helperText={errors.date} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }} />
        <TextField label={moneyLabel('Refund amount ({currency})')} value={draft.amount} onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))} error={Boolean(errors.amount)} helperText={errors.amount} size="small" fullWidth />
      </Stack>
      <TextField label="Note" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} error={Boolean(errors.note)} helperText={errors.note} size="small" fullWidth />
    </FormDialog>
  );
}
