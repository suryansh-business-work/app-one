/**
 * The ledger: what the business spent, who paid it, how much of it they have been paid back (the status follows
 * from the amounts; only a rejection is chosen) and refunds received against it. Categories, payment methods and the
 * rest come from the expense settings.
 */
import { Card, check, dates, formatDate, formatMoney, FormDialog, SectionHeader, Stat, useApi, usePortal, moneyLabel, ScrollBox, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  addLedgerRefund, createLedger, jsonList, ledgerDashboardPath, listPath, num, optionsPath, removeLedgerRefund, str, updateLedger,
  type LedgerDashboard, type LedgerRefund, type Options, type RecordPage,
} from './api.ts';
import { Empty, Loading, Problem, Status } from './common.tsx';
import { ledgerRefundSchema, ledgerSchema } from './schemas.ts';

/** Active options of a kind, plus the one a record already holds (even if it was switched off since). */
export function choices(options: Options | null, kind: string, current = ''): Array<{ key: string; label: string }> {
  const list = (options?.[kind] ?? []).filter((o) => o.active || o.key === current).map((o) => ({ key: o.key, label: o.label }));
  return current && !list.some((o) => o.key === current) ? [...list, { key: current, label: current }] : list;
}

export function Ledger({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const list = useApi<RecordPage>(listPath(org.slug, 'ledger', {}, 'date'));
  const options = useApi<Options>(optionsPath(org.slug));
  const totals = useApi<LedgerDashboard>(ledgerDashboardPath(org.slug, '', ''));
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const [refunds, setRefunds] = useState<PortalRecord | null>(null);
  const reload = () => {
    list.reload();
    totals.reload();
  };
  const label = (kind: string, key: unknown) => options.data?.[kind]?.find((o) => o.key === key)?.label ?? str(key);

  if (!list.data) return list.loading || !list.error ? <Loading /> : <Problem error={list.error} retry={list.reload} />;
  const items = list.data.items;
  const s = totals.data?.summary;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Company spend, who paid it and what is still owed back." actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New expense</Button>} />
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: 'repeat(4, 1fr)' } }}>
        <Stat label="Spent" value={formatMoney(s?.gross ?? 0)} />
        <Stat label="Refunds received" value={formatMoney(s?.refunds ?? 0)} />
        <Stat label="Net spend" value={formatMoney(s?.net ?? 0)} />
        <Stat label="Still owed back" value={formatMoney(totals.data?.dashboard.pendingCompensation ?? 0)} />
      </Box>
      <Card>
        {items.length === 0 ? <Empty>No expense recorded yet.</Empty> : (
          <ScrollBox label="Ledger">
            <Table size="small" aria-label="Ledger">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Paid by</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell align="right">Net</TableCell>
                  <TableCell>Paid back</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{formatDate(str(r.values.date))}</TableCell>
                    <TableCell>{str(r.values.description)}</TableCell>
                    <TableCell>{label('category', r.values.category)}</TableCell>
                    <TableCell>{str(r.values.paidBy) || '—'}</TableCell>
                    <TableCell align="right">{formatMoney(num(r.values.amount))}</TableCell>
                    <TableCell align="right">{formatMoney(num(r.values.netAmount) ?? num(r.values.amount))}</TableCell>
                    <TableCell><Status value={r.values.compensationStatus} /></TableCell>
                    <TableCell align="right">
                      <Button size="small" onClick={() => setRefunds(r)}>Refunds</Button>
                      <Button size="small" onClick={() => setEditing(r)}>Edit</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {editing && <LedgerDialog entry={editing === 'new' ? null : editing} options={options.data} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
      {refunds && <RefundsDialog entry={refunds} onClose={() => setRefunds(null)} onChanged={(next) => { setRefunds(next); reload(); }} />}
    </Stack>
  );
}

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

export function LedgerDialog({ entry, options, onClose, onDone }: Readonly<{ entry: PortalRecord | null; options: Options | null; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<Draft>(() => draftOf(entry));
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
  const refunded = num(entry?.values.refundTotal) ?? 0;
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
        const body = { ...draft, amount: Number(draft.amount), compensatedAmount: Number(draft.compensatedAmount || 0) };
        if (entry) await updateLedger(org.slug, entry.id, { ...body, version: entry.version });
        else await createLedger(org.slug, body);
        onDone();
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
        {text('vendor', 'Vendor')}
        {text('reference', 'Bill or reference')}
      </Stack>
      <Stack direction="row" spacing={1.5}>
        {pick('relatedType', 'Spent on a', 'related-type', true)}
        {text('relatedTo', 'Which one')}
      </Stack>
      {text('paidBy', 'Paid by (if someone paid from their pocket)')}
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
      {refunds.length === 0 ? <Empty>No refund received yet.</Empty> : (
        <List dense aria-label="Refunds">
          {refunds.map((r) => (
            <ListItem key={r.id} disableGutters secondaryAction={
              <Button size="small" onClick={() => void removeLedgerRefund(org.slug, entry.id, r.id).then((saved) => onChanged(saved.record))}>Remove</Button>
            }>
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
