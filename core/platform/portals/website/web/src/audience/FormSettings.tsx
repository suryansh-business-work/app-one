/** Form settings: who hears about a new message, the emails visitors and subscribers get, files and the small sum. */
import { Card, Form, FormSubmit, FormSwitch, FormText, notifySuccess, SectionHeader, useApi, useSchemaForm } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { put, siteApi, type FormSettingsAnswer } from '../api.ts';
import { Loaded, saving, useSite } from '../common.tsx';
import { formsSchema } from '../schemas.ts';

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
  const { settings, version } = answer;
  const form = useSchemaForm(formsSchema, {
    defaultValues: { ...settings, alertEmails: settings.alertEmails.join(', ') },
    onSubmit: async (values) => {
      await saving(put(org, 'forms/settings', { values, version }));
      notifySuccess('Settings saved.');
      onSaved();
    },
  });
  const [reply, welcome] = form.watch(['autoReply', 'welcome']);

  return (
    <Form form={form}>
      <Card title="New messages">
        <Stack spacing={1.5}>
          <FormText name="alertEmails" label="Tell these people by email" hint="Up to 10, separated by commas. Leave empty to tell nobody." />
          <FormSwitch name="autoReply" label="Answer every visitor by email" />
          {reply && (
            <>
              <FormText name="replySubject" label="Subject of the answer" />
              <FormText name="replyText" label="Text of the answer" hint="{name} becomes the visitor's name. An empty line starts a new paragraph." multiline minRows={4} />
            </>
          )}
        </Stack>
      </Card>
      <Card title="Newsletter">
        <Stack spacing={1.5}>
          <FormSwitch name="welcome" label="Welcome new subscribers by email" />
          {welcome && (
            <>
              <FormText name="welcomeSubject" label="Subject of the welcome" />
              <FormText name="welcomeText" label="Text of the welcome" hint="{name} becomes the subscriber's name. Each email ends with that person's own unsubscribe link." multiline minRows={4} />
            </>
          )}
        </Stack>
      </Card>
      <Card title="Files and robots">
        <Stack spacing={1.5}>
          <FormSwitch name="allowFiles" label="Visitors can attach files" />
          <Typography variant="body2" color="text.secondary">Pictures, PDFs and office files up to 10 MB. Anything else is held back: only owners and admins can download it.</Typography>
          <FormSwitch name="askQuestion" label="Ask a small sum before a form is sent" />
          <Typography variant="body2" color="text.secondary">Turn it on when robots get through. A hidden trap field and a limit per visitor are always on.</Typography>
        </Stack>
      </Card>
      <FormSubmit sx={{ alignSelf: 'flex-start' }}>Save settings</FormSubmit>
    </Form>
  );
}
