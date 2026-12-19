/**
 * "Send test email": one address and the values to use (the template's defaults filled in). Sends the saved
 * template, so unsaved changes are flagged first.
 */
import { FormDialog, FormText, notifySuccess, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Typography from '@mui/material/Typography';
import { testSchema } from '../schemas.ts';
import { sendTest } from './api.ts';

type Props = Readonly<{ templateId: string; dirty: boolean; variables: readonly { key: string; sample: string }[]; onClose: () => void }>;

export function SendTestDialog({ templateId, dirty, variables, onClose }: Props) {
  const { org, session } = usePortal();
  const form = useSchemaForm(testSchema, {
    defaultValues: { to: session.user.email, vars: [...variables] },
    onSubmit: async ({ to, vars }) => {
      const sent = await sendTest(org.slug, templateId, to, Object.fromEntries(variables.map((v, i) => [v.key, vars[i]?.sample ?? ''])));
      notifySuccess(sent.message || 'Sent');
      onClose();
    },
  });

  return (
    <FormDialog title="Send test email" submitLabel="Send" busyLabel="Sending…" form={form} onClose={onClose}>
      {dirty && <Alert severity="warning">You have unsaved changes. The test uses the saved template: save the template first to test them.</Alert>}
      <FormText name="to" label="To" type="email" hint='The test goes out with "[Test]" before the subject and the attachments.' autoFocus />
      {variables.length > 0 && <Typography variant="subtitle2">Values</Typography>}
      {variables.map((v, i) => <FormText key={v.key} name={`vars.${i}.sample`} size="small" label={`Value for ${v.key}`} />)}
    </FormDialog>
  );
}
