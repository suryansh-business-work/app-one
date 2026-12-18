import { StatusChip, type Tone } from '@dashapp/platform-ui';
import { str } from './api.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Waiting', tone: 'warn' },
  approved: { label: 'Given', tone: 'good' },
  rejected: { label: 'Declined', tone: 'bad' },
};

/** Where a request for more AI usage stands. */
export function RequestStatus({ value }: Readonly<{ value: unknown }>) {
  const s = STATUS[str(value)];
  return s ? <StatusChip label={s.label} tone={s.tone} /> : <StatusChip label={str(value) || '—'} />;
}
