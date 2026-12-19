/**
 * Email settings › Incoming: emails of people the CRM knows go to their lead's Communications by themselves; here an
 * owner or admin chooses the inboxes whose unknown senders become leads (none until chosen).
 */
import { Card, Form, FormAutocomplete, FormSubmit, Loading, notifySuccess, Problem, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Typography from '@mui/material/Typography';
import { inboxesSchema } from '../../schemas.ts';
import { incomingPath, saveIncoming, type IncomingMail as Settings } from '../../api.ts';

export function IncomingMail() {
  const { org } = usePortal();
  const answer = useApi<Settings>(incomingPath(org.slug));
  const saved = { leadInboxes: answer.data?.leadInboxes ?? [] };
  const form = useSchemaForm(inboxesSchema, {
    defaultValues: saved,
    values: saved,
    onSubmit: async ({ leadInboxes }) => {
      const now = await saveIncoming(org.slug, { leadInboxes, revision: answer.data!.revision });
      notifySuccess(now.leadInboxes.length > 0 ? 'Saved. New people who write there become leads.' : 'Saved. Nobody becomes a lead by writing.');
      answer.reload();
    },
  });

  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  if (!answer.data) return <Loading label="Loading incoming email settings" />;
  const { canManage, inboxes } = answer.data;

  return (
    <Card title="Incoming emails">
      <Form form={form} sx={{ alignItems: 'flex-start' }}>
        <Typography variant="body2" color="text.secondary">
          An email to an inbox connected in Integrations goes to the Communications of the lead it is from. Automatic replies and your own team are left out.
        </Typography>
        <FormAutocomplete
          name="leadInboxes" label="Inboxes that make new leads" multiple freeSolo disabled={!canManage} options={inboxes.map((value) => ({ value, label: value }))}
          hint="Everybody new who writes to one of these becomes a lead. Leave it empty to only keep emails of people you know."
        />
        {canManage && <FormSubmit>Save inboxes</FormSubmit>}
      </Form>
    </Card>
  );
}
