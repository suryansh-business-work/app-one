/** Settings: which levels are kept and for how long, how long message logs stay, and the targets of the Monitoring page. */
import { ApiError, canManage, Card, errorMessage, Loading, notifyError, notifySuccess, Problem, SectionHeader, useApi, useConfirm, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useState, type FormEvent } from 'react';
import { saveSettings, settingsPath, type LogSettings, type Targets } from './api.ts';

const LEVELS: Array<[id: string, label: string]> = [['error', 'Errors'], ['warn', 'Warnings'], ['info', 'Info'], ['debug', 'Debug']];
const TARGETS: Array<{ key: keyof Targets; label: string; help: string; share?: boolean }> = [
  { key: 'errorsPerDay', label: 'Errors a day', help: 'At most. Empty for no target.' },
  { key: 'deliveryRate', label: 'Messages delivered (%)', help: 'At least. Empty for no target.', share: true },
  { key: 'paymentSuccess', label: 'Payments captured (%)', help: 'At least. Empty for no target.', share: true },
  { key: 'blockedPerDay', label: 'Blocked requests a day', help: 'At most. Empty for no target.' },
];

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<LogSettings>(settingsPath(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What is kept of the logs, and what you aim for." />
      {data ? <Form saved={data} reload={reload} /> : error ? <Problem error={error} retry={reload} /> : <Loading />}
    </Stack>
  );
}

/** The form as typed: every number is text until it is saved. */
type Draft = { on: Record<string, boolean>; days: Record<string, string>; messageDays: string; targets: Record<string, string> };

const round = (v: number) => String(Math.round(v * 1e6) / 1e6);
const draftOf = (s: LogSettings): Draft => ({
  on: Object.fromEntries(LEVELS.map(([id]) => [id, s.levels[id]!.on])),
  days: Object.fromEntries(LEVELS.map(([id]) => [id, String(s.levels[id]!.days)])),
  messageDays: String(s.messageDays),
  targets: Object.fromEntries(TARGETS.map(({ key, share }) => {
    const v = s.targets[key];
    return [key, v === null ? '' : round(share ? v * 100 : v)];
  })),
});
const settingsOf = (d: Draft): LogSettings => ({
  levels: Object.fromEntries(LEVELS.map(([id]) => [id, { on: d.on[id]!, days: Number(d.days[id]) }])),
  messageDays: Number(d.messageDays),
  targets: Object.fromEntries(TARGETS.map(({ key, share }) => {
    const text = d.targets[key]!;
    return [key, text === '' ? null : Number(text) / (share ? 100 : 1)];
  })) as Targets,
});

/** Does it keep anything for fewer days than before? Those logs go for good. */
function keepsLess(before: LogSettings, after: LogSettings): boolean {
  const forever = (days: number) => days || Infinity;
  return forever(after.messageDays) < forever(before.messageDays)
    || LEVELS.some(([id]) => forever(after.levels[id]!.days) < forever(before.levels[id]!.days));
}

function Form({ saved, reload }: Readonly<{ saved: LogSettings; reload: () => void }>) {
  const { org, session } = usePortal();
  const confirm = useConfirm();
  const manager = canManage(session, org);
  const [draft, setDraft] = useState(() => draftOf(saved));
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next = settingsOf(draft);
    if (keepsLess(saved, next) && !(await confirm({ title: 'Keep logs for less time?', message: 'Older logs are deleted for good at the next daily clean-up.', confirmLabel: 'Save', destructive: true }))) return;
    setBusy(true);
    setWrong({});
    try {
      await saveSettings(org.slug, next);
      notifySuccess('Saved.');
      reload();
    } catch (e) {
      if (e instanceof ApiError) setWrong(e.fields);
      notifyError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const days = (label: string, key: string, value: string, onChange: (v: string) => void) => (
    <TextField
      label={label} type="number" value={value} disabled={!manager} onChange={(e) => onChange(e.target.value)} error={Boolean(wrong[key])}
      helperText={wrong[key] ?? '0 keeps them for ever.'} slotProps={{ htmlInput: { min: 0, max: 3650, step: 1, required: true } }} sx={{ flex: '1 1 200px' }}
    />
  );
  return (
    <form onSubmit={(e) => void submit(e)} aria-label="Log settings">
      <Stack spacing={2}>
        {!manager && <Alert severity="info">Only the organization&apos;s owners and admins change these.</Alert>}
        <Card title="Logs of the apps">
          <Stack spacing={2}>
            {LEVELS.map(([id, label]) => (
              <Stack key={id} direction="row" sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <FormControlLabel
                  label={`Keep ${label.toLowerCase()}`} sx={{ flex: '1 1 160px', m: 0 }}
                  control={<Switch checked={draft.on[id]!} disabled={!manager} onChange={(e) => setDraft((d) => ({ ...d, on: { ...d.on, [id]: e.target.checked } }))} />}
                />
                {days(`${label}: days kept`, `levels.${id}`, draft.days[id]!, (v) => setDraft((d) => ({ ...d, days: { ...d.days, [id]: v } })))}
              </Stack>
            ))}
          </Stack>
        </Card>
        <Card title="Message logs">
          <Stack direction="row">{days('Messages: days kept', 'messageDays', draft.messageDays, (v) => setDraft((d) => ({ ...d, messageDays: v })))}</Stack>
        </Card>
        <Card title="Targets of the Monitoring page">
          <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>
            {TARGETS.map(({ key, label, help, share }) => (
              <TextField
                key={key} label={label} type="number" value={draft.targets[key]} disabled={!manager} error={Boolean(wrong[`targets.${key}`])}
                helperText={wrong[`targets.${key}`] ?? help} slotProps={{ htmlInput: { min: 0, max: share ? 100 : undefined, step: 'any' } }} sx={{ flex: '1 1 200px' }}
                onChange={(e) => setDraft((d) => ({ ...d, targets: { ...d.targets, [key]: e.target.value } }))}
              />
            ))}
          </Stack>
        </Card>
        {manager && <Button type="submit" variant="contained" disabled={busy} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Saving…' : 'Save'}</Button>}
      </Stack>
    </form>
  );
}
