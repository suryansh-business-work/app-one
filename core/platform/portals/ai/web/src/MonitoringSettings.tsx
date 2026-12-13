import { ApiError, Card, check, errorMessage, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { monitoringPath, saveMonitoring, str, type MonitoringView } from './api.ts';
import { AdminsOnly, Loading, Problem, useIsAdmin } from './common.tsx';
import { monitoringSchema, type MonitoringForm } from './schemas.ts';

function formOf(v: MonitoringView): MonitoringForm {
  const x = v.values;
  return {
    chipEnabled: x.chipEnabled !== false,
    chipLabel: str(x.chipLabel),
    dialogTitle: str(x.dialogTitle),
    dialogIntro: str(x.dialogIntro),
    dialogPoints: str(x.dialogPoints),
    dialogFootnote: str(x.dialogFootnote),
    dismissLabel: str(x.dismissLabel),
    scanModel: str(x.scanModel),
    imagePromptText: v.imagePromptText,
  };
}

/** What people see on upload screens, as they will see it. */
function Preview({ form }: Readonly<{ form: MonitoringForm }>) {
  const points = form.dialogPoints.split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <Stack spacing={1} aria-label="Preview" role="region">
      <Typography variant="caption" color="text.secondary">Preview</Typography>
      {form.chipEnabled ? <Chip label={form.chipLabel || 'AI checks uploads'} size="small" sx={{ alignSelf: 'flex-start' }} /> : <Typography variant="body2" color="text.secondary">The notice is hidden.</Typography>}
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Typography variant="h2" component="h3" gutterBottom>{form.dialogTitle || 'How uploaded images are checked'}</Typography>
        {form.dialogIntro && <Typography variant="body2" gutterBottom>{form.dialogIntro}</Typography>}
        {points.length > 0 && <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{points.map((p) => <li key={p}><Typography variant="body2">{p}</Typography></li>)}</Box>}
        {form.dialogFootnote && <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>{form.dialogFootnote}</Typography>}
        <Button size="small" variant="contained" sx={{ mt: 1 }} tabIndex={-1}>{form.dismissLabel || 'Got it'}</Button>
      </Paper>
    </Stack>
  );
}

/** Upload monitoring: the notice people see about AI checks of their images, the model, and the prompt the check sends. */
export function MonitoringSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const { data, error, reload } = useApi<MonitoringView>(admin ? monitoringPath(org.slug) : null);
  const [edited, setForm] = useState<MonitoringForm | null>(null);
  const form = edited ?? (data ? formOf(data) : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (event: FormEvent, form: MonitoringForm) => {
    event.preventDefault();
    const c = check(monitoringSchema, form);
    setErrors(c.errors);
    setStatus(null);
    if (!c.ok) return;
    setBusy(true);
    try {
      const saved = await saveMonitoring(org.slug, { ...c.value, scanModel: c.value.scanModel || null });
      setForm(formOf(saved));
      setStatus({ ok: true, text: 'Monitoring settings saved.' });
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      setStatus({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const text = (form: MonitoringForm, key: Exclude<keyof MonitoringForm, 'chipEnabled'>, label: string, rows = 1, help?: string) => (
    <TextField
      label={label} value={form[key]} multiline={rows > 1} minRows={rows}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      error={!!errors[key]} helperText={errors[key] ?? help}
    />
  );

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The notice people see about AI checks of their uploads, and the prompt the check sends." />
      {!admin ? <AdminsOnly what="monitoring settings" /> : error ? <Problem error={error} retry={reload} /> : !form ? <Loading /> : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 360px' }, gap: 2, alignItems: 'start' }}>
          <Card>
            <Stack component="form" spacing={1.5} onSubmit={(e) => void save(e, form)} noValidate>
              <FormControlLabel control={<Switch checked={form.chipEnabled} onChange={(e) => setForm({ ...form, chipEnabled: e.target.checked })} />} label="Show the notice on upload screens" />
              {text(form, 'chipLabel', 'Notice label', 1, 'Up to 80 characters.')}
              {text(form, 'dialogTitle', 'Title of the explanation')}
              {text(form, 'dialogIntro', 'Introduction', 3)}
              {text(form, 'dialogPoints', 'Points', 4, 'One per line, up to 12.')}
              {text(form, 'dialogFootnote', 'Footnote', 2)}
              {text(form, 'dismissLabel', 'Close button')}
              {text(form, 'scanModel', 'Model', 1, 'The model the image check runs on.')}
              {text(form, 'imagePromptText', 'Image check prompt', 6, 'Kept in the prompt library as monitoring.image-check. It must ask for JSON: { "risk": "low" | "medium" | "high", "summary": "…" }.')}
              {status && <Alert severity={status.ok ? 'success' : 'error'}>{status.text}</Alert>}
              <Button type="submit" variant="contained" disabled={busy} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Saving…' : 'Save'}</Button>
            </Stack>
          </Card>
          <Card><Preview form={form} /></Card>
        </Box>
      )}
    </Stack>
  );
}
