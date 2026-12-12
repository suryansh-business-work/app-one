/**
 * Email settings: the sender name, reply-to address, signature and footer added to every email the CRM sends, with
 * the placeholders templates can use and a preview of any template filled in with sample values.
 */
import { Card, check, listQuery, moduleApi, SectionHeader, useApi, usePortal, withQuery, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { emailPath, renderTemplate, saveEmail, str, type EmailAnswer, type EmailSettings as Settings, type Rendered } from './api.ts';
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
  const [draft, setDraft] = useState<Settings>({ fromName: '', replyTo: '', signature: '', footer: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [template, setTemplate] = useState('');
  const [preview, setPreview] = useState<Rendered | null>(null);

  useEffect(() => {
    if (answer.data) setDraft(answer.data.settings);
  }, [answer.data]);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = answer.data!;
  const field = (key: keyof Settings, label: string, extra: object = {}) => (
    <TextField size="small" label={label} value={draft[key]} disabled={!a.canManage} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} error={Boolean(errors[key])} helperText={errors[key]} {...extra} />
  );

  const save = async () => {
    setNotice(null);
    const c = check(emailSettingsSchema, draft);
    if (!c.ok) return setErrors(c.errors);
    setErrors({});
    setBusy(true);
    try {
      await saveEmail(org.slug, { ...c.value, revision: a.revision });
      setNotice({ severity: 'success', text: 'Saved.' });
      answer.reload();
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : 'Saving failed' });
    } finally {
      setBusy(false);
    }
  };

  const show = async (id: string) => {
    setTemplate(id);
    const t = templates.data?.items.find((x) => x.id === id);
    if (!t) return setPreview(null);
    try {
      setPreview(await renderTemplate(org.slug, { subject: str(t.values.subject), body: str(t.values.body), values: { ...SAMPLE, sender_name: draft.fromName } }));
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : 'The preview failed' });
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Added to every email the CRM sends: templates, broadcasts and one-off emails." actions={a.canManage ? <Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button> : undefined} />
      {!a.canManage && <Alert severity="info">Only owners and admins can change email settings.</Alert>}
      {notice && <Alert severity={notice.severity} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      <Card title="Sender">
        <Stack spacing={1.5}>
          {field('fromName', 'Sender name')}
          {field('replyTo', 'Reply-to email')}
          {field('signature', 'Signature', { multiline: true, minRows: 3 })}
          {field('footer', 'Footer', { multiline: true, minRows: 2 })}
        </Stack>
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
