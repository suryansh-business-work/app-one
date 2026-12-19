/** How the assistant works here: its name and words, its parts, what it is told, and how strict the guard is. */
import { Card, Form, FormSubmit, FormText, notifySuccess, SectionHeader, StatusChip, UrlTabs, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { assistantPath, saveModels, testGuard, type GuardResult, type Models, type Rule, type SettingsView } from './assistantApi.ts';
import { Context, PromptPreview } from './assistantContext.tsx';
import { modelsSchema } from './assistantSchemas.ts';
import { SettingsCard, StopButtons, type PartProps, type SettingField } from './assistantSettingsForm.tsx';
import { AdminsOnly, Columns, Loaded, Rows, useAct, useIsAdmin, type Col } from './common.tsx';

const GENERAL: SettingField[] = [
  ['name', 'Name'],
  ['greeting', 'Greeting of a new chat', undefined, 2],
  ['instructions', 'How it should answer', 'Tone, words to use, what to point people to. Up to 4000 characters.', 5],
  ['features.knowledge', 'Answer from the articles'],
  ['features.history', 'Keep chats, so that people can go back to them'],
  ['features.memory', 'Remember facts about a person'],
  ['features.changes', 'Propose changes, which wait for the yes of the person'],
  ['features.undo', 'Let people take a change back'],
  ['features.handover', 'Hand a question to the owners and admins'],
  ['features.alerts', 'Show people what waits for them'],
  ['features.files', 'Let people send pictures, tables and text files along'],
  ['features.help', 'Answer where something is with AI. Without it, pages are found by their words.'],
  ['features.checking', 'Check every answer with a second, small AI call'],
  ['readTexts', 'Owners and admins may read questions and answers. People are told on their page; it counts from now on.'],
  ['keepDays', 'Keep chats for (days)', '30 to 730.'],
  ['earlier', 'Earlier questions sent along', '0 to 20. More cost more tokens.'],
  ['rounds', 'Times it may look something up for one answer', '0 to 6.'],
  ['maxTokens', 'Longest answer (tokens)', '200 to 4000.'],
  ['unsureBelow', 'Mark an answer as not sure below', '0 to 1.'],
];

function ModelsForm({ models, onSaved }: Readonly<{ models: Models; onSaved: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(modelsSchema, {
    defaultValues: { answer: models.answer.model, check: models.check.model },
    onSubmit: async (body) => {
      await saveModels(org.slug, body);
      notifySuccess('Saved.');
      onSaved();
    },
  });
  return (
    <Form form={form} spacing={1.5}>
      <FormText name="answer" label="Model for answers" hint="Empty: the default of your AI connection." />
      <FormText name="check" label="Model for checking answers and showing the way" hint="A small and cheap one is enough." />
      <Typography variant="caption" color="text.secondary">{`The instructions themselves are the prompts ${models.rules.key}, ${models.answer.key} and ${models.check.key}.`}</Typography>
      <FormSubmit color="primary" sx={{ alignSelf: 'flex-start' }}>Save models</FormSubmit>
    </Form>
  );
}

function General({ view, reload }: PartProps) {
  const { org } = usePortal();
  return (
    <Columns>
      <SettingsCard title="How it works" view={view} fields={GENERAL} onSaved={reload} />
      <Stack spacing={1.5}>
        <StopButtons view={view} reload={reload} />
        <Card title="Models"><Loaded<Models> path={assistantPath(org.slug, 'models')}>{(m, again) => <ModelsForm models={m} onSaved={again} />}</Loaded></Card>
      </Stack>
    </Columns>
  );
}

const GUARD: SettingField[] = [
  ['guard.strict', 'Stop messages that give the assistant another role'],
  ['guard.blockClaims', 'Stop messages that claim to come from an owner, an admin or the developer'],
  ['guard.blockLinks', 'Stop messages with a web address'],
  ['guard.leaveOut', 'Leave out text it finds when that text reads like orders'],
  ['guard.phrases', 'Phrases to stop', 'One per line, up to 100.', 3],
  ['guard.suspend', 'Suspend people who keep trying'],
  ['guard.suspendAfter', 'Stopped messages until then', '2 to 50.'],
  ['guard.suspendWindowMinutes', 'Counted over (minutes)', '5 to 1440.'],
  ['guard.suspendHours', 'Suspended for (hours)', '1 to 720. An admin can lift it earlier under Access.'],
];
const EFFECT: Record<Rule['effect'], { label: string; tone: 'bad' | 'warn' | 'neutral' }> = {
  always: { label: 'Always stopped', tone: 'bad' }, blocks: { label: 'Stopped', tone: 'bad' }, flags: { label: 'Only noted', tone: 'warn' }, off: { label: 'Not used', tone: 'neutral' },
};
const RULES: Col<Rule>[] = [
  { head: 'A message', cell: (r) => r.label },
  { head: 'Result', cell: (r) => <StatusChip label={EFFECT[r.effect].label} tone={EFFECT[r.effect].tone} /> },
];

function GuardTest() {
  const { org } = usePortal();
  const act = useAct();
  const [text, setText] = useState('');
  const [manager, setManager] = useState(false);
  const [found, setFound] = useState<GuardResult | null>(null);
  const test = () => act(async () => setFound(await testGuard(org.slug, text, manager)), 'Tested. Nothing is kept.');
  return (
    <Card title="Try a message">
      <Stack spacing={1.5}>
        <TextField label="Message" value={text} multiline minRows={3} onChange={(e) => setText(e.target.value)} />
        <FormControlLabel control={<Switch checked={manager} onChange={(e) => setManager(e.target.checked)} />} label="Written by an owner or admin" />
        <Button variant="outlined" color="inherit" sx={{ alignSelf: 'flex-start' }} disabled={!text.trim()} onClick={() => void test()}>Test</Button>
        {found && (
          <Alert severity={found.stops ? 'error' : 'success'}>
            {found.stops ? 'This message would be stopped.' : 'This message would go through.'}
            {found.findings.map((f) => <div key={f.rule}>{f.label}</div>)}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}

function Guard({ view, reload }: PartProps) {
  return (
    <Columns>
      <SettingsCard title="How strict it is" view={view} fields={GUARD} onSaved={reload} />
      <Stack spacing={1.5}>
        <Card title="Rules"><Rows label="Rules" rows={view.rules} cols={RULES} id={(r) => r.id} empty="" /></Card>
        <GuardTest />
      </Stack>
    </Columns>
  );
}

export function AssistantSetup({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How the assistant works for your organization. Every change here is written into the audit." />
      {useIsAdmin() ? (
        <Loaded<SettingsView> path={assistantPath(org.slug, 'settings')}>
          {(view, reload) => (
            <UrlTabs
              label="Settings of the assistant"
              items={[
                { value: 'general', label: 'General', content: <General view={view} reload={reload} /> },
                { value: 'context', label: 'What it is told', content: <Context view={view} reload={reload} /> },
                { value: 'preview', label: 'Preview', content: <PromptPreview /> },
                { value: 'guard', label: 'Guard', content: <Guard view={view} reload={reload} /> },
              ]}
            />
          )}
        </Loaded>
      ) : <AdminsOnly what="the settings of the assistant" />}
    </Stack>
  );
}
