/** Pieces every AI page shares: loading and error states, the admins-only notice, the range picker, number formats, daily bars and grouped tables. */
import { canManage, formatDateTime, StatusChip, usePortal, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import type { AllowanceState, Day, Group } from './api.ts';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem } from '@dashapp/platform-ui';

export { Empty, Loading, Problem };

/** Shown to members on pages about the whole organization's usage. */
export function AdminsOnly({ what }: Readonly<{ what: string }>) {
  return (
    <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}>
      <Typography variant="h2" component="h2" gutterBottom>Only owners and admins see {what}</Typography>
      <Typography variant="body2" color="text.secondary">Ask an owner or admin of this organization if you need it.</Typography>
    </Paper>
  );
}

/** Whether the signed-in person runs this organization (owner, admin or platform admin). */
export function useIsAdmin(): boolean {
  const { session, org } = usePortal();
  return canManage(session, org);
}

export const RANGES = [7, 30, 90] as const;

export function RangePicker({ value, onChange }: Readonly<{ value: number; onChange: (days: number) => void }>) {
  return (
    <ToggleButtonGroup size="small" exclusive value={value} aria-label="Range" onChange={(_, v: number | null) => v && onChange(v)}>
      {RANGES.map((d) => <ToggleButton key={d} value={d}>{`${d} days`}</ToggleButton>)}
    </ToggleButtonGroup>
  );
}

/** "$0.000360" for fractions of a cent, "$12.34" otherwise. */
export function usd(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const digits = n !== 0 && Math.abs(n) < 0.01 ? 6 : 2;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export const count = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));
export const pct = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : `${n}%`);
export const ms = (n: number | null | undefined): string => (n === null || n === undefined || n === 0 ? '—' : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);
export const when = (iso: string | null | undefined): string => (iso ? formatDateTime(iso) : '—');

/** "+12.5%" against the previous window, or "no earlier data". */
export function changeText(n: number | null, unit = '%'): string {
  if (n === null) return 'No earlier data';
  return `${n > 0 ? '+' : ''}${n}${unit} vs the previous period`;
}

const STATE: Record<AllowanceState, { label: string; tone: Tone }> = {
  ok: { label: 'OK', tone: 'good' },
  near: { label: 'Nearly used', tone: 'warn' },
  reached: { label: 'Used up', tone: 'bad' },
  blocked: { label: 'Switched off', tone: 'bad' },
  unlimited: { label: 'No limit', tone: 'neutral' },
};

export function StateChip({ state }: Readonly<{ state: AllowanceState }>) {
  const s = STATE[state];
  return <StatusChip label={s.label} tone={s.tone} />;
}

const RUN_TONE: Record<string, Tone> = { completed: 'good', failed: 'bad', 'waiting-reply': 'warn', 'waiting-delay': 'warn', running: 'info', cancelled: 'neutral' };
export const RUN_LABEL: Record<string, string> = {
  completed: 'Completed', failed: 'Failed', 'waiting-reply': 'Waiting for a reply', 'waiting-delay': 'Waiting', running: 'Running', cancelled: 'Cancelled',
};
export function RunChip({ status }: Readonly<{ status: string }>) {
  return <StatusChip label={RUN_LABEL[status] ?? status} tone={RUN_TONE[status] ?? 'neutral'} />;
}

/** Cost per day as bars (calls in the tooltip): a day with no calls is a zero, not a gap. */
export function DailyBars({ days, label = 'Cost per day' }: Readonly<{ days: Day[]; label?: string }>) {
  const max = Math.max(0, ...days.map((d) => d.costUsd));
  if (days.every((d) => d.calls === 0 && d.skippedCalls === 0)) return <Empty>No calls in this period.</Empty>;
  return (
    <Box role="img" aria-label={label} sx={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: 120 }}>
      {days.map((d) => (
        <Tooltip key={d.date} title={`${d.date}: ${count(d.calls)} calls, ${usd(d.costUsd)}`}>
          <Box sx={{ flex: 1, minWidth: 2, bgcolor: 'primary.main', opacity: d.calls ? 0.85 : 0.15, height: max > 0 ? `${Math.max(2, (d.costUsd / max) * 100)}%` : d.calls ? '50%' : '2px' }} />
        </Tooltip>
      ))}
    </Box>
  );
}

/** Calls grouped by one value: calls, failures, tokens, cost and speed. */
export function GroupTable({ rows, label, first, empty = 'No calls in this period.' }: Readonly<{ rows: Group[]; label: string; first: string; empty?: string }>) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" aria-label={label}>
        <TableHead>
          <TableRow>
            <TableCell>{first}</TableCell>
            <TableCell align="right">Calls</TableCell>
            <TableCell align="right">Failed</TableCell>
            <TableCell align="right">Stopped</TableCell>
            <TableCell align="right">Tokens</TableCell>
            <TableCell align="right">Cost</TableCell>
            <TableCell align="right">Avg time</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key || '—'}>
              <TableCell>{r.name || r.key || 'Not set'}</TableCell>
              <TableCell align="right">{count(r.calls)}</TableCell>
              <TableCell align="right">{r.failedCalls ? `${count(r.failedCalls)} (${pct(r.failureRate)})` : '0'}</TableCell>
              <TableCell align="right">{count(r.skippedCalls)}</TableCell>
              <TableCell align="right">{count(r.totalTokens)}</TableCell>
              <TableCell align="right">{usd(r.costUsd)}</TableCell>
              <TableCell align="right">{ms(r.avgDurationMs)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

/** A row of figures (dashboards). */
export function Figures({ children }: Readonly<{ children: ReactNode }>) {
  return <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 1.5 }}>{children}</Box>;
}

/** Two cards side by side on wide screens. */
export function Columns({ children }: Readonly<{ children: ReactNode }>) {
  return <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>{children}</Box>;
}

export const AREAS: Record<string, string> = {
  support: 'Support', sales: 'Sales', marketing: 'Marketing', hr: 'HR', finance: 'Finance', operations: 'Operations',
  engineering: 'Engineering', moderation: 'Moderation', automation: 'Automation', general: 'General', legal: 'Legal',
};
export const CHANNELS: Record<string, string> = {
  web: 'Web', mobile: 'Mobile app', portal: 'Portals', 'own-ai-app': 'Own AI apps', system: 'Background work', other: 'Other',
};
