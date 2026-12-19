/**
 * Email settings: the sender name, reply-to address, signature and footer added to every email the CRM sends, with
 * the placeholders templates can use and a preview of any template filled in with sample values.
 */
import {
  Card, errorMessage, Form, FormProblem, FormText, listQuery, moduleApi, notifySuccess, type PortalRecord, SectionHeader, useApi, usePortal, useSchemaForm, withQuery,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { emailPath, renderTemplate, saveEmail, str, type EmailAnswer, type Rendered } from './api.ts';
import { Loading, Problem } from './common.tsx';
import { emailSettingsSchema } from './schemas.ts';

/** Sample values for the preview, one per placeholder. */
export const SAMPLE: Record<string, string> = {
  name: 'Asha Rao', first_name: 'Asha', company: 'Blue Cafe', email: 'asha@example.com', phone: '+91 98765 43210', city: 'Pune', area: 'Baner',
  website: 'https://example.com', stage: 'Contacted', lead_type: 'Business', owner: 'sam@example.com',
};

type List = { items: PortalRecord[]; total: number };

export function EmailSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const answer = useApi<EmailAnswer>(emailPath(org.slug));
  const templates = useApi<List>(withQuery(moduleApi(org.slug, 'email-templates'), listQuery({ pageSize: 100 })));
  const form = useSchemaForm(emailSettingsSchema, {
    defaultValues: { fromName: '', replyTo: '', signature: '', footer: '' },
    values: answer.data?.settings,
    onSubmit: async (values) => {
      await saveEmail(org.slug, { ...values, revision: answer.data!.revision });
      notifySuccess('Saved.');
      answer.reload();
    },
  });
  const [template, setTemplate] = useState('');
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = answer.data!;

  const show = async (id: string) => {
    setTemplate(id);
    setFailure(null);
    const t = templates.data?.items.find((x) => x.id === id);
    if (!t) return setPreview(null);
    try {
      setPreview(await renderTemplate(org.slug, { subject: str(t.values.subject), body: str(t.values.body), values: { ...SAMPLE, sender_name: form.getValues('fromName') } }));
    } catch (e) {
      setFailure(errorMessage(e));
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Added to every email the CRM sends: templates, broadcasts and one-off emails." actions={a.canManage ? <Button variant="contained" color="inherit" disabled={form.busy} onClick={() => void form.submit()}>{form.busy ? 'Saving…' : 'Save'}</Button> : undefined} />
      {!a.canManage && <Alert severity="info">Only owners and admins can change email settings.</Alert>}
      <Card title="Sender">
        <Form form={form} label="Sender" spacing={1.5}>
          <FormText name="fromName" label="Sender name" disabled={!a.canManage} />
          <FormText name="replyTo" label="Reply-to email" disabled={!a.canManage} />
          <FormText name="signature" label="Signature" multiline minRows={3} disabled={!a.canManage} />
          <FormText name="footer" label="Footer" multiline minRows={2} disabled={!a.canManage} />
        </Form>
      </Card>
      <Card title="Placeholders">
        <Typography variant="body2" color="text.secondary">Templates fill these per lead. Custom fields are {'{{custom.<key>}}'}; a placeholder with no value is left out.</Typography>
        <Box component="ul" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, listStyle: 'none', p: 0, mt: 1 }} aria-label="Placeholders">
          {a.variables.map((v) => <li key={v}><code>{`{{${v}}}`}</code></li>)}
        </Box>
      </Card>
      <Card title="Template preview">
        <Stack spacing={1.5}>
          <TextField select size="small" label="Template" value={template} onChange={(e) => void show(e.target.value)} sx={{ maxWidth: 320 }}>
            <MenuItem value="">Pick a template</MenuItem>
            {(templates.data?.items ?? []).map((t) => <MenuItem key={t.id} value={t.id}>{str(t.values.name)}</MenuItem>)}
          </TextField>
          <FormProblem problem={failure} />
          {preview && (
            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }} aria-label="Email preview">
              <Typography variant="subtitle2">{preview.subject}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{preview.body}</Typography>
              {preview.unknown.length > 0 && <Alert severity="warning" sx={{ mt: 1 }}>Unknown placeholders: {preview.unknown.join(', ')}</Alert>}
            </Box>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}
