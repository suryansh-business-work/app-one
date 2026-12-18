import { Card, check, errorMessage, ApiError, SectionHeader, useApi, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useState, type FormEvent } from 'react';
import { listPath, num, saveRecord } from './api.ts';
import { AdminsOnly, Loading, Problem, useIsAdmin } from './common.tsx';
import { settingsSchema, toNumber, type SettingsForm } from './schemas.ts';

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function formOf(r: PortalRecord | null): SettingsForm {
  const v = r?.values ?? {};
  return {
    enabled: v.enabled !== false,
    period: (['day', 'week', 'month'] as const).find((p) => p === v.period) ?? 'month',
    defaultPersonUsd: String(num(v.defaultPersonUsd) ?? 5),
    defaultPersonTokens: num(v.defaultPersonTokens) === null ? '' : String(num(v.defaultPersonTokens)),
    defaultChannelUsd: String(num(v.defaultChannelUsd) ?? 5),
    exemptFeatures: list(v.exemptFeatures).join(', '),
    emailAdmins: v.emailAdmins !== false,
    emailPeople: v.emailPeople !== false,
    alertEmails: list(v.alertEmails).join(', '),
    utcOffsetMinutes: String(num(v.utcOffsetMinutes) ?? 330),
    keepCallsDays: String(num(v.keepCallsDays) ?? 180),
    keepTexts: v.keepTexts === true,
  };
}

const split = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

/** How limits work for the whole organization: on or off, the period, the defaults, exempt features, alerts and the time zone periods are counted in. */
export function LimitSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const { data, error, reload } = useApi<RecordPage>(admin ? listPath(org.slug, 'limit-settings') : null);
  const current = data?.items.find((r) => r.values.name === 'default') ?? data?.items[0] ?? null;
  const [edited, setForm] = useState<SettingsForm | null>(null);
  const form = edited ?? (data ? formOf(current) : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (event: FormEvent, form: SettingsForm) => {
    event.preventDefault();
    const c = check(settingsSchema, form);
    setErrors(c.errors);
    setStatus(null);
    if (!c.ok) return;
    setBusy(true);
    try {
      await saveRecord(org.slug, 'limit-settings', {
        name: 'default',
        enabled: c.value.enabled,
        period: c.value.period,
        defaultPersonUsd: Number(c.value.defaultPersonUsd),
        defaultPersonTokens: toNumber(c.value.defaultPersonTokens),
        defaultChannelUsd: Number(c.value.defaultChannelUsd),
        exemptFeatures: split(c.value.exemptFeatures),
        emailAdmins: c.value.emailAdmins,
        emailPeople: c.value.emailPeople,
        alertEmails: split(c.value.alertEmails),
        utcOffsetMinutes: Number(c.value.utcOffsetMinutes),
        keepCallsDays: Number(c.value.keepCallsDays),
        keepTexts: c.value.keepTexts,
      }, current);
      setStatus({ ok: true, text: 'Settings saved.' });
      reload();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      setStatus({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const field = (form: SettingsForm, key: 'defaultPersonUsd' | 'defaultPersonTokens' | 'defaultChannelUsd' | 'exemptFeatures' | 'alertEmails' | 'utcOffsetMinutes' | 'keepCallsDays', label: string, help?: string) => (
    <TextField label={label} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} error={!!errors[key]} helperText={errors[key] ?? help} />
  );
  const toggle = (form: SettingsForm, key: 'enabled' | 'emailAdmins' | 'emailPeople' | 'keepTexts', label: string) => (
    <FormControlLabel control={<Switch checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />} label={label} />
  );

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The defaults every person and channel gets, how periods are counted, and how long calls are kept." />
      {!admin ? <AdminsOnly what="limit settings" /> : error ? <Problem error={error} retry={reload} /> : !form ? <Loading /> : (
        <Card>
          <Stack component="form" spacing={1.5} onSubmit={(e) => void save(e, form)} noValidate sx={{ maxWidth: 560 }}>
            {toggle(form, 'enabled', 'Stop calls when an allowance is used up')}
            <TextField select label="Period" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value as SettingsForm['period'] })}>
              <MenuItem value="day">Day</MenuItem>
              <MenuItem value="week">Week (Monday to Sunday)</MenuItem>
              <MenuItem value="month">Month</MenuItem>
            </TextField>
            {field(form, 'defaultPersonUsd', 'USD per person', 'Everyone without a limit of their own.')}
            {field(form, 'defaultPersonTokens', 'Tokens per person', 'Empty: no token limit.')}
            {field(form, 'defaultChannelUsd', 'USD for web, mobile and portals, each')}
            {field(form, 'exemptFeatures', 'Features never stopped', 'Feature keys separated by commas, e.g. support.reply')}
            {toggle(form, 'emailAdmins', 'Email admins when someone is stopped')}
            {toggle(form, 'emailPeople', 'Email people when they are stopped')}
            {field(form, 'alertEmails', 'Also alert', 'Email addresses separated by commas.')}
            {field(form, 'utcOffsetMinutes', 'Minutes from UTC', 'When days start: 330 for India, 0 for UTC, -300 for New York in winter.')}
            {field(form, 'keepCallsDays', 'Keep the call log for (days)', 'Older calls are deleted every night; 35 to 730 days.')}
            {toggle(form, 'keepTexts', 'Keep prompts and answers')}
            {form.keepTexts && <Alert severity="warning">Admins can read what people asked and what the AI answered. These texts may hold personal data.</Alert>}
            {status && <Alert severity={status.ok ? 'success' : 'error'}>{status.text}</Alert>}
            <Button type="submit" variant="contained" disabled={busy} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Saving…' : 'Save settings'}</Button>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
