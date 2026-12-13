/** Pieces every Support page shares: loading and error states, the `?id=` detail parameter, labels and chips. */
import { StatusChip, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem } from '@dashapp/platform-ui';

export { Empty, Loading, Problem };

/** One search parameter of the page's URL (`?ticket=…`): the open detail, kept in the address so it can be shared. */
export function useParam(name: string): [string | null, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(name);
  const set = useCallback((next: string | null) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next === null) copy.delete(name);
      else copy.set(name, next);
      return copy;
    });
  }, [name, setParams]);
  return [value, set];
}

export type Option = { value: string; label: string };
export const labelOf = (options: readonly Option[], value: unknown): string =>
  options.find((o) => o.value === value)?.label ?? (typeof value === 'string' ? value : '—');

export const TICKET_STATUSES: Option[] = [
  { value: 'open', label: 'Open' },
  { value: 'waiting-on-customer', label: 'Waiting on customer' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];
export const PRIORITIES: Option[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];
export const CATEGORIES: Option[] = [
  { value: 'question', label: 'Question' },
  { value: 'bug', label: 'Bug' },
  { value: 'billing', label: 'Billing' },
  { value: 'account', label: 'Account' },
  { value: 'booking', label: 'Booking' },
  { value: 'safety', label: 'Safety' },
  { value: 'feature-request', label: 'Feature request' },
  { value: 'other', label: 'Other' },
];
export const CHANNELS: Option[] = [
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'chat', label: 'Chat' },
  { value: 'web-form', label: 'Web form' },
  { value: 'app', label: 'App' },
];
export const FAQ_CATEGORIES: Option[] = [
  { value: 'general', label: 'General' },
  { value: 'account', label: 'Account' },
  { value: 'billing', label: 'Billing' },
  { value: 'orders', label: 'Orders' },
  { value: 'technical', label: 'Technical' },
  { value: 'other', label: 'Other' },
];

const TONES: Record<string, Tone> = {
  open: 'info', 'waiting-on-customer': 'warn', resolved: 'good', closed: 'neutral',
  pending: 'warn', contacted: 'good',
  waiting: 'warn', active: 'info',
  new: 'info', converted: 'good', ignored: 'neutral',
  'in-review': 'warn',
  draft: 'neutral', published: 'good',
  queued: 'warn', sent: 'good', failed: 'bad',
  low: 'neutral', medium: 'info', high: 'warn', urgent: 'bad',
  met: 'good', late: 'bad', overdue: 'bad', 'due-soon': 'warn', 'on-track': 'info',
};
const LABELS: Record<string, string> = {
  'waiting-on-customer': 'Waiting on customer', 'in-review': 'In review', 'due-soon': 'Due soon', 'on-track': 'On track',
};
const title = (v: string) => LABELS[v] ?? v.charAt(0).toUpperCase() + v.slice(1);

/** A status, priority or response-time state as a coloured chip. */
export function Chip({ value }: Readonly<{ value: unknown }>) {
  if (typeof value !== 'string' || !value) return <StatusChip label="—" />;
  return <StatusChip label={title(value)} tone={TONES[value] ?? 'neutral'} />;
}

export const SLA_TEXT: Record<string, string> = {
  met: 'First reply on time', late: 'First reply was late', overdue: 'First reply overdue', 'due-soon': 'First reply due soon', 'on-track': 'On track', none: 'No response time',
};

/** A select over `options`, with an "All" choice when `all` is given (for list filters). */
export function SelectField({ label, value, onChange, options, all, error, disabled }: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly Option[];
  all?: string;
  error?: string;
  disabled?: boolean;
}>) {
  return (
    <TextField select label={label} value={value} onChange={(e) => onChange(e.target.value)} size="small" fullWidth error={Boolean(error)} helperText={error} disabled={disabled}>
      {all !== undefined && <MenuItem value="">{all}</MenuItem>}
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

/** One message of a thread: who, when and what, with notes and system lines set apart. */
export function Message({ who, when, body, kind }: Readonly<{ who: string; when: string; body: string; kind: 'mine' | 'theirs' | 'note' | 'system' }>) {
  const bg = { mine: 'action.selected', theirs: 'background.paper', note: 'warning.light', system: 'action.hover' }[kind];
  return (
    <Box sx={{ alignSelf: kind === 'mine' ? 'flex-end' : kind === 'system' ? 'center' : 'flex-start', maxWidth: '85%', bgcolor: bg, border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {who}{kind === 'note' ? ' · internal note' : ''} · {when}
      </Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{body}</Typography>
    </Box>
  );
}
