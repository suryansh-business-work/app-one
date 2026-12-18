/** Careers settings: who hears about applications and what the careers page asks of applicants. */
import { ApiError, Card, check, errorMessage, SectionHeader, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState, type FormEvent } from 'react';
import { put, siteApi, type CareerSettings as Settings, type SettingsAnswer } from '../api.ts';
import { Field, Loaded, Row, Toggle, useSite } from '../common.tsx';
import { settingsSchema, type SettingsForm } from '../schemas.ts';

export const settingsForm = (s: Settings): SettingsForm => ({
  hrEmail: s.hrEmail, hrName: s.hrName, hrPhone: s.hrPhone, countryCode: s.countryCode, defaultExpiryDays: String(s.defaultExpiryDays),
  showClosedJobs: s.showClosedJobs, showApplicantCount: s.showApplicantCount, requirePhone: s.requirePhone, requireResume: s.requireResume, notifyHr: s.notifyHr,
  confirmApplicants: s.confirmApplicants,
});

export function CareerSettings({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const state = useApi<SettingsAnswer>(siteApi(org, 'careers/settings'));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who hears about new applications and what an applicant must give." />
      <Loaded state={state}>{(data) => <SettingsEditor key={data.record?.version ?? 0} answer={data} onSaved={state.reload} />}</Loaded>
    </Stack>
  );
}

function SettingsEditor({ answer, onSaved }: Readonly<{ answer: SettingsAnswer; onSaved: () => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState<SettingsForm>(() => settingsForm(answer.settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof SettingsForm>(key: K) => (value: SettingsForm[K]) => { setSaved(false); setForm((f) => ({ ...f, [key]: value })); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = check(settingsSchema, form);
    setErrors(checked.errors);
    setProblem(null);
    if (!checked.ok) return;
    setBusy(true);
    try {
      await put(org, 'careers/settings', { values: checked.value, version: answer.record?.version });
      setSaved(true);
      onSaved();
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(error instanceof ApiError && error.status === 409 ? 'Someone else changed the settings. Reload to see their changes.' : errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack component="form" spacing={2} onSubmit={(e) => void submit(e)} noValidate>
      {!answer.record && <Alert severity="info">These are the defaults. Add the HR email and save to start receiving applications.</Alert>}
      <Card title="HR contact">
        <Stack spacing={1.5}>
          <Row>
            <Field label="HR email" value={form.hrEmail} onChange={set('hrEmail')} error={errors.hrEmail} required />
            <Field label="HR name" value={form.hrName} onChange={set('hrName')} error={errors.hrName} />
          </Row>
          <Row>
            <Field label="HR phone" value={form.hrPhone} onChange={set('hrPhone')} error={errors.hrPhone} />
            <Field label="Country code" value={form.countryCode} onChange={(v) => set('countryCode')(v.toUpperCase())} error={errors.countryCode} help="Two letters, like IN" maxLength={2} />
          </Row>
          <Toggle label="Tell HR by email about every new application" checked={form.notifyHr} onChange={set('notifyHr')} />
          <Toggle label="Tell applicants by email that their application arrived" checked={form.confirmApplicants} onChange={set('confirmApplicants')} />
        </Stack>
      </Card>
      <Card title="Careers page">
        <Stack spacing={1.5}>
          <Field label="Close new posts after (days)" type="number" value={form.defaultExpiryDays} onChange={set('defaultExpiryDays')} error={errors.defaultExpiryDays} help="0 keeps new posts open until closed" />
          <Toggle label="Show closed roles" checked={form.showClosedJobs} onChange={set('showClosedJobs')} />
          <Toggle label="Show how many people applied" checked={form.showApplicantCount} onChange={set('showApplicantCount')} />
          <Toggle label="Ask for a phone number" checked={form.requirePhone} onChange={set('requirePhone')} />
          <Toggle label="Ask for a resume" checked={form.requireResume} onChange={set('requireResume')} />
        </Stack>
      </Card>
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && <Alert severity="success">Settings saved.</Alert>}
      <Stack direction="row"><Button type="submit" variant="contained" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button></Stack>
    </Stack>
  );
}
