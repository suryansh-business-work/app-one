/**
 * How Legal runs: the ways people may sign, how long they have, reminders, who is alerted, and which pages and forms
 * anyone can open without signing in. Owners and admins change it; the team reads it.
 */
import { Card, errorMessage, notifySuccess, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { ApiError } from '@dashapp/platform-ui';
import { ApiKeys } from './ApiKeys.tsx';
import { api, type LegalSettings, type SettingsAnswer } from './api.ts';
import { Loading, Problem, useDraft, useManager, useOptions } from './common.tsx';
import { addresses } from './Signing.tsx';

type Flag = { [K in keyof LegalSettings]: LegalSettings[K] extends boolean ? K : never }[keyof LegalSettings];

const SIGNING: Array<[Flag, string]> = [
  ['allowDraw', 'Draw a signature'],
  ['allowType', 'Type a signature'],
  ['allowUpload', 'Upload a picture of a signature'],
];
const PUBLIC: Array<[Flag, string, string]> = [
  ['publicPages', 'Published policies and the grievance officer', 'Consent forms are never listed.'],
  ['publicGrievances', 'A form to raise a grievance', 'The person gets its number and the officer by email.'],
  ['publicAppeals', 'A form to appeal a decision', 'One appeal at a time about the same thing.'],
  ['publicRequests', 'A form to ask legal for something', 'It lands in Requests to legal.'],
  ['publicReports', 'A form to report content', 'It lands in Reported content.'],
];

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const loaded = useApi<SettingsAnswer>(api.settings(org.slug));
  const manager = useManager();
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      {loaded.error && <Problem error={loaded.error} retry={loaded.reload} />}
      {!loaded.data && !loaded.error && <Loading />}
      {loaded.data && <SettingsForm loaded={loaded.data} />}
      {loaded.data && manager && <ApiKeys />}
    </Stack>
  );
}

function SettingsForm({ loaded }: Readonly<{ loaded: SettingsAnswer }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [saved, setSaved] = useState(loaded);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const s = loaded.settings;
  const { draft, errors, setErrors, put, text } = useDraft({
    ...s, alertEmails: s.alertEmails.join('\n'), expiryDays: String(s.expiryDays), reminderDays: String(s.reminderDays), renewalDays: String(s.renewalDays),
  });
  const toggle = (key: Flag, label: string) => (
    <FormControlLabel key={key} control={<Switch checked={draft[key]} onChange={(e) => put(key, e.target.checked)} disabled={!manager} />} label={label} />
  );
  const days = (key: 'expiryDays' | 'reminderDays' | 'renewalDays', label: string, helperText: string) =>
    text(key, label, { type: 'number', helperText, disabled: !manager });
  const reasons = useOptions('reports', 'reason').filter((o) => o.value !== 'other');
  const open = PUBLIC.some(([key]) => saved.settings[key]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    setErrors({});
    const whole = (v: string) => Math.round(Number(v));
    try {
      setSaved(await api.saveSettings(org.slug, {
        ...draft, alertEmails: addresses(draft.alertEmails), expiryDays: whole(draft.expiryDays), reminderDays: whole(draft.reminderDays), renewalDays: whole(draft.renewalDays),
      }, saved.version));
      notifySuccess('Settings saved.');
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setProblem(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <Stack component="form" spacing={2} noValidate onSubmit={(e) => void save(e)} sx={{ maxWidth: 840 }}>
      {!manager && <Alert severity="info">Only owners and admins can change these.</Alert>}
      <Card title="Signing">
        <Stack spacing={2}>
          <Stack component="fieldset" sx={{ border: 0, m: 0, p: 0 }}>
            <Typography component="legend" variant="body2" color="text.secondary">People may sign in these ways</Typography>
            {SIGNING.map(([key, label]) => toggle(key, label))}
            {errors.allowDraw && <FormHelperText error>{errors.allowDraw}</FormHelperText>}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            {days('expiryDays', 'Days to answer', 'How long a link to sign or accept works.')}
            {days('reminderDays', 'Remind every (days)', 'At most five times. 0 never reminds.')}
          </Stack>
        </Stack>
      </Card>
      <Card title="Emails">
        <Stack spacing={2}>
          {text('alertEmails', 'Alert addresses', { multiline: true, minRows: 3, disabled: !manager, helperText: 'Told about new grievances, appeals, requests and reports, and about what is due with nobody named. One on each line.' })}
          {days('renewalDays', 'Warn before a contract ends (days)', 'Its reminder address is emailed, else the alert addresses.')}
          {toggle('receipts', 'Email people what they accepted')}
        </Stack>
      </Card>
      <Card title="Open to everyone">
        <Stack spacing={1}>
          <Typography variant="body2" color="text.secondary">Anyone with the address can use what is switched on here, without an account.</Typography>
          {PUBLIC.map(([key, label, help]) => (
            <Box key={key}>
              {toggle(key, label)}
              <FormHelperText sx={{ mt: 0, ml: 6 }}>{help}</FormHelperText>
            </Box>
          ))}
          {open && <Typography variant="body2">Your public page: <Link href={saved.publicUrl} target="_blank" rel="noreferrer" sx={{ overflowWrap: 'anywhere' }}>{saved.publicUrl}</Link></Typography>}
        </Stack>
      </Card>
      <Card title="Reports of content">
        <Stack component="fieldset" sx={{ border: 0, m: 0, p: 0 }}>
          <Typography component="legend" variant="body2" color="text.secondary">Reasons people must explain, besides “something else”</Typography>
          <Box>
            {reasons.map((r) => (
              <FormControlLabel
                key={r.value} label={r.label}
                control={<Checkbox
                  checked={draft.detailsReasons.includes(r.value)} disabled={!manager}
                  onChange={(e) => put('detailsReasons', e.target.checked ? [...draft.detailsReasons, r.value] : draft.detailsReasons.filter((v) => v !== r.value))}
                />}
              />
            ))}
          </Box>
        </Stack>
      </Card>
      {problem && <Alert severity="error">{problem}</Alert>}
      {manager && <Box><Button type="submit" variant="contained" color="inherit" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button></Box>}
    </Stack>
  );
}
