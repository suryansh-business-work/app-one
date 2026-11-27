import { Chip } from '@mui/material';
import type { JobStatus } from '../api.ts';

const STATUS: Record<JobStatus, { label: string; color: 'info' | 'success' | 'error' | 'default' }> = {
  running: { label: 'Running', color: 'info' },
  succeeded: { label: 'Created', color: 'success' },
  failed: { label: 'Failed', color: 'error' },
  cancelled: { label: 'Cancelled', color: 'default' },
};

export function StatusChip({ status }: { status: JobStatus }) {
  const { label, color } = STATUS[status];
  return <Chip size="small" label={label} color={color} variant={status === 'running' ? 'filled' : 'outlined'} />;
}
