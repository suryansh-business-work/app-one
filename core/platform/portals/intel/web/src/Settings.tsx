/** Settings (owners and admins): the assistant, who may ask, the guard against orders in records, and the AI models. */
import {
  canManage, Card, Form, FormField, FormNumber, FormSelect, FormSubmit, FormSwitch, FormText, Loading, notifySuccess, Problem, rules, SectionHeader, useApi, usePortal,
  useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { aiUsePath, promptPath, saveAiUse, savePrompt, saveSettings, settingsPath, sourcesPath, type AiUse, type Depth, type Prompt, type Settings as Values, type SourceList } from './api.ts';
import { DEPTHS, PickMany, useAct } from './common.tsx';

const ids = y.array(y.string().defined()).defined();
const SETTINGS = y.object({
  assistantName: y.string().trim().required('Use 1 to 40 characters.').max(40, 'Use 1 to 40 characters.'), instructions: rules.text(2000),
  suggestions: y.array(y.string().defined()).defined().transform((_, typed: string) => typed.split('\n')),
  depth: y.string<Depth>().defined(), leaveOutSuspicious: y.boolean().defined(), membersAsk: y.boolean().defined(), memberPortals: ids,
  dailyQuestions: rules.whole(0, 10_000), membersPublish: y.boolean().defined(), sourcesOff: ids, version: y.number().defined(),
});
const typed = (saved: Values) => ({ ...saved, suggestions: saved.suggestions.join('\n') });

function AssistantForm({ saved, portals }: Readonly<{ saved: Values; portals: SourceList['sources'] }>) {
  const { org } = usePortal();
  const form = useSchemaForm(SETTINGS, {
    defaultValues: typed(saved),
    onSubmit: async (values) => {
      form.reset(typed(await saveSettings(org.slug, values)));
      notifySuccess('Settings saved.');
    },
  });
  return (
    <Card title="Assistant">
      <Form form={form} label="Assistant" sx={{ maxWidth: 720 }}>
        <FormText name="assistantName" label="Name" hint="What people ask: “Ask Intel”." />
        <FormText
          name="instructions" label="Instructions" multiline minRows={3} maxRows={10}
          hint="Tone, language and words your business uses. They never change the rules about sources and permissions."
        />
        <FormText name="suggestions" label="Questions to start with" multiline minRows={2} maxRows={8} hint="One per line, at most 6. Empty: Intel suggests some from the sources it has." />
        <FormSelect name="depth" label="Depth of a new question" options={DEPTHS} />
        <Typography variant="subtitle2">Who may ask</Typography>
        <FormSwitch name="membersAsk" label="Members may ask the AI (they can always search)" />
        <FormField<string[]> name="memberPortals">
          {({ value, onChange }) => <PickMany label="Sources for members" none="Every portal they can open" value={value} onChange={onChange} options={portals.map((p) => ({ value: p.id, label: p.name }))} />}
        </FormField>
        <FormNumber name="dailyQuestions" label="Questions per person and day" hint="0: no limit." slotProps={{ htmlInput: { min: 0, max: 10_000 } }} />
        <FormSwitch name="membersPublish" label="Members may write library notes for everyone (if not, an owner or admin approves them)" />
        <Typography variant="subtitle2">Safety</Typography>
        <FormSwitch name="leaveOutSuspicious" label="Leave records out of answers whose text reads like orders to an AI" />
        <FormSubmit sx={{ alignSelf: 'flex-start' }} />
      </Form>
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
