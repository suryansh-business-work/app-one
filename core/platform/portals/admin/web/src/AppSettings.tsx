/**
 * App settings: how dates, times and money read across the organization's apps, the youngest age that may sign up,
 * and which portals appear in chat and in the apps menu. One record per organization, created on the first save.
 */
import { Card, check, errorMessage, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { appSettingsPath, list, num, saveSettings, str, type SettingsAnswer } from './api.ts';
import { Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
import { appSettingsSchema } from './schemas.ts';

const DATE_PRESETS = ['dd MMM yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd', 'EEE, dd MMM yyyy'];
const TIME_PRESETS = ['hh:mm a', 'HH:mm', 'h:mm a', 'HH:mm:ss'];
/** The usual ones first, then every time zone the browser knows. */
export const TIME_ZONES = [...new Set([
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'UTC', ...Intl.supportedValuesOf('timeZone'),
])];
const WEEK: Record<string, string> = { monday: 'Monday', sunday: 'Sunday', saturday: 'Saturday' };

/** A sample of a date format, enough to see what it means (EEE, dd, d, MMMM, MMM, MM, yyyy; hh, h, HH, mm, ss, a). */
export function sample(pattern: string, at = new Date(2026, 2, 7, 14, 5, 9)): string {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const pad = (n: number) => String(n).padStart(2, '0');
  const h12 = at.getHours() % 12 || 12;
  const tokens: Record<string, string> = {
    EEE: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][at.getDay()]!, yyyy: String(at.getFullYear()), MMMM: months[at.getMonth()]!, MMM: months[at.getMonth()]!.slice(0, 3), MM: pad(at.getMonth() + 1),
    dd: pad(at.getDate()), d: String(at.getDate()), HH: pad(at.getHours()), hh: pad(h12), h: String(h12), mm: pad(at.getMinutes()),
    ss: pad(at.getSeconds()), a: at.getHours() < 12 ? 'AM' : 'PM',
  };
  return pattern.replace(/EEE|yyyy|MMMM|MMM|MM|dd|d|HH|hh|h|mm|ss|a/g, (t) => tokens[t]!);
}

export function AppSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const answer = useApi<SettingsAnswer>(appSettingsPath(org.slug));
  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  return <Form title={title} answer={answer.data ?? { record: null }} />;
}

type Draft = { dateFormat: string; timeFormat: string; timeZone: string; currency: string; weekStart: string; minSignupAge: string; chatPortals: string[]; appsPortals: string[] };

function Form({ title, answer }: Readonly<{ title: string; answer: SettingsAnswer }>) {
  const { org, session } = usePortal();
  const manager = useManager();
  const [record, setRecord] = useState(answer.record);
  const dates = answer.presets?.date ?? DATE_PRESETS;
  const times = answer.presets?.time ?? TIME_PRESETS;
  const [draft, setDraft] = useState<Draft>(() => {
    const v = record?.values ?? {};
    const all = session.apps.map((a) => a.id);
    return {
      dateFormat: str(v.dateFormat) || 'dd MMM yyyy',
      timeFormat: str(v.timeFormat) || 'hh:mm a',
      timeZone: str(v.timeZone) || 'Asia/Kolkata',
      currency: str(v.currency) || 'INR',
      weekStart: str(v.weekStart) || 'monday',
      minSignupAge: String(num(v.minSignupAge) ?? answer.defaults?.minSignupAge ?? 18),
      chatPortals: record ? list(v.chatPortals) : all,
      appsPortals: record ? list(v.appsPortals) : all,
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (key: keyof Draft) => text((value) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  });
  const toggle = (key: 'chatPortals' | 'appsPortals', id: string) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: d[key].includes(id) ? d[key].filter((p) => p !== id) : [...d[key], id] }));
  };

  const save = async () => {
    setProblem(null);
    const age = draft.minSignupAge.trim() === '' ? Number.NaN : Number(draft.minSignupAge);
    const checked = check(appSettingsSchema, { ...draft, currency: draft.currency.trim().toUpperCase(), minSignupAge: age });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    setBusy(true);
    try {
      const out = await saveSettings(appSettingsPath(org.slug), { name: 'App settings', ...checked.value }, record?.version ?? null);
      setRecord(out.record);
      setSaved(true);
    } catch (error) {
      const fields = (error as { fields?: Record<string, string> }).fields;
      if (fields && Object.keys(fields).length) setErrors(fields);
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const formatField = (key: 'dateFormat' | 'timeFormat', label: string, presets: string[]) => (
    <TextField
      label={label}
      value={draft[key]}
      onChange={set(key)}
      error={Boolean(errors[key])}
      helperText={errors[key] ?? `Reads as ${sample(draft[key])}`}
      size="small"
      fullWidth
      disabled={!manager}
      slotProps={{ htmlInput: { list: `${key}-presets` } }}
    />
  );
  const portals = (key: 'chatPortals' | 'appsPortals', label: string) => (
    <Card title={label}>
      <FormGroup row>
        {session.apps.map((a) => (
          <FormControlLabel key={a.id} label={a.name} control={<Checkbox size="small" checked={draft[key].includes(a.id)} disabled={!manager} onChange={() => toggle(key, a.id)} />} />
        ))}
      </FormGroup>
    </Card>
  );

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Formats and defaults every app of the organization uses."
        actions={manager && <Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save settings'}</Button>}
      />
      {!manager && <ReadOnly />}
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && <Alert severity="success">Settings saved.</Alert>}
      <Card title="Dates, times and money">
        <Stack spacing={1.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {formatField('dateFormat', 'Date format', dates)}
            {formatField('timeFormat', 'Time format', times)}
          </Stack>
          <datalist id="dateFormat-presets">{dates.map((p) => <option key={p} value={p} />)}</datalist>
          <datalist id="timeFormat-presets">{times.map((p) => <option key={p} value={p} />)}</datalist>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <Autocomplete
              fullWidth
              disableClearable
              size="small"
              options={[...new Set([draft.timeZone, ...TIME_ZONES])]}
              value={draft.timeZone}
              disabled={!manager}
              onChange={(_, timeZone) => {
                setSaved(false);
                setDraft((d) => ({ ...d, timeZone }));
              }}
              renderInput={(params) => <TextField {...params} label="Time zone" error={Boolean(errors.timeZone)} helperText={errors.timeZone ?? 'Type a city to find it.'} />}
            />
            <TextField label="Currency" value={draft.currency} onChange={set('currency')} error={Boolean(errors.currency)} helperText={errors.currency} size="small" fullWidth disabled={!manager} />
            <TextField select label="Week starts on" value={draft.weekStart} onChange={set('weekStart')} size="small" fullWidth disabled={!manager}>
              {Object.entries(WEEK).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
            </TextField>
          </Stack>
        </Stack>
      </Card>
      <Card title="Sign-up">
        <Stack spacing={1}>
          <TextField label="Youngest age to sign up" value={draft.minSignupAge} onChange={set('minSignupAge')} error={Boolean(errors.minSignupAge)} helperText={errors.minSignupAge} size="small" sx={{ maxWidth: 240 }} disabled={!manager} slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
          <Typography variant="caption" color="text.secondary">People younger than this cannot create an account.</Typography>
        </Stack>
      </Card>
      {portals('chatPortals', 'Portals in chat')}
      {portals('appsPortals', 'Portals in the apps menu')}
    </Stack>
  );
}
