/** Pieces every Tech page shares: loading and error states, empty lines, status chips and the module a page embeds. */
import { ModuleSection, StatusChip, usePortal, type Tone } from '@dashapp/platform-ui';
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

const TONES: Record<string, { label: string; tone: Tone }> = {
  expired: { label: 'Expired', tone: 'bad' },
  critical: { label: 'Renew now', tone: 'bad' },
  soon: { label: 'Renew soon', tone: 'warn' },
  healthy: { label: 'Healthy', tone: 'good' },
  unknown: { label: 'No date', tone: 'neutral' },
  matched: { label: 'In sync', tone: 'good' },
  'missing-staging': { label: 'No staging', tone: 'warn' },
  'missing-production': { label: 'No production', tone: 'warn' },
  'value-differs': { label: 'Differs', tone: 'bad' },
  pending: { label: 'Waiting', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'bad' },
  completed: { label: 'Deleted', tone: 'good' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  blocked: { label: 'Blocked', tone: 'bad' },
  lifted: { label: 'Lifted', tone: 'neutral' },
  major: { label: 'Major', tone: 'bad' },
  minor: { label: 'Minor', tone: 'warn' },
  patch: { label: 'Patch', tone: 'info' },
  'up-to-date': { label: 'Up to date', tone: 'good' },
  internal: { label: 'Internal', tone: 'neutral' },
};

export function Status({ value }: Readonly<{ value: unknown }>) {
  const s = typeof value === 'string' ? TONES[value] : undefined;
  return <StatusChip label={s?.label ?? (typeof value === 'string' && value ? value : '—')} tone={s?.tone ?? 'neutral'} />;
}

/** The records of one of this portal's modules, as its module section shows them, under a page's own panels. */
export function EmbeddedModule({ module, title }: Readonly<{ module: string; title?: string }>) {
  const { definition } = usePortal();
  const m = definition.modules.find((x) => x.id === module);
  return m ? <ModuleSection module={m} title={title ?? m.name} /> : null;
}

export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');
