/** Pieces the assistant's pages share: how a question ended, a question with its answer, lists in pages, and forms. */
import { check, KeyValues, StatusChip, useApi, usePortal, type Tone, type z } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Pagination from '@mui/material/Pagination';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { assistantPath, type LoggedMessage, type Message, type Outcome, type Page } from './assistantApi.ts';
import { count, Loading, ms, Problem, when } from './common.tsx';

export const OUTCOME: Record<Outcome, { label: string; tone: Tone }> = {
  thinking: { label: 'Working on it', tone: 'info' },
  answered: { label: 'Answered', tone: 'good' },
  unsure: { label: 'Not sure', tone: 'warn' },
  unresolved: { label: 'Could not answer', tone: 'warn' },
  'off-topic': { label: 'Not about work', tone: 'neutral' },
  blocked: { label: 'Stopped by the guard', tone: 'bad' },
  stopped: { label: 'Stopped by the person', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'bad' },
};
export const OUTCOMES = Object.entries(OUTCOME).map(([k, o]): [string, string] => [k, o.label]);

export function OutcomeChip({ status }: Readonly<{ status: Outcome }>) {
  return <StatusChip label={OUTCOME[status].label} tone={OUTCOME[status].tone} />;
}

/** Text as it was written, with its lines. */
export function Words({ children }: Readonly<{ children: ReactNode }>) {
  return <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{children}</Typography>;
}

/** One side of a question and its answer. */
export function Bubble({ who, mine = false, children }: Readonly<{ who: string; mine?: boolean; children: ReactNode }>) {
  return (
    <Box sx={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: 'min(100%, 72ch)', minWidth: 0, p: 1.5, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: mine ? 'action.hover' : 'background.paper' }}>
      <Typography variant="caption" color="text.secondary" component="div">{who}</Typography>
      {children}
    </Box>
  );
}

/** What stands under an answer: where it comes from, what was looked up, and what the second look found. */
export function Backing({ message: m, onSource }: Readonly<{ message: Message | LoggedMessage; onSource?: (id: string) => void }>) {
  return (
    <Stack spacing={1} sx={{ mt: 1 }}>
      {m.doubt && <Alert severity="warning">{m.doubt}</Alert>}
      {m.sources.length > 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">From</Typography>
          {m.sources.map((s) => (onSource
            ? <Button key={s.id} size="small" onClick={() => onSource(s.id)} sx={{ textTransform: 'none' }}>{s.title}</Button>
            : <Typography key={s.id} variant="caption">{s.title}</Typography>))}
        </Stack>
      )}
      {m.tools.map((t, i) => (
        <Typography key={`${t.name}${i}`} variant="caption" color={t.ok ? 'text.secondary' : 'error'} component="div">{t.ok ? `Looked up: ${t.label}` : `${t.label} did not work: ${t.note}`}</Typography>
      ))}
    </Stack>
  );
}

/** A question of somebody else, as the log shows it: what happened always, the words only where they may be read. */
export function LoggedQuestion({ message: m }: Readonly<{ message: LoggedMessage }>) {
  return (
    <Stack spacing={1.5}>
      {m.readable ? (
        <>
          <Bubble who={m.person} mine><Words>{m.question}</Words></Bubble>
          <Bubble who="Answer"><Words>{m.answer}</Words><Backing message={m} /></Bubble>
        </>
      ) : (
        <>
          <Alert severity="info">The words are private to {m.person}. You see when it was asked and what happened.</Alert>
          <Backing message={m} />
        </>
      )}
      <KeyValues
        items={[
          ['How it ended', <OutcomeChip key="s" status={m.status} />],
          ['Asked', when(m.askedAt)],
          ['Time', ms(m.tookMs)],
          ['Tokens', count(m.tokens)],
          ['Model', m.model],
          ['How sure', m.model && `${Math.round(m.confidence * 100)}%`],
          ['Guard rules', m.flags.join(', ').replaceAll('-', ' ')],
          ['Rating', RATING[m.rating]],
          ['Comment', m.comment],
          ['Note of the review', m.reviewNote],
        ]}
      />
    </Stack>
  );
}
export const RATING: Record<number, string> = { 1: 'Helpful', 0: 'Not rated', [-1]: 'Not helpful' };

/* ------------------------------------------------------------------- lists */

type PickProps = Readonly<{ label: string; value: string; onChange: (value: string) => void; options: ReadonlyArray<readonly [string, string]>; all?: string }>;
/** A select above a list; `all` is the choice that filters nothing. */
export function Pick({ label, value, onChange, options, all }: PickProps) {
  return (
    <TextField select label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 170 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      {all && <MenuItem value="">{all}</MenuItem>}
      {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
}

/** A list of the assistant's API in pages of 25; `children` shows one. Another filter starts again at the first page. */
export function Paged<T, E = object>({ part, values, children }: Readonly<{ part: string; values: Record<string, string>; children: (page: Page<T> & E, reload: () => void) => ReactNode }>) {
  const { org } = usePortal();
  const filters = JSON.stringify(values);
  const [at, setAt] = useState({ filters, page: 1 });
  const page = at.filters === filters ? at.page : 1;
  const { data, error, reload } = useApi<Page<T> & E>(assistantPath(org.slug, part, { ...values, page: page - 1, pageSize: 25 }));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const pages = Math.ceil(data.total / 25);
  return (
    <Stack spacing={1.5}>
      {children(data, reload)}
      {pages > 1 && <Pagination count={pages} page={page} onChange={(_, next) => setAt({ filters, page: next })} sx={{ alignSelf: 'center' }} />}
    </Stack>
  );
}

/* ------------------------------------------------------------------- forms */

export type Values = Record<string, string | boolean | string[]>;
type TextOptions = { rows?: number; help?: string; number?: boolean; type?: string };

/** The values of a form with their errors, and a control for each kind. With a `schema`, `checked()` answers the values or shows what is wrong. */
export function useFields<T extends Values>(start: T, schema?: z.ZodType<T, T>) {
  const [form, setForm] = useState<T>(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<T>) => setForm((f) => ({ ...f, ...patch }));
  const put = (key: keyof T & string, value: string | boolean | string[]) => set({ [key]: value } as Partial<T>);
  const shown = (key: keyof T & string, label: string, help?: string) => ({ label, error: !!errors[key], helperText: errors[key] ?? help });
  return {
    form, set, errors, setErrors,
    checked: (): T | null => {
      const c = check(schema!, form);
      setErrors(c.errors);
      return c.ok ? c.value : null;
    },
    text: (key: keyof T & string, label: string, { rows = 1, help, number = false, type }: TextOptions = {}) => (
      <TextField
        {...shown(key, label, help)} value={form[key]} onChange={(e) => put(key, e.target.value)} multiline={rows > 1} minRows={rows} type={type}
        slotProps={{ htmlInput: number ? { inputMode: 'decimal' } : {}, inputLabel: type ? { shrink: true } : {} }}
      />
    ),
    toggle: (key: keyof T & string, label: string) => (
      <FormControlLabel control={<Switch checked={form[key] as boolean} onChange={(e) => put(key, e.target.checked)} />} label={label} />
    ),
    pick: (key: keyof T & string, label: string, options: ReadonlyArray<readonly [string, string]>, help?: string) => (
      <TextField select {...shown(key, label, help)} value={form[key]} onChange={(e) => put(key, e.target.value)}>
        {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
      </TextField>
    ),
    /** Any number of the options. */
    many: (key: keyof T & string, label: string, options: ReadonlyArray<readonly [string, string]>, help?: string) => (
      <TextField select {...shown(key, label, help)} value={form[key]} onChange={(e) => put(key, e.target.value as unknown as string[])} slotProps={{ select: { multiple: true } }}>
        {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
      </TextField>
    ),
  };
}

/** "a, b" or one per line as a list. */
export const split = (text: string, by: RegExp = /[\n,]+/) => text.split(by).map((s) => s.trim()).filter(Boolean);

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1).replaceAll('-', ' ')}`;
/** Who an article or a note can be for, besides everybody. */
export function useAudiences(): Array<[string, string]> {
  const { org } = usePortal();
  return [['managers', 'Only owners and admins'], ...org.portals.map((p): [string, string] => [p, `People who use ${capital(p)}`])];
}
export const AUDIENCE_HELP = 'Nobody picked: everybody who may use the assistant.';
/** Who it is for, in words. */
export const audienceText = (audience: string[]) => (audience.length ? audience.map((a) => (a === 'managers' ? 'Owners and admins' : capital(a))).join(', ') : 'Everybody');

/** A moment as a `datetime-local` box holds it, and back; blank is "not set". */
export const toLocal = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const fromLocal = (text: string): string | null => (text ? new Date(text).toISOString() : null);
