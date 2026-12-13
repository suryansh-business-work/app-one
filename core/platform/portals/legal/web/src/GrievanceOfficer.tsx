/**
 * The grievance officer the organization publishes: name, email, phone and address. Everyone sees it; owners and
 * admins change it.
 */
import { Card, check, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useEffect, useState } from 'react';
import { api, str, type Officer } from './api.ts';
import { Loading, Problem, useManager } from './common.tsx';
import { officerSchema } from './schemas.ts';

type Draft = { name: string; email: string; phone: string; address: string };

export function GrievanceOfficer({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const current = useApi<Officer>(api.officer(org.slug));
  const [draft, setDraft] = useState<Draft>({ name: '', email: '', phone: '', address: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const officer = current.data?.officer ?? null;

  useEffect(() => {
    if (!officer) return;
    setDraft({ name: str(officer.values.name), email: str(officer.values.email), phone: str(officer.values.phone), address: str(officer.values.address) });
  }, [officer]);

  if (current.loading && !current.data) return <Loading />;
  if (current.error && !current.data) return <Problem error={current.error} retry={current.reload} />;

  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const field = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth disabled={!manager} {...extra} />
  );
  const save = async () => {
    setMessage(null);
    const checked = check(officerSchema, draft);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await api.saveOfficer(org.slug, { ...checked.value, version: officer?.version });
      setMessage({ ok: true, text: 'Grievance officer saved.' });
      current.reload();
    } catch (e) {
      const fields = (e as { fields?: Record<string, string> }).fields;
      if (fields && Object.keys(fields).length) setErrors(fields);
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who people can raise a grievance with. Published wherever the organization lists its grievance officer." />
      {!officer && <Alert severity="warning">No grievance officer is published yet.</Alert>}
      {!manager && <Alert severity="info">Only owners and admins can change the grievance officer.</Alert>}
      <Card>
        <Stack spacing={1.5} component="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            {field('name', 'Name')}
            {field('email', 'Email')}
            {field('phone', 'Phone')}
          </Stack>
          {field('address', 'Address', { multiline: true, minRows: 3 })}
          {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
          {manager && (
            <Button type="submit" variant="contained" color="inherit" disabled={busy} sx={{ alignSelf: 'flex-start' }}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}
