/** The sending rules every campaign follows: quiet hours, speed, how much one person gets, test addresses. */
import { canManage, Card, errorMessage, notifySuccess, useApi, usePortal, ApiError } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { Loading, Problem } from '../common.tsx';
import { addresses, saveSettings, settingsPath, type Settings } from './api.ts';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** The clocks in use, as minutes ahead of UTC. */
const CLOCKS = [...Array.from({ length: 27 }, (_, i) => (i - 12) * 60), -570, -210, 210, 270, 330, 345, 390, 570, 630].sort((a, b) => a - b);
export const clock = (m: number): string => {
  const a = Math.abs(m);
  return `UTC${m < 0 ? '-' : '+'}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
};

export function CampaignSettings() {
  const { org } = usePortal();
  const settings = useApi<Settings>(settingsPath(org.slug));
  if (settings.error) return <Problem error={settings.error} retry={settings.reload} />;
  if (!settings.data) return <Loading />;
  return <Form key={settings.data.version} settings={settings.data} reload={settings.reload} />;
}

type Numbers = 'emailPerMinute' | 'whatsappPerMinute' | 'cap' | 'capDays';

function Form({ settings, reload }: Readonly<{ settings: Settings; reload: () => void }>) {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const [form, setForm] = useState(settings);
  const [tests, setTests] = useState(settings.testAddresses.join('\n'));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<Settings>) => setForm((f) => ({ ...f, ...change }));
  const clocks = CLOCKS.includes(form.offset) ? CLOCKS : [...CLOCKS, form.offset];

  const save = async () => {
    setBusy(true);
    setErrors({});
    setProblem(null);
    try {
      await saveSettings(org.slug, { ...form, testAddresses: addresses(tests) });
      notifySuccess('Sending rules saved.');
      reload();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const number = (k: Numbers, label: string, helper?: string) => (
    <TextField label={label} type="number" value={form[k]} onChange={(e) => set({ [k]: Math.trunc(Number(e.target.value)) })} error={Boolean(errors[k])} helperText={errors[k] ?? helper} disabled={!manager} size="small" fullWidth />
  );
  const hour = (k: 'quietFrom' | 'quietTo', label: string) => (
    <TextField select label={label} value={form[k]} onChange={(e) => set({ [k]: Number(e.target.value) })} disabled={!manager || !form.quietOn} size="small" fullWidth>
      {HOURS.map((h) => <MenuItem key={h} value={h}>{h}:00</MenuItem>)}
    </TextField>
  );

  return (
    <Stack spacing={2} sx={{ maxWidth: 720 }}>
      {!manager && <Alert severity="info">Only managers change these rules.</Alert>}
      <Card title="Quiet hours">
        <Stack spacing={2}>
          <FormControlLabel control={<Switch checked={form.quietOn} onChange={(e) => set({ quietOn: e.target.checked })} disabled={!manager} />} label="Hold campaign messages at night; they go out in the morning" />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {hour('quietFrom', 'From')}
            {hour('quietTo', 'Until')}
            <TextField select label="Clock" value={form.offset} onChange={(e) => set({ offset: Number(e.target.value) })} disabled={!manager} size="small" fullWidth>
              {clocks.map((m) => <MenuItem key={m} value={m}>{clock(m)}</MenuItem>)}
            </TextField>
          </Stack>
        </Stack>
      </Card>
      <Card title="Limits">
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {number('emailPerMinute', 'Emails a minute', 'Slower sending looks less like spam.')}
            {number('whatsappPerMinute', 'WhatsApp messages a minute')}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {number('cap', 'Campaign messages one person may get', '0 for no limit.')}
            {number('capDays', 'In this many days')}
          </Stack>
        </Stack>
      </Card>
      <Card title="Tests and links">
        <Stack spacing={2}>
          <TextField label="Test emails go to" value={tests} onChange={(e) => setTests(e.target.value)} error={Boolean(errors.testAddresses)} helperText={errors.testAddresses ?? 'One address a line, at most 10.'} disabled={!manager} multiline minRows={2} size="small" fullWidth />
          <FormControlLabel control={<Switch checked={form.utm} onChange={(e) => set({ utm: e.target.checked })} disabled={!manager} />} label="Add the campaign's name to links, so website analytics knows where a visit came from" />
        </Stack>
      </Card>
      {problem && <Alert severity="error">{problem}</Alert>}
      {manager && <div><Button variant="contained" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</Button></div>}
    </Stack>
  );
}
