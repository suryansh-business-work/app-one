import { Card, formatDateTime, Loading, Problem, request, SectionHeader, useApi, useConfirm, usePortal, ApiError } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { at, type Settings as Values } from './api.ts';
import { useAct } from './common.tsx';

type Answer = { settings: Values; mayEdit: boolean };

/** Stops every workflow where it is, or lets them go on. */
export function PauseAll({ org, paused, by, since, may, onChanged }: Readonly<{
  org: string; paused: boolean; by: string; since: string | null; may: boolean; onChanged: () => void;
}>) {
  const confirm = useConfirm();
  const { busy, act } = useAct();
  const go = async () => {
    const ask = { title: 'Pause every workflow?', message: 'Runs stop where they are and nothing new starts, until someone resumes them.', confirmLabel: 'Pause everything', destructive: true };
    if (!paused && !(await confirm(ask))) return;
    await act(() => request(at(org, `flow-settings/${paused ? 'resume-all' : 'pause-all'}`), { method: 'POST' }), paused ? 'Workflows go on' : 'Everything is paused');
    onChanged();
  };
  const button = may && <Button size="small" color={paused ? 'inherit' : 'error'} variant="outlined" disabled={busy} onClick={() => void go()}>{paused ? 'Resume everything' : 'Pause everything'}</Button>;
  if (paused) return <Alert severity="warning" action={button}>{`Every workflow is paused${since ? ` since ${formatDateTime(since)}` : ''} by ${by}.`}</Alert>;
  return button || null;
}

const NUMBERS = [
  ['maxParallelRuns', 'Runs at the same time', 'More wait in line.'],
  ['maxRunsPerDay', 'Runs in 24 hours', 'Of all workflows together. Tests do not count.'],
  ['maxStepsPerRun', 'Steps in one run', 'Ends a run that goes round and round.'],
  ['maxTokensPerRun', 'AI tokens in one run', 'Keeps the cost of one run in hand.'],
  ['approvalHours', 'Time to answer a question (hours)', 'Unless the step says otherwise.'],
  ['retentionDays', 'Keep runs for (days)', 'Older runs are removed with what they held.'],
] as const;
const LISTS = [
  ['askFirst', 'Ask before changing', 'Portals, one per line, such as finance. A run stops and asks an owner or admin before it changes a record there.'],
  ['blocked', 'Never change', 'Portals or portal.module, one per line, such as hr or finance.payments.'],
  ['allowedHosts', 'Web addresses a run may call', 'One per line, such as api.example.com. Empty: any public address.'],
] as const;

function Form({ org, answer, onSaved }: Readonly<{ org: string; answer: Answer; onSaved: () => void }>) {
  const [form, setForm] = useState(answer.settings);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, act } = useAct();
  const off = !answer.mayEdit;
  const set = (patch: Partial<Values>) => setForm({ ...form, ...patch });
  const save = async () => {
    setErrors({});
    const done = await act(async () => {
      try {
        return await request(at(org, 'flow-settings'), { method: 'PUT', body: form });
      } catch (error) {
        if (error instanceof ApiError) setErrors(error.fields);
        throw error;
      }
    }, 'Saved');
    if (done) onSaved();
  };
  return (
    <>
      <Card title="Limits">
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 1.5 }}>
          {NUMBERS.map(([key, label, help]) => (
            <TextField key={key} type="number" size="small" label={label} value={form[key]} disabled={off} error={Boolean(errors[key])} helperText={errors[key] ?? help} onChange={(e) => set({ [key]: Number(e.target.value) })} />
          ))}
        </Box>
      </Card>
      <Card title="Safety">
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 1.5 }}>
          {LISTS.map(([key, label, help]) => (
            <TextField key={key} size="small" multiline minRows={3} label={label} value={form[key].join('\n')} disabled={off} error={Boolean(errors[key])} helperText={errors[key] ?? help} onChange={(e) => set({ [key]: e.target.value.split('\n') })} />
          ))}
        </Box>
      </Card>
      <Card title="Emails">
        <Stack>
          <FormControlLabel control={<Switch checked={form.notifyApprovals} disabled={off} onChange={(_, on) => set({ notifyApprovals: on })} />} label="Tell people when a run asks them something" />
          <FormControlLabel control={<Switch checked={form.notifyFailures} disabled={off} onChange={(_, on) => set({ notifyFailures: on })} />} label="Tell the owner when a run that started on its own fails" />
        </Stack>
      </Card>
      {!off && <Button variant="contained" color="inherit" disabled={busy || form === answer.settings} onClick={() => void save()} sx={{ alignSelf: 'flex-start' }}>Save</Button>}
    </>
  );
}

/** The organization's rules for every workflow. */
export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<Answer>(at(org.slug, 'flow-settings'));
  const s = data?.settings;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Limits, safety and emails for every workflow of the organization." />
      {error ? <Problem error={error} retry={reload} /> : !data || !s ? <Loading /> : (
        <>
          <Box><PauseAll org={org.slug} paused={s.paused} by={s.pausedBy} since={s.pausedAt} may={data.mayEdit} onChanged={reload} /></Box>
          <Form key={s.version} org={org.slug} answer={data} onSaved={reload} />
        </>
      )}
    </Stack>
  );
}
