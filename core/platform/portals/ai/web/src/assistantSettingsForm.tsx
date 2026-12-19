/** A part of the assistant's settings as a form (the kind of a setting follows from its value), and the stop buttons. */
import { ApiError, Card, errorMessage, FormDialog, StatusChip, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { saveSettings, stopAssistant, type SettingsView } from './assistantApi.ts';
import { split, useFields, type Values } from './assistantParts.tsx';
import { stopSchema } from './assistantSchemas.ts';
import { useAct } from './common.tsx';

export type PartProps = Readonly<{ view: SettingsView; reload: () => void }>;

/** `features.memory`, its label, and what to add to it. */
export type SettingField = [key: string, label: string, help?: string, rows?: number];
type Kept = string | number | boolean | string[];

/** The value at `guard.strict`. */
const read = (settings: object, key: string) => key.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], settings) as Kept;
const toField = (v: Kept) => (Array.isArray(v) ? v.join('\n') : typeof v === 'number' ? String(v) : v);
/** What is typed, as the kind the setting has. */
const fromField = (was: Kept, v: Values[string]): Kept => {
  if (Array.isArray(was)) return split(v as string, /\n+/);
  return typeof was === 'number' ? Number(v) : v;
};

/** `{ 'guard.strict': true }` as the settings have it: `{ guard: { strict: true } }`. */
function nested(flat: Array<[string, Kept]>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of flat) {
    const [part, inner] = key.split('.') as [string, string | undefined];
    out[part] = inner ? { ...(out[part] as object), [inner]: value } : value;
  }
  return out;
}

export function SettingsCard({ title, view, fields, onSaved }: Readonly<{ title: string; view: SettingsView; fields: SettingField[]; onSaved: () => void }>) {
  const { org } = usePortal();
  const f = useFields<Values>(Object.fromEntries(fields.map(([key]) => [key, toField(read(view.settings, key))])));
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const flat = fields.map(([key]): [string, Kept] => [key, fromField(read(view.settings, key), f.form[key]!)]);
    const odd = flat.filter(([, v]) => Number.isNaN(v)).map(([key]) => [key, 'Enter a number.']);
    f.setErrors(Object.fromEntries(odd));
    if (odd.length) return;
    setBusy(true);
    try {
      await saveSettings(org.slug, nested(flat), view.settings.version);
      setStatus({ ok: true, text: 'Saved.' });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) f.setErrors(err.fields);
      setStatus({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={title}>
      <Stack component="form" spacing={1.5} onSubmit={(e) => void save(e)} noValidate>
        {fields.map(([key, label, help, rows]) => {
          const was = read(view.settings, key);
          return <Stack key={key}>{typeof was === 'boolean' ? f.toggle(key, label) : f.text(key, label, { help, rows, number: typeof was === 'number' })}</Stack>;
        })}
        {status && <Alert severity={status.ok ? 'success' : 'error'}>{status.text}</Alert>}
        <Button type="submit" variant="contained" disabled={busy} sx={{ alignSelf: 'flex-start' }}>Save</Button>
      </Stack>
    </Card>
  );
}

/* ------------------------------------------------------------ stop buttons */

const STOPS = {
  all: { label: 'The assistant', ask: 'Stop the assistant?', on: 'Answers questions', off: 'Stopped for everybody' },
  changes: { label: 'Changes', ask: 'Stop changes?', on: 'May propose changes', off: 'Only answers, changes nothing' },
} as const;
type What = keyof typeof STOPS;

function StopDialog({ what, onDone, onClose }: Readonly<{ what: What; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const f = useFields({ why: '' }, stopSchema);
  return (
    <FormDialog
      title={STOPS[what].ask} submitLabel="Stop" danger onClose={onClose} onFieldErrors={f.setErrors}
      description="It takes effect at once, for everybody. People read your reason."
      onSubmit={async () => {
        const v = f.checked();
        if (!v) return;
        await stopAssistant(org.slug, what, true, v.why);
        onDone();
      }}
    >
      {f.text('why', 'Why')}
    </FormDialog>
  );
}

/** Stops the assistant, or only its changes, for everybody at once. */
export function StopButtons({ view, reload }: PartProps) {
  const { org } = usePortal();
  const act = useAct();
  const [asking, setAsking] = useState<What | null>(null);
  const s = view.settings;
  const start = async (what: What) => {
    if (await act(() => stopAssistant(org.slug, what, false, ''), 'Started again.')) reload();
  };
  const row = (what: What, stopped: boolean, why: string) => (
    <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
      <Typography variant="body2" sx={{ flexGrow: 1 }}>{stopped ? `${STOPS[what].label}: ${why}` : STOPS[what].label}</Typography>
      <StatusChip label={stopped ? STOPS[what].off : STOPS[what].on} tone={stopped ? 'bad' : 'good'} />
      {stopped
        ? <Button size="small" variant="outlined" color="inherit" aria-label={`Start again: ${STOPS[what].label}`} onClick={() => void start(what)}>Start again</Button>
        : <Button size="small" variant="outlined" color="error" aria-label={`Stop: ${STOPS[what].label}`} onClick={() => setAsking(what)}>Stop</Button>}
    </Stack>
  );
  return (
    <Card title="Stop buttons">
      <Stack spacing={1.5}>
        {row('all', s.stopped, s.stopReason)}
        {row('changes', s.changesStopped, s.changesReason)}
      </Stack>
      {asking && <StopDialog what={asking} onClose={() => setAsking(null)} onDone={() => { setAsking(null); reload(); }} />}
    </Card>
  );
}
