/** Careers settings: who hears about applications and what the careers page asks of applicants. */
import { Card, Form, FormNumber, FormSubmit, FormSwitch, FormText, notifySuccess, SectionHeader, useApi, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import { put, siteApi, type CareerSettings as Settings, type SettingsAnswer } from '../api.ts';
import { Loaded, Row, saving, useSite } from '../common.tsx';
import { settingsSchema } from '../schemas.ts';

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
  const { settings, record } = answer;
  const form = useSchemaForm(settingsSchema, {
    defaultValues: { ...settings, defaultExpiryDays: String(settings.defaultExpiryDays) },
    onSubmit: async (values) => {
      await saving(put(org, 'careers/settings', { values, version: record?.version }));
      notifySuccess('Settings saved.');
      onSaved();
    },
  });

  return (
    <Form form={form}>
      {!record && <Alert severity="info">These are the defaults. Add the HR email and save to start receiving applications.</Alert>}
      <Card title="HR contact">
        <Stack spacing={1.5}>
          <Row>
            <FormText name="hrEmail" label="HR email" required />
            <FormText name="hrName" label="HR name" />
          </Row>
          <Row>
            <FormText name="hrPhone" label="HR phone" />
            <FormText name="countryCode" label="Country code" hint="Two letters, like IN" onChange={(v) => form.setValue('countryCode', v.toUpperCase(), { shouldDirty: true })} slotProps={{ htmlInput: { maxLength: 2 } }} />
          </Row>
          <FormSwitch name="notifyHr" label="Tell HR by email about every new application" />
          <FormSwitch name="confirmApplicants" label="Tell applicants by email that their application arrived" />
        </Stack>
      </Card>
      <Card title="Careers page">
        <Stack spacing={1.5}>
          <FormNumber name="defaultExpiryDays" label="Close new posts after (days)" hint="0 keeps new posts open until closed" />
          <FormSwitch name="showClosedJobs" label="Show closed roles" />
          <FormSwitch name="showApplicantCount" label="Show how many people applied" />
          <FormSwitch name="requirePhone" label="Ask for a phone number" />
          <FormSwitch name="requireResume" label="Ask for a resume" />
        </Stack>
      </Card>
      <FormSubmit sx={{ alignSelf: 'flex-start' }}>Save settings</FormSubmit>
    </Form>
  );
}
