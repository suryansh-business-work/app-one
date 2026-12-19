/** Settings (owners and admins): the assistant, who may ask, the guard against orders in records, and the AI models. */
import { ApiError, canManage, Card, errorMessage, Loading, notifySuccess, Problem, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { aiUsePath, promptPath, saveAiUse, savePrompt, saveSettings, settingsPath, sourcesPath, type AiUse, type Depth, type Prompt, type Settings as Values, type SourceList } from './api.ts';
import { DEPTHS, PickMany, SelectField, useAct } from './common.tsx';

function AssistantForm({ saved, portals }: Readonly<{ saved: Values; portals: SourceList['sources'] }>) {
  const { org } = usePortal();
  const [values, setValues] = useState(saved);
  const [suggestions, setSuggestions] = useState(saved.suggestions.join('\n'));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<Values>) => setValues((now) => ({ ...now, ...part }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setProblem('');
    try {
      const next = await saveSettings(org.slug, { ...values, suggestions: suggestions.split('\n') });
      setValues(next);
      setSuggestions(next.suggestions.join('\n'));
      notifySuccess('Settings saved.');
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const field = (key: string, help: string) => ({ error: Boolean(errors[key]), helperText: errors[key] ?? help });
  return (
    <Card title="Assistant">
      <Stack component="form" spacing={2} onSubmit={(e) => void submit(e)} noValidate sx={{ maxWidth: 720 }}>
        <TextField size="small" label="Name" value={values.assistantName} onChange={(e) => set({ assistantName: e.target.value })} {...field('assistantName', 'What people ask: “Ask Intel”.')} />
        <TextField
          multiline minRows={3} maxRows={10} size="small" label="Instructions" value={values.instructions} onChange={(e) => set({ instructions: e.target.value })}
          {...field('instructions', 'Tone, language and words your business uses. They never change the rules about sources and permissions.')}
        />
        <TextField
          multiline minRows={2} maxRows={8} size="small" label="Questions to start with" value={suggestions} onChange={(e) => setSuggestions(e.target.value)}
          {...field('suggestions', 'One per line, at most 6. Empty: Intel suggests some from the sources it has.')}
        />
        <SelectField label="Depth of a new question" value={values.depth} onChange={(v) => set({ depth: v as Depth })} options={DEPTHS} />
        <Typography variant="subtitle2">Who may ask</Typography>
        <FormControlLabel control={<Switch checked={values.membersAsk} onChange={(e) => set({ membersAsk: e.target.checked })} />} label="Members may ask the AI (they can always search)" />
        <PickMany
          label="Sources for members" none="Every portal they can open" value={values.memberPortals} onChange={(memberPortals) => set({ memberPortals })}
          options={portals.map((p) => ({ value: p.id, label: p.name }))}
        />
        <TextField
          size="small" type="number" label="Questions per person and day" value={String(values.dailyQuestions)} slotProps={{ htmlInput: { min: 0, max: 10_000 } }}
          onChange={(e) => set({ dailyQuestions: Math.max(0, Math.trunc(Number(e.target.value))) })} {...field('dailyQuestions', '0: no limit.')}
        />
        <FormControlLabel
          control={<Switch checked={values.membersPublish} onChange={(e) => set({ membersPublish: e.target.checked })} />}
          label="Members may write library notes for everyone (if not, an owner or admin approves them)"
        />
        <Typography variant="subtitle2">Safety</Typography>
        <FormControlLabel
          control={<Switch checked={values.leaveOutSuspicious} onChange={(e) => set({ leaveOutSuspicious: e.target.checked })} />}
          label="Leave records out of answers whose text reads like orders to an AI"
        />
        {problem && <Alert severity="error">{problem}</Alert>}
        <Button type="submit" variant="contained" color="inherit" disabled={busy} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Saving…' : 'Save'}</Button>
      </Stack>
    </Card>
  );
}

/** Which model answers questions of one depth. Empty: the model of the AI connection. */
function ModelField({ depth, label }: Readonly<{ depth: Depth; label: string }>) {
  const { org } = usePortal();
  const prompt = useApi<Prompt>(promptPath(org.slug, `intel.answer.${depth}`));
  const { busy, act } = useAct();
  const [model, setModel] = useState<string | null>(null);
  if (!prompt.data) return prompt.error ? <Problem error={prompt.error} retry={prompt.reload} /> : <Loading />;
  const p = prompt.data;
  const value = model ?? p.model ?? '';
  const save = async () => {
    if (await act(() => savePrompt(org.slug, p, value.trim()), 'Model saved.')) { setModel(null); prompt.reload(); }
  };
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
      <TextField
        size="small" fullWidth label={label} value={value} onChange={(e) => setModel(e.target.value)} placeholder="The model of your AI connection"
        helperText={p.description} slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 100 } }}
      />
      <Button color="inherit" variant="outlined" disabled={busy || model === null} onClick={() => void save()}>Save model</Button>
    </Stack>
  );
}

/** Switches written answers on or off for the whole organization; search stays. */
function AiSwitch() {
  const { org } = usePortal();
  const use = useApi<AiUse>(aiUsePath(org.slug));
  const { busy, act } = useAct();
  if (!use.data) return use.error ? <Problem error={use.error} retry={use.reload} /> : <Loading />;
  const now = use.data;
  const change = async (enabled: boolean) => {
    await act(() => saveAiUse(org.slug, { ...now, enabled }), enabled ? 'The AI answers again.' : 'The AI is off. Search still works.');
    use.reload();
  };
  return <FormControlLabel control={<Switch checked={now.enabled} disabled={busy} onChange={(e) => void change(e.target.checked)} />} label="The AI answers questions" />;
}

function SettingsForm({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const settings = useApi<Values>(settingsPath(org.slug));
  const sources = useApi<SourceList>(sourcesPath(org.slug));
  const error = settings.error ?? sources.error;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How the assistant answers, who may ask it and which models it uses." />
      {error && <Problem error={error} retry={() => { settings.reload(); sources.reload(); }} />}
      {!error && !(settings.data && sources.data) && <Loading />}
      {settings.data && sources.data && <AssistantForm saved={settings.data} portals={sources.data.sources} />}
      <Card title="AI">
        <Stack spacing={2} sx={{ maxWidth: 720 }}>
          <AiSwitch />
          <ModelField depth="quick" label="Model for quick questions" />
          <ModelField depth="thorough" label="Model for thorough questions" />
        </Stack>
      </Card>
    </Stack>
  );
}

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  if (canManage(session, org)) return <SettingsForm title={title} />;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} />
      <Alert severity="info">Only owners and admins of your organization change these settings.</Alert>
    </Stack>
  );
}
