/** Pieces every Finance page shares: loading and error states, status chips, a date range, the queue of records waiting for a decision and the full log of a module. */
import { canManage, Card, dates, ModuleSection, RevealNumber, ScrollBox, StatusChip, useApi, usePortal, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, type ReactNode } from 'react';
import { accountNumber, financeApi, listPath, str, type RecordPage } from './api.ts';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem } from '@dashapp/platform-ui';

export { Empty, Loading, Problem };

const STATUS: Record<string, [string, Tone]> = {
  pending: ['Pending', 'warn'], submitted: ['Submitted', 'info'], approved: ['Approved', 'good'], rejected: ['Rejected', 'bad'],
  paid: ['Paid', 'good'], failed: ['Failed', 'bad'], success: ['Successful', 'good'], refunded: ['Refunded', 'neutral'],
  'partially-refunded': ['Part refunded', 'info'], 'partially-approved': ['Part approved', 'good'], processing: ['Processing', 'info'],
  queued: ['Queued', 'warn'], reversed: ['Reversed', 'bad'], open: ['Open', 'warn'], closed: ['Closed', 'neutral'],
  requested: ['Requested', 'warn'], 'awaiting-release': ['Awaiting release', 'warn'], released: ['Released', 'good'], returned: ['Sent back', 'bad'],
  booked: ['Booked', 'info'], damaged: ['Damaged', 'bad'], cancelled: ['Cancelled', 'neutral'],
  partial: ['Partly paid back', 'info'], full: ['Paid back', 'good'], draft: ['Draft', 'neutral'], sent: ['Sent', 'info'],
  'partially-paid': ['Part paid', 'info'], overdue: ['Overdue', 'bad'], dropped: ['Dropped', 'neutral'],
  waiting: ['To pay', 'warn'], held: ['Held', 'neutral'], completed: ['Paid', 'good'],
};

export function Status({ value }: Readonly<{ value: unknown }>) {
  const s = typeof value === 'string' ? STATUS[value] : undefined;
  return s ? <StatusChip label={s[0]} tone={s[1]} /> : <StatusChip label={typeof value === 'string' && value ? value : '—'} />;
}

/** Owners and admins of the organization make the money decisions; members see the queues read-only. */
export function useManager(): boolean {
  const { session, org } = usePortal();
  return canManage(session, org);
}

export function ReadOnlyNote() {
  return <Alert severity="info">Only an owner or admin of the organization can make these decisions.</Alert>;
}

/** The first day of this month to today. */
export function thisMonth(): { from: string; to: string } {
  const today = dates.todayKey();
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

export function RangePicker({ from, to, onChange }: Readonly<{ from: string; to: string; onChange: (next: { from: string; to: string }) => void }>) {
  const day = (label: string, value: string, set: (v: string) => void) => (
    <TextField label={label} type="date" size="small" value={value} onChange={(e) => set(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ flex: '1 1 150px', maxWidth: 220 }} />
  );
  return (
    <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
      {day('From', from, (v) => onChange({ from: v, to }))}
      {day('To', to, (v) => onChange({ from, to: v }))}
    </Stack>
  );
}

export type Column = { label: string; value: (r: PortalRecord) => ReactNode; align?: 'right' };

/**
 * Records of `module` in one status, for a decision: a table with an action per row. Raising `tick` reloads it
 * (after a decision moved a record out of the status).
 */
export function Queue({ title, module, status, columns, empty, action, tick = 0 }: Readonly<{
  title: string;
  module: string;
  status: string;
  columns: Column[];
  empty: string;
  action?: (r: PortalRecord) => ReactNode;
  tick?: number;
}>) {
  const { org } = usePortal();
  const list = useApi<RecordPage>(listPath(org.slug, module, { status }));
  const { reload } = list;
  useEffect(() => {
    if (tick) reload();
  }, [tick, reload]);
  const items = list.data?.items ?? [];
  return (
    <Card title={title}>
      {list.loading && !list.data ? <Loading /> : list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : items.length === 0 ? <Empty>{empty}</Empty> : (
        <ScrollBox label={title}>
          <Table size="small" aria-label={title}>
            <TableHead>
              <TableRow>
                {columns.map((c) => <TableCell key={c.label} align={c.align}>{c.label}</TableCell>)}
                {action && <TableCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((r) => (
                <TableRow key={r.id}>
                  {columns.map((c) => <TableCell key={c.label} align={c.align}>{c.value(r)}</TableCell>)}
                  {action && <TableCell align="right">{action(r)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
    </Card>
  );
}

/** Modules whose new records go through `POST /finance/new/:module` (they start undecided; decisions use the review routes). */
export const INTAKE_MODULES: readonly string[] = ['payouts', 'withdrawals', 'failed-payments', 'rentals'];

/** Every record of a module (the log): search, filters, detail, edit, as the engine's module page. */
/** Where a withdrawal or transfer pays to: the UPI ID, or the bank account with its number behind a Reveal button. */
export function PaysTo({ record: r, module }: Readonly<{ record: PortalRecord; module: 'withdrawals' | 'transfers' }>) {
  const { org } = usePortal();
  const v = r.values;
  if (str(v.method) === 'upi') return <Typography variant="body2">UPI {str(v.upiId)}</Typography>;
  return (
    <Typography variant="body2" component="div">
      {str(v.accountHolder)}, {str(v.ifsc)}, account <RevealNumber masked={str(v.accountNumber)} reveal={() => accountNumber(org.slug, module, r.id)} />
    </Typography>
  );
}

export function Log({ module, title }: Readonly<{ module: string; title: string }>) {
  const { definition, org } = usePortal();
  const m = definition.modules.find((x) => x.id === module);
  const createUrl = INTAKE_MODULES.includes(module) ? `${financeApi(org.slug)}/new/${encodeURIComponent(module)}` : undefined;
  return m ? <ModuleSection module={m} title={title} createUrl={createUrl} /> : null;
}

/** "+12.5%" / "−3%" for a change on the previous period. */
export const deltaText = (pct: number | undefined): string | undefined =>
  pct === undefined ? undefined : `${pct >= 0 ? '+' : '−'}${Math.abs(pct)}% on the previous period`;

/** A list of label and amount rows with a bar for each, largest first. */
export function Bars({ rows, format, label }: Readonly<{ rows: Array<{ key: string; total: number }>; format: (n: number) => string; label: string }>) {
  const max = Math.max(...rows.map((r) => r.total), 0);
  if (rows.length === 0) return <Empty>Nothing in this period.</Empty>;
  return (
    <Stack spacing={1} aria-label={label}>
      {rows.map((r) => (
        <Box key={r.key}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="body2">{r.key}</Typography>
            <Typography variant="body2">{format(r.total)}</Typography>
          </Box>
          <Box sx={{ height: 6, borderRadius: 3, bgcolor: 'action.hover' }}>
            <Box sx={{ height: 6, borderRadius: 3, bgcolor: 'primary.main', width: `${max > 0 ? (r.total / max) * 100 : 0}%` }} />
          </Box>
        </Box>
      ))}
    </Stack>
  );
}
