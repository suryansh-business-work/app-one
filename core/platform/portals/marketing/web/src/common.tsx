/** Pieces every Marketing page shares: loading and error states, empty text, labels and status chips. */
import { StatusChip, usePortal, type Module, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

export function Loading() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
      <CircularProgress size={28} aria-label="Loading" />
    </Box>
  );
}

/** A load that failed, with a way to try again. */
export function Problem({ error, retry }: Readonly<{ error: Error; retry?: () => void }>) {
  return (
    <Alert severity="error" action={retry && <Button color="inherit" size="small" onClick={retry}>Try again</Button>}>
      {error.message}
    </Alert>
  );
}

export function Empty({ children }: Readonly<{ children: ReactNode }>) {
  return <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>{children}</Typography>;
}

/** A module of this portal's definition. */
export function useModule(id: string): Module {
  const { definition } = usePortal();
  const m = definition.modules.find((x) => x.id === id);
  if (!m) throw new Error(`The ${id} module is missing from the definition`);
  return m;
}

export const NETWORKS: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X',
};
export const networkName = (n: unknown): string => (typeof n === 'string' ? NETWORKS[n] ?? n : '—');

const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  'pending-approval': { label: 'Waiting for approval', tone: 'warn' },
  pending: { label: 'Waiting', tone: 'warn' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  queued: { label: 'Publishing', tone: 'info' },
  published: { label: 'Published', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  approved: { label: 'Approved', tone: 'good' },
  'changes-requested': { label: 'Changes requested', tone: 'warn' },
  rejected: { label: 'Rejected', tone: 'bad' },
  active: { label: 'Active', tone: 'good' },
  paused: { label: 'Paused', tone: 'warn' },
  replied: { label: 'Replied', tone: 'good' },
  'opted-out': { label: 'Opted out', tone: 'neutral' },
  done: { label: 'Done', tone: 'good' },
  open: { label: 'Open', tone: 'warn' },
  spam: { label: 'Spam', tone: 'neutral' },
  completed: { label: 'Completed', tone: 'good' },
  partial: { label: 'Partly done', tone: 'warn' },
  running: { label: 'Running', tone: 'info' },
  live: { label: 'Live', tone: 'good' },
  ended: { label: 'Ended', tone: 'neutral' },
  ready: { label: 'Ready', tone: 'good' },
  posted: { label: 'Posted', tone: 'info' },
  retired: { label: 'Retired', tone: 'neutral' },
  planned: { label: 'Draft', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export function Status({ value }: Readonly<{ value: unknown }>) {
  const s = typeof value === 'string' ? STATUS[value] : undefined;
  return <StatusChip label={s?.label ?? (typeof value === 'string' && value ? value : '—')} tone={s?.tone ?? 'neutral'} />;
}

/** "3 people", "1 person". */
export const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** Today as YYYY-MM-DD on the viewer's clock. */
export function today(now = new Date()): string {
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** An instant as the `datetime-local` input wants it, on the viewer's clock; '' when there is none. */
export function localInput(iso: string): string {
  const at = new Date(iso).getTime();
  return Number.isNaN(at) ? '' : new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
