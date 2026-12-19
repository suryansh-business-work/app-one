/** Pieces every Support page shares: loading and error states, the `?id=` detail parameter, labels and chips. */
import { type Field, fileUrl, type FileValue, FormRecordInput, FormText, StatusChip, type Tone, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem, useParam } from '@dashapp/platform-ui';

export { Empty, Loading, Problem, useParam };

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
export const CHANNELS: Option[] = [
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'chat', label: 'Chat' },
  { value: 'web-form', label: 'Web form' },
  { value: 'app', label: 'App' },
];

const TONES: Record<string, Tone> = {
  open: 'info', 'waiting-on-customer': 'warn', resolved: 'good', closed: 'neutral',
  pending: 'warn', contacted: 'good',
  waiting: 'warn', active: 'info',
  new: 'info', converted: 'good', ignored: 'neutral',
  'in-review': 'warn',
  draft: 'neutral', published: 'good',
  queued: 'warn', sending: 'warn', sent: 'good', failed: 'bad',
  acknowledged: 'warn', online: 'good',
  paid: 'good', refunded: 'good', 'refund-processing': 'warn', 'refund-failed': 'bad', 'partly-refunded': 'info',
  low: 'neutral', medium: 'info', high: 'warn', urgent: 'bad',
  met: 'good', late: 'bad', overdue: 'bad', 'due-soon': 'warn', 'on-track': 'info',
};
const LABELS: Record<string, string> = {
  'waiting-on-customer': 'Waiting on customer', 'in-review': 'In review', 'due-soon': 'Due soon', 'on-track': 'On track',
  'refund-processing': 'Refund on its way', 'refund-failed': 'Refund failed', 'partly-refunded': 'Partly refunded',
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

const ATTACHMENTS: Field = { key: 'attachments', label: 'Files', type: 'file', multiple: true, help: 'Photos, PDFs and other files, up to 10.' };

/** The files of a message of `module` (`attachments` in its form), uploaded as soon as they are picked. */
export const Attach = ({ module }: Readonly<{ module: string }>) => <FormRecordInput field={ATTACHMENTS} module={module} />;

/** The files a record's field holds. */
export const filesOf = (v: unknown): FileValue[] =>
  Array.isArray(v) ? v.filter((f): f is FileValue => typeof f === 'object' && f !== null && typeof (f as FileValue).id === 'string') : [];

/** A message's files: pictures as small previews, the rest by name. */
export function Files({ files }: Readonly<{ files: FileValue[] }>) {
  const { org } = usePortal();
  if (!files.length) return null;
  return (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
      {files.map((f) => (
        <Link key={f.id} href={fileUrl(org.slug, f.id)} target="_blank" rel="noreferrer" variant="caption">
          {(f.mime ?? '').startsWith('image/')
            ? <Box component="img" src={fileUrl(org.slug, f.id)} alt={f.name || 'Picture'} sx={{ height: 72, maxWidth: 160, objectFit: 'cover', borderRadius: 1, display: 'block' }} />
            : f.name || 'File'}
        </Link>
      ))}
    </Box>
  );
}

/** Whether what was written at `at` was on screen when the other side last looked (`seen`). */
export const wasRead = (at: string, seen: unknown): boolean => typeof seen === 'string' && Date.parse(at) <= Date.parse(seen);

/** One message of a thread: who, when, what, its files and whether the other side opened it, with notes and system lines set apart. */
export function Message({ who, when, body, kind, files = [], read = false }: Readonly<{ who: string; when: string; body: string; kind: 'mine' | 'theirs' | 'note' | 'system'; files?: FileValue[]; read?: boolean }>) {
  const bg = { mine: 'action.selected', theirs: 'background.paper', note: 'warning.light', system: 'action.hover' }[kind];
  return (
    <Box sx={{ alignSelf: kind === 'mine' ? 'flex-end' : kind === 'system' ? 'center' : 'flex-start', maxWidth: '85%', bgcolor: bg, border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {who}{kind === 'note' ? ' · internal note' : ''} · {when}{read ? ' · Read' : ''}
      </Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{body}</Typography>
      <Files files={files} />
    </Box>
  );
}

/** Name, then phone and email side by side: who called. */
export function CallerFields() {
  return (
    <>
      <FormText name="name" label="Name" size="small" />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <FormText name="phone" label="Phone" size="small" />
        <FormText name="email" label="Email" size="small" />
      </Stack>
    </>
  );
}
