/** Form settings: who hears about a new message, the emails visitors and subscribers get, files and the small sum. */
import { ApiError, Card, check, errorMessage, SectionHeader, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { put, siteApi, type FormSettings as Settings, type FormSettingsAnswer } from '../api.ts';
import { Field, Loaded, Toggle, useSite } from '../common.tsx';
import { formsSchema, type FormsForm } from '../schemas.ts';

const formOf = (s: Settings): FormsForm => ({ ...s, alertEmails: s.alertEmails.join(', ') });

export function FormSettings({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const state = useApi<FormSettingsAnswer>(siteApi(org, 'forms/settings'));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What the website's forms take and which emails they send. Every email is listed under Emails sent." />
      <Loaded state={state}>{(data) => <Editor key={data.version ?? 0} answer={data} onSaved={state.reload} />}</Loaded>
    </Stack>
  );
}

function Editor({ answer, onSaved }: Readonly<{ answer: FormSettingsAnswer; onSaved: () => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState<FormsForm>(() => formOf(answer.settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof FormsForm>(key: K) => (value: FormsForm[K]) => { setSaved(false); setForm((f) => ({ ...f, [key]: value })); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = check(formsSchema, form);
    setErrors(checked.errors);
    setProblem(null);
    if (!checked.ok) return;
    setBusy(true);
    try {
      await put(org, 'forms/settings', { values: checked.value, version: answer.version });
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
      <Card title="New messages">
        <Stack spacing={1.5}>
          <Field label="Tell these people by email" value={form.alertEmails} onChange={set('alertEmails')} error={errors.alertEmails} help="Up to 10, separated by commas. Leave empty to tell nobody." />
          <Toggle label="Answer every visitor by email" checked={form.autoReply} onChange={set('autoReply')} />
          {form.autoReply && (
            <>
              <Field label="Subject of the answer" value={form.replySubject} onChange={set('replySubject')} error={errors.replySubject} />
              <Field label="Text of the answer" value={form.replyText} onChange={set('replyText')} error={errors.replyText} help="{name} becomes the visitor's name. An empty line starts a new paragraph." multiline rows={4} />
            </>
          )}
        </Stack>
      </Card>
      <Card title="Newsletter">
        <Stack spacing={1.5}>
          <Toggle label="Welcome new subscribers by email" checked={form.welcome} onChange={set('welcome')} />
          {form.welcome && (
            <>
              <Field label="Subject of the welcome" value={form.welcomeSubject} onChange={set('welcomeSubject')} error={errors.welcomeSubject} />
              <Field label="Text of the welcome" value={form.welcomeText} onChange={set('welcomeText')} error={errors.welcomeText} help="{name} becomes the subscriber's name. Each email ends with that person's own unsubscribe link." multiline rows={4} />
            </>
          )}
        </Stack>
      </Card>
      <Card title="Files and robots">
        <Stack spacing={1.5}>
          <Toggle label="Visitors can attach files" checked={form.allowFiles} onChange={set('allowFiles')} />
          <Typography variant="body2" color="text.secondary">Pictures, PDFs and office files up to 10 MB. Anything else is held back: only owners and admins can download it.</Typography>
          <Toggle label="Ask a small sum before a form is sent" checked={form.askQuestion} onChange={set('askQuestion')} />
          <Typography variant="body2" color="text.secondary">Turn it on when robots get through. A hidden trap field and a limit per visitor are always on.</Typography>
        </Stack>
      </Card>
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && <Alert severity="success">Settings saved.</Alert>}
      <Stack direction="row"><Button type="submit" variant="contained" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button></Stack>
    </Stack>
  );
}
