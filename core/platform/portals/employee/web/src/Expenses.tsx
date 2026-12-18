/**
 * Expense claims: money I spent for work, for Finance to approve and pay. A claim can be changed or withdrawn until
 * Finance has decided it. A receipt is not required: Finance chases a missing one before deciding.
 */
import {
  Card, check, dates, type FileValue, formatDate, formatMoney, FormDialog, moduleApi, recordApi, request, SectionHeader, Stat, UrlTabs, useApi, useChoices, usePortal, moneyLabel, ScrollBox, type PortalRecord,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { minePath, num, str, withdrawClaim, type Mine } from './api.ts';
import { Empty, Loading, Problem, Status } from './common.tsx';
import { FileButton } from './FileButton.tsx';
import { expenseSchema } from './schemas.ts';

export const canEdit = (claim: PortalRecord): boolean => claim.values.status === 'submitted';

const TABS = [
  { value: 'all', label: 'All' },
  { value: 'submitted', label: 'Waiting' },
  { value: 'approved', label: 'Approved' },
  { value: 'paid', label: 'Paid' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

/** Claims of one status that hold every word of the search in what they say. */
export function matching(claims: PortalRecord[], status: string, search: string): PortalRecord[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return claims.filter((c) => {
    if (status !== 'all' && c.values.status !== status) return false;
    const text = ['description', 'claimNumber', 'merchant', 'billNumber', 'notes'].map((k) => str(c.values[k])).join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function Expenses({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const mine = useApi<Mine>(minePath(org.slug, 'expense-claims'));
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const [withdrawing, setWithdrawing] = useState<PortalRecord | null>(null);

  if (mine.loading && !mine.data) return <Loading />;
  if (mine.error && !mine.data) return <Problem error={mine.error} retry={mine.reload} />;
  const items = mine.data!.items;
  const sum = (status: string) => matching(items, status, '').reduce((t, c) => t + (num(c.values.amount) ?? 0), 0);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Claim back money spent for work; Finance approves and pays it."
        actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New claim</Button>}
      />
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
        <Stat label="Waiting for Finance" value={formatMoney(sum('submitted'))} />
        <Stat label="Approved, not paid" value={formatMoney(sum('approved'))} />
        <Stat label="Paid" value={formatMoney(sum('paid'))} />
      </Box>
      <Card>
        {items.length === 0 ? <Empty>You have not claimed any expenses yet.</Empty> : (
          <UrlTabs label="Claims by status" items={TABS.map((tab) => ({ ...tab, count: matching(items, tab.value, '').length || null }))}>
            {(status) => (
              <Stack spacing={1.5}>
                <TextField label="Search claims" type="search" value={search} onChange={(e) => setSearch(e.target.value)} size="small" sx={{ maxWidth: 320 }} />
                <ClaimTable claims={matching(items, status, search)} onEdit={setEditing} onWithdraw={setWithdrawing} />
              </Stack>
            )}
          </UrlTabs>
        )}
      </Card>
      {withdrawing && (
        <FormDialog
          title="Withdraw this claim?"
          description={`${str(withdrawing.values.description)}, ${formatMoney(num(withdrawing.values.amount))}. Finance is told not to pay it. To claim the money after all, send a new claim.`}
          submitLabel="Withdraw claim"
          busyLabel="Withdrawing…"
          danger
          onClose={() => setWithdrawing(null)}
          onSubmit={async () => {
            await withdrawClaim(org.slug, withdrawing.id);
            setWithdrawing(null);
            mine.reload();
          }}
        >
          <span />
        </FormDialog>
      )}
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

function ClaimTable({ claims, onEdit, onWithdraw }: Readonly<{ claims: PortalRecord[]; onEdit: (c: PortalRecord) => void; onWithdraw: (c: PortalRecord) => void }>) {
  const categories = useChoices('expense-claims', 'category');
  if (claims.length === 0) return <Empty>No claims here.</Empty>;
  return (
    <ScrollBox label="Claims">
      <Table size="small" aria-label="Claims">
        <TableHead>
          <TableRow>
            <TableCell>Claim</TableCell>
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
          {claims.map((c) => {
            const v = c.values;
            const paid = str(v.paidOn) && `Paid on ${formatDate(str(v.paidOn))}${str(v.paymentReference) ? `, ${str(v.paymentReference)}` : ''}`;
            return (
              <TableRow key={c.id}>
                <TableCell>{str(v.claimNumber) || '—'}</TableCell>
                <TableCell>{formatDate(str(v.date))}</TableCell>
                <TableCell>
                  {str(v.description)}
                  {str(v.merchant) && <Typography variant="caption" color="text.secondary" component="div">{str(v.merchant)}</Typography>}
                </TableCell>
                <TableCell>{categories.label(v.category)}</TableCell>
                <TableCell align="right">{formatMoney(num(v.amount))}</TableCell>
                <TableCell>{str(v.receipt) ? <Link href={str(v.receipt)} target="_blank" rel="noreferrer" aria-label={`Open the receipt of ${str(v.description)}`}>Open</Link> : 'Not attached'}</TableCell>
                <TableCell>
                  <Status value={v.status} rejected="Rejected" />
                  {str(v.reviewNote) && <Typography variant="caption" color="text.secondary" component="div">Finance: {str(v.reviewNote)}</Typography>}
                  {paid && <Typography variant="caption" color="text.secondary" component="div">{paid}</Typography>}
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {canEdit(c) && (
                    <>
                      <Button size="small" onClick={() => onEdit(c)}>Edit</Button>
                      <Button size="small" color="inherit" onClick={() => onWithdraw(c)}>Withdraw</Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

type Draft = { description: string; date: string; category: string; amount: string; merchant: string; paymentMethod: string; billNumber: string; notes: string };

const draftOf = (claim: PortalRecord | null, category: string): Draft => {
  const v = claim?.values ?? {};
  return {
    description: str(v.description),
    date: claim ? str(v.date) : dates.todayKey(),
    category: claim ? str(v.category) : category,
    amount: String(num(v.amount) ?? ''),
    merchant: str(v.merchant),
    paymentMethod: str(v.paymentMethod),
    billNumber: str(v.billNumber),
    notes: str(v.notes),
  };
};

export function ExpenseDialog({ claim, onClose, onDone }: Readonly<{ claim: PortalRecord | null; onClose: () => void; onDone: () => void }>) {
  const { org, session } = usePortal();
  const categories = useChoices('expense-claims', 'category');
  const methods = useChoices('expense-claims', 'paymentMethod');
  const [draft, setDraft] = useState<Draft>(() => draftOf(claim, categories.initial('travel')));
  const [bill, setBill] = useState<FileValue | null>(() => (claim?.values.bill as FileValue | null | undefined) ?? null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((old) => ({ ...old, [key]: e.target.value }));
  const field = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );

  return (
    <FormDialog
      title={claim ? 'Edit expense claim' : 'New expense claim'}
      submitLabel={claim ? 'Save' : 'Submit claim'}
      disabled={uploading}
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
          merchant: v.merchant || null,
          paymentMethod: v.paymentMethod || null,
          billNumber: v.billNumber || null,
          bill,
          // A link given before receipts were uploaded here; the server fills it from an uploaded one.
          receipt: str(claim?.values.receipt) || null,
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
      <Stack direction="row" spacing={1.5}>
        <TextField select label="Category" value={draft.category} onChange={set('category')} error={Boolean(errors.category)} helperText={errors.category} size="small" fullWidth>
          {categories.offered(draft.category).map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
        </TextField>
        <TextField select label="Paid with" value={draft.paymentMethod} onChange={set('paymentMethod')} error={Boolean(errors.paymentMethod)} helperText={errors.paymentMethod} size="small" fullWidth>
          <MenuItem value="">Not said</MenuItem>
          {methods.offered(draft.paymentMethod).map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
        </TextField>
      </Stack>
      <Stack direction="row" spacing={1.5}>
        {field('merchant', 'Paid to')}
        {field('billNumber', 'Bill number')}
      </Stack>
      <FileButton
        label="Receipt"
        empty="Upload the receipt (image or PDF)"
        target={{ module: 'expense-claims', field: 'bill' }}
        value={bill}
        onChange={setBill}
        onBusy={setUploading}
        error={errors.bill}
      />
      {field('notes', 'Notes', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}
