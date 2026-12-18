/** What holds for every bot: the words people stop and start messages with, and how long bots stay quiet for a person. */
import { ApiError, errorMessage, Loading, notifySuccess, Problem, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { paths, saveSettings, type BotSettings } from './api.ts';
import { useIsAdmin, WordsInput } from './common.tsx';

function SettingsForm({ saved }: Readonly<{ saved: BotSettings }>) {
  const { org } = usePortal();
  const readOnly = !useIsAdmin();
  const [form, setForm] = useState(saved);
  const [hours, setHours] = useState(String(saved.takeoverHours));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErrors({});
    setProblem(null);
    if (hours.trim() === '' || Number.isNaN(Number(hours))) {
      setErrors({ takeoverHours: 'Enter a number of hours.' });
      return;
    }
    setBusy(true);
    try {
      setForm(await saveSettings(org.slug, { ...form, takeoverHours: Number(hours) }));
      notifySuccess('The settings are saved.');
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      setProblem(err instanceof ApiError && err.status === 409 ? 'Somebody else changed the settings. Open the page again and make your change.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack component="form" aria-label="Settings" spacing={2} sx={{ maxWidth: 640 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <WordsInput
        label="Words that stop messages" value={form.stopWords} disabled={readOnly} onChange={(v) => setForm({ ...form, stopWords: v })} error={errors.stopWords}
        help="When one is the whole message, the person gets nothing more from any bot."
      />
      <TextField
        size="small" label="Answer to them" value={form.stopText} disabled={readOnly} onChange={(e) => setForm({ ...form, stopText: e.target.value })} multiline minRows={2}
        error={!!errors.stopText} helperText={errors.stopText ?? 'Empty sends no answer.'}
      />
      <WordsInput
        label="Words that start messages again" value={form.startWords} disabled={readOnly} onChange={(v) => setForm({ ...form, startWords: v })} error={errors.startWords}
      />
      <TextField
        size="small" label="Answer to those" value={form.startText} disabled={readOnly} onChange={(e) => setForm({ ...form, startText: e.target.value })} multiline minRows={2}
        error={!!errors.startText} helperText={errors.startText ?? 'Empty sends no answer.'}
      />
      <TextField
        size="small" type="number" label="Bots stay quiet after a person answers (hours)" value={hours} disabled={readOnly} onChange={(e) => setHours(e.target.value)}
        error={!!errors.takeoverHours} helperText={errors.takeoverHours ?? '0: until the chat is given back. A bot can have its own hours.'}
      />
      {problem && <Alert severity="error">{problem}</Alert>}
      {!readOnly && <Button type="submit" size="small" variant="contained" disabled={busy} sx={{ alignSelf: 'flex-start' }}>Save</Button>}
    </Stack>
  );
}

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<BotSettings>(paths.settings(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What holds for every bot of this organization." />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : <SettingsForm saved={data} />}
    </Stack>
  );
}
