/** Pieces the pages share: chips, names, the inputs for words and numbers, and how a conversation looks. */
import { canManage, type DataColumn, formatDateTime, StatusChip, tokens, type Tone, useFormField, usePortal, y } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { BusinessNumber, Line, Values } from './api.ts';

/** A column of a table the server pages: it has its own order and the filters are above the table. */
export const plain = <T,>(c: DataColumn<T>): DataColumn<T> => ({ ...c, sortable: false, filterable: false });

export const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
/** A tags value: the engine keeps an empty one as null. */
export const tags = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);
export const count = (n: number): string => n.toLocaleString('en-US');
export const when = (iso: string | null): string => (iso ? formatDateTime(iso) : '—');

/** Whether the signed-in person may change bots, numbers and settings. */
export function useIsAdmin(): boolean {
  const { session, org } = usePortal();
  return canManage(session, org);
}

const BOT: Record<string, [string, Tone]> = { draft: ['Draft', 'neutral'], live: ['Live', 'good'], paused: ['Paused', 'warn'] };
export const RUN: Record<string, [string, Tone]> = {
  running: ['Running', 'info'], 'waiting-reply': ['Waiting for an answer', 'warn'], 'waiting-delay': ['Waiting', 'warn'],
  completed: ['Completed', 'good'], failed: ['Failed', 'bad'], cancelled: ['Stopped', 'neutral'],
};
const SENT: Record<string, [string, Tone]> = { queued: ['Queued', 'neutral'], sent: ['Sent', 'neutral'], delivered: ['Delivered', 'good'], read: ['Read', 'info'], failed: ['Not sent', 'bad'] };
export const EVENT: Record<string, [string, Tone]> = {
  started: ['Bot started', 'info'], completed: ['Finished', 'good'], failed: ['Failed', 'bad'], cancelled: ['Stopped', 'neutral'], ignored: ['Not answered', 'neutral'],
  handover: ['Given to a person', 'warn'], person: ['A person answered', 'info'], paused: ['Bots paused', 'warn'], released: ['Given back', 'good'],
  'opted-out': ['Opted out', 'bad'], 'opted-in': ['Opted in', 'good'],
};

const chip = (names: Record<string, [string, Tone]>) => function Chip({ status }: Readonly<{ status: string }>) {
  const [label, tone] = names[status] ?? [status, 'neutral' as Tone];
  return <StatusChip label={label} tone={tone} />;
};
export const BotChip = chip(BOT);
export const RunChip = chip(RUN);
export const SentChip = chip(SENT);
export const EventChip = chip(EVENT);

/** A number as people know it. One whose provider does not tell it is kept under its connection's id. */
export function numberName(number: string, all: readonly BusinessNumber[]): string {
  const label = str(all.find((n) => n.values.number === number)?.values.label);
  if (!number.startsWith('+')) return label || 'A number without a name';
  return label ? `${label} · ${number}` : number;
}

type ListProps = Readonly<{ name: string; label: string; help?: string; disabled?: boolean }>;

export const wordsRule = y.array(y.string().defined()).defined();

/** Words or phone numbers typed one by one: Enter or a comma adds one. */
export function WordsInput({ name, label, help, disabled }: ListProps) {
  const { value, onChange, onBlur, inputRef, error } = useFormField<string[]>(name);
  const add = (all: string[]) => onChange([...new Set(all.flatMap((w) => w.split(',')).map((w) => w.trim()).filter(Boolean))]);
  return (
    <Autocomplete
      multiple freeSolo autoSelect clearOnBlur disabled={disabled} options={[] as string[]} value={value} onChange={(_, all) => add(all)} onBlur={onBlur}
      renderInput={(params) => <TextField {...params} inputRef={inputRef} label={label} error={!!error} helperText={error ?? help} />}
    />
  );
}

/** The business numbers a bot answers on. */
export function NumbersInput({ name, label, help, disabled, all }: ListProps & Readonly<{ all: readonly BusinessNumber[] }>) {
  const { value, onChange, onBlur, inputRef, error } = useFormField<string[]>(name);
  return (
    <Autocomplete
      multiple disableCloseOnSelect disabled={disabled} options={all.map((n) => str(n.values.number))} value={value} onChange={(_, next) => onChange(next)} onBlur={onBlur}
      getOptionLabel={(n) => numberName(n, all)} noOptionsText="No WhatsApp number is connected yet. Connect one in Integrations."
      renderInput={(params) => <TextField {...params} inputRef={inputRef} label={label} error={!!error} helperText={error ?? help} />}
    />
  );
}

/** Copies of a record's values that a person may change. */
export const settingsOf = (v: Values) => ({
  name: str(v.name), description: str(v.description), keywords: tags(v.keywords), match: str(v.match) || 'contains', interrupts: v.interrupts === true, numbers: tags(v.numbers),
  testMode: v.testMode === true, testContacts: tags(v.testContacts), takeoverHours: typeof v.takeoverHours === 'number' ? v.takeoverHours : null,
});

const WHO: Record<string, string> = { bot: 'Bot', system: 'Opt-out notice' };

function Media({ line }: Readonly<{ line: Line }>) {
  if (!line.mediaUrl) return null;
  if (line.mediaType === 'image') return <Box component="img" src={line.mediaUrl} alt={line.text || 'Picture'} sx={{ display: 'block', maxWidth: '100%', maxHeight: 260, borderRadius: 1, mb: 0.5 }} />;
  return <Link href={line.mediaUrl} target="_blank" rel="noreferrer" variant="body2">{`Open the ${line.mediaType || 'file'}`}</Link>;
}

/** One message of a chat: the person on the left, the business on the right, notes in the middle. */
function Bubble({ line }: Readonly<{ line: Line }>) {
  if (line.by === 'note') {
    return <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center', textAlign: 'center', py: 0.5 }}>{`${line.who ? `${line.who}: ` : ''}${line.text} · ${when(line.at)}`}</Typography>;
  }
  const theirs = line.by === 'contact';
  return (
    <Box
      sx={{
        alignSelf: theirs ? 'flex-start' : 'flex-end', maxWidth: '80%', px: 1.25, py: 0.75, borderRadius: 2, border: 1, borderColor: 'divider',
        bgcolor: theirs ? 'background.paper' : tokens.raised,
      }}
    >
      {!theirs && <Typography variant="caption" color="text.secondary" component="div">{WHO[line.by] ?? line.who}</Typography>}
      <Media line={line} />
      {(line.text || !line.mediaUrl) && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{line.text || `(${line.kind})`}</Typography>}
      {line.choices.length > 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
          {line.choices.map((c) => <StatusChip key={c.id} label={c.title} tone="info" />)}
        </Stack>
      )}
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75, mt: 0.25 }}>
        <Typography variant="caption" color="text.secondary">{when(line.at)}</Typography>
        {line.status && <SentChip status={line.status} />}
      </Stack>
      {line.error && <Typography variant="caption" color="error">{line.error}</Typography>}
    </Box>
  );
}

export function Transcript({ lines, label }: Readonly<{ lines: readonly Line[]; label: string }>) {
  return (
    <Stack role="log" aria-label={label} spacing={1}>
      {lines.map((l) => <Bubble key={l.seq} line={l} />)}
    </Stack>
  );
}
