/** A part of the assistant's settings as a form (the kind of a setting follows from its value), and the stop buttons. */
import { type AnySchema, Card, Form, FormDialog, FormSubmit, FormSwitch, FormText, notifySuccess, StatusChip, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { saveSettings, stopAssistant, type SettingsView } from './assistantApi.ts';
import { stopSchema } from './assistantSchemas.ts';
import { useAct, DECIMAL } from './common.tsx';

export type PartProps = Readonly<{ view: SettingsView; reload: () => void }>;

/** `features.memory`, its label, and what to add to it. */
export type SettingField = [key: string, label: string, help?: string, rows?: number];
type Kept = string | number | boolean | string[];
type Nested = { [key: string]: Kept | Nested };

/** The value at `guard.strict`. */
const read = (settings: object, key: string) => key.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], settings) as Kept;
const toField = (v: Kept) => (Array.isArray(v) ? v.join('\n') : v);

/** `{ 'guard.strict': true }` as the settings have it: `{ guard: { strict: true } }`. */
function nested(flat: Array<[string, Kept]>): Nested {
  const out: Nested = {};
  for (const [key, value] of flat) {
    const [part, inner] = key.split('.') as [string, string | undefined];
    out[part] = inner ? { ...(out[part] as Nested), [inner]: value } : value;
  }
  return out;
}

/** What may be typed for a setting follows from the kind it has. */
function schemaOf(kept: Kept | Nested): AnySchema {
  if (Array.isArray(kept)) return y.array(y.string().defined()).transform((_, typed: string) => typed.split('\n').map((s) => s.trim()).filter(Boolean));
  if (typeof kept === 'object') return y.object(Object.fromEntries(Object.entries(kept).map(([key, value]) => [key, schemaOf(value)])));
  if (typeof kept === 'number') return y.number().typeError('Enter a number.').required('Enter a number.');
  return typeof kept === 'boolean' ? y.boolean() : y.string();
}

export function SettingsCard({ title, view, fields, onSaved }: Readonly<{ title: string; view: SettingsView; fields: SettingField[]; onSaved: () => void }>) {
  const { org } = usePortal();
  const flat = fields.map(([key]): [string, Kept] => [key, read(view.settings, key)]);
  const form = useSchemaForm(schemaOf(nested(flat)), {
    defaultValues: nested(flat.map(([key, kept]) => [key, toField(kept)])),
    onSubmit: async (changes) => {
      await saveSettings(org.slug, changes, view.settings.version);
      notifySuccess('Saved.');
      onSaved();
    },
  });
  return (
    <Card title={title}>
      <Form form={form} spacing={1.5}>
        {fields.map(([key, label, help, rows]) => {
          const was = read(view.settings, key);
          return typeof was === 'boolean'
            ? <FormSwitch key={key} name={key} label={label} />
            : <FormText key={key} name={key} label={label} hint={help} multiline={Boolean(rows)} minRows={rows} slotProps={typeof was === 'number' ? DECIMAL : undefined} />;
        })}
        <FormSubmit color="primary" sx={{ alignSelf: 'flex-start' }} />
      </Form>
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
  const form = useSchemaForm(stopSchema, {
    defaultValues: { why: '' },
    onSubmit: async ({ why }) => {
      await stopAssistant(org.slug, what, true, why);
      onDone();
    },
  });
  return (
    <FormDialog title={STOPS[what].ask} submitLabel="Stop" danger onClose={onClose} form={form} description="It takes effect at once, for everybody. People read your reason.">
      <FormText name="why" label="Why" />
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
