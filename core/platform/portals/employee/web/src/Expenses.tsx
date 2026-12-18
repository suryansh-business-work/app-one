/**
 * Expense claims: money I spent for work, for Finance to approve and pay. A claim can be changed until Finance has
 * decided it. A receipt link is not required: Finance chases a missing one before deciding.
 */
import { Card, check, dates, formatDate, formatMoney, FormDialog, moduleApi, recordApi, request, SectionHeader, Stat, useApi, useChoices, usePortal, moneyLabel, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { minePath, num, str, type Mine } from './api.ts';
import { Empty, Loading, Problem, Status } from './common.tsx';
import { expenseSchema } from './schemas.ts';

export const canEdit = (claim: PortalRecord): boolean => claim.values.status === 'submitted';

export function Expenses({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const categories = useChoices('expense-claims', 'category');
  const mine = useApi<Mine>(minePath(org.slug, 'expense-claims'));
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);

  if (mine.loading && !mine.data) return <Loading />;
  if (mine.error && !mine.data) return <Problem error={mine.error} retry={mine.reload} />;
  const items = mine.data!.items;
  const sum = (statuses: string[]) => items.filter((c) => statuses.includes(str(c.values.status))).reduce((t, c) => t + (num(c.values.amount) ?? 0), 0);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Claim back money spent for work; Finance approves and pays it."
        actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New claim</Button>}
      />
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
        <Stat label="Waiting for Finance" value={formatMoney(sum(['submitted']))} />
        <Stat label="Approved, not paid" value={formatMoney(sum(['approved']))} />
        <Stat label="Paid" value={formatMoney(sum(['paid']))} />
      </Box>
      <Card>
        {items.length === 0 ? <Empty>You have not claimed any expenses yet.</Empty> : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Date spent</TableCell>
                <TableCell>Description</TableCell>
                <TableCell>Category</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Receipt</TableCell>
                <TableCell>Status</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>{formatDate(str(c.values.date))}</TableCell>
                  <TableCell>{str(c.values.description)}</TableCell>
                  <TableCell>{categories.label(c.values.category)}</TableCell>
                  <TableCell align="right">{formatMoney(num(c.values.amount))}</TableCell>
                  <TableCell>{str(c.values.receipt) ? <a href={str(c.values.receipt)} target="_blank" rel="noreferrer">Open</a> : 'Not attached'}</TableCell>
                  <TableCell><Status value={c.values.status} rejected="Rejected" /></TableCell>
                  <TableCell align="right">{canEdit(c) && <Button size="small" onClick={() => setEditing(c)}>Edit</Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {editing && (
        <ExpenseDialog
          claim={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            mine.reload();
          }}
        />
      )}
    </Stack>
  );
}

type Draft = { description: string; date: string; category: string; amount: string; receipt: string; notes: string };

const draftOf = (claim: PortalRecord | null, category: string): Draft =>
  claim
    ? {
        description: str(claim.values.description),
        date: str(claim.values.date),
        category: str(claim.values.category),
        amount: String(num(claim.values.amount) ?? ''),
        receipt: str(claim.values.receipt),
        notes: str(claim.values.notes),
      }
    : { description: '', date: dates.todayKey(), category, amount: '', receipt: '', notes: '' };

export function ExpenseDialog({ claim, onClose, onDone }: Readonly<{ claim: PortalRecord | null; onClose: () => void; onDone: () => void }>) {
  const { org, session } = usePortal();
  const categories = useChoices('expense-claims', 'category');
  const [draft, setDraft] = useState<Draft>(() => draftOf(claim, categories.initial('travel')));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((old) => ({ ...old, [key]: e.target.value }));
  const field = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );

  return (
    <FormDialog
      title={claim ? 'Edit expense claim' : 'New expense claim'}
      submitLabel={claim ? 'Save' : 'Submit claim'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(expenseSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const v = checked.value;
        const values = {
          description: v.description,
          employee: str(claim?.values.employee) || session.user.email,
          amount: Number(v.amount),
          category: v.category,
          date: v.date,
          receipt: v.receipt || null,
          notes: v.notes || null,
          status: 'submitted',
        };
        if (claim) await request(recordApi(org.slug, 'expense-claims', claim.id), { method: 'PUT', body: { values, version: claim.version } });
        else await request(moduleApi(org.slug, 'expense-claims'), { method: 'POST', body: { values } });
        onDone();
      }}
    >
      {field('description', 'What was it for')}
      <Stack direction="row" spacing={1.5}>
        {field('date', 'Date spent', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
        {field('amount', moneyLabel('Amount ({currency})'), { type: 'number' })}
      </Stack>
      <TextField select label="Category" value={draft.category} onChange={set('category')} error={Boolean(errors.category)} helperText={errors.category} size="small" fullWidth>
        {categories.offered(draft.category).map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
      </TextField>
      {field('receipt', 'Receipt link', { helperText: errors.receipt ?? 'Link to the bill or receipt (optional).' })}
      {field('notes', 'Notes', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}
