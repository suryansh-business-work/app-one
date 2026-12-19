/**
 * One email template: its fields, the MJML source beside a live preview and the variables, the attachments, and
 * the actions bar (send a test, save).
 */
import {
  ApiError, Card, errorMessage, FormField, FormProblem, FormScope, FormSelect, FormSwitch, FormText, Loading, notifyError, notifySuccess, Problem, sectionPath, useChoices,
  useConfirm, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { templateSchema } from '../schemas.ts';
import { AttachmentsSection } from './AttachmentsSection.tsx';
import { deleteTemplate, getTemplate, updateTemplate, type Template, type Variable } from './api.ts';
import { MjmlPane } from './MjmlPane.tsx';
import { PreviewPane } from './PreviewPane.tsx';
import { SendTestDialog } from './SendTestDialog.tsx';

const draftOf = ({ name, audience, subject, description, active, mjml, variables }: Template) => ({ name, audience, subject, description, active, mjml, variables });

/** Preview values: the lead samples, then each declared default. */
export function previewValues(available: readonly Variable[], declared: readonly Variable[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of available) out[v.key] = v.sample;
  for (const v of declared) if (v.sample) out[v.key] = v.sample;
  return out;
}

export function TemplateEditor({ id }: Readonly<{ id: string }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const [template, setTemplate] = useState<Template | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setTemplate(await getTemplate(org.slug, id));
    } catch (e) {
      setError(e instanceof Error ? e : new Error('Loading failed'));
    }
  }, [org.slug, id]);

  useEffect(() => { void load(); }, [load]);

  const back = () => navigate(sectionPath(org.slug, 'email-templates'));

  if (error) {
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <Stack spacing={2}>
        <Box><Button startIcon={<ArrowBackIcon />} onClick={back}>Back to templates</Button></Box>
        {missing ? <Alert severity="warning">Template not found.</Alert> : <Problem error={error} retry={() => void load()} />}
      </Stack>
    );
  }
  return template ? <Editor key={template.id} first={template} back={back} /> : <Loading />;
}

function Editor({ first, back }: Readonly<{ first: Template; back: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const choices = useChoices('email-templates', 'audience');
  const [template, setTemplate] = useState(first);
  const [attaching, setAttaching] = useState(false);
  const [testing, setTesting] = useState(false);
  const form = useSchemaForm(templateSchema, {
    defaultValues: draftOf(first),
    onSubmit: async (changes) => {
      const saved = await updateTemplate(org.slug, template.id, template.version, changes);
      setTemplate(saved);
      form.reset(draftOf(saved));
      notifySuccess('Template saved');
    },
  });
  const draft = form.watch();
  const dirty = form.changed;

  // Leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const remove = async () => {
    const yes = await confirm({ title: 'Delete template', message: `Delete "${template.name}"? This cannot be undone.`, confirmLabel: 'Delete', destructive: true });
    if (!yes) return;
    try {
      await deleteTemplate(org.slug, template);
      notifySuccess('Template deleted');
      back();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Deleting failed');
    }
  };

  /** Images and attachments are saved on their own; the other unsaved edits stay. */
  const onFiles = (t: Template) => {
    setTemplate((cur) => ({ ...cur, version: t.version, images: t.images, attachments: t.attachments, updatedAt: t.updatedAt }));
  };

  const attach = async (change: { attachmentIds?: string[]; addAttachments?: string[] }) => {
    setAttaching(true);
    try {
      onFiles(await updateTemplate(org.slug, template.id, template.version, change));
      return true;
    } catch (e) {
      notifyError(errorMessage(e));
      return false;
    } finally {
      setAttaching(false);
    }
  };

  const values = previewValues(draft.audience === 'static' ? [] : template.available, draft.variables);
  const audiences = choices.options.filter((o) => ['any', 'static', template.audience].includes(o.value));

  return (
    <FormScope value={form}>
      <Stack spacing={2} sx={{ pb: 10 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Button startIcon={<ArrowBackIcon />} onClick={back}>Back to templates</Button>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700, flexGrow: 1, minWidth: 0 }} noWrap>{draft.name || 'Untitled template'}</Typography>
          <Chip size="small" label={template.slug} sx={{ fontFamily: 'monospace' }} />
        </Stack>

        <Card title="Template">
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
            <FormText name="name" size="small" label="Name" required />
            <TextField size="small" label="Slug" value={template.slug} disabled helperText="Used by code, cannot be edited" slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }} />
            <FormText name="subject" size="small" label="Subject" required hint="Variables {{ name }} are interpolated." />
            <FormSelect name="audience" size="small" label="For" options={audiences} />
            <FormText name="description" size="small" label="Description" />
            <FormSwitch name="active" label="Active" />
          </Box>
        </Card>

        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, alignItems: 'start' }}>
          <FormField<string> name="mjml">
            {({ value, onChange, error }) => <MjmlPane template={template} value={value} audience={draft.audience} error={error} onChange={onChange} onImages={onFiles} />}
          </FormField>
          <PreviewPane
            name={draft.name}
            mjml={draft.mjml}
            available={draft.audience === 'static' ? [] : template.available}
            declared={draft.variables}
            values={values}
            onDeclared={(list) => form.setValue('variables', list, { shouldDirty: true })}
          />
        </Box>

        <AttachmentsSection templateId={template.id} attachments={template.attachments} busy={attaching || form.busy} onChange={attach} />
        <FormProblem problem={form.problem} />

        <Paper elevation={3} sx={{ position: 'sticky', bottom: 16, p: 1.5, zIndex: 2 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" color={dirty ? 'warning.main' : 'text.secondary'} sx={{ flexGrow: 1 }}>
              {dirty ? 'Unsaved changes' : 'All changes saved'}
            </Typography>
            <Button color="error" onClick={() => void remove()}>Delete</Button>
            <Button variant="outlined" color="inherit" onClick={() => setTesting(true)}>Send test</Button>
            <Button variant="contained" disabled={!dirty || form.busy} onClick={() => void form.submit()}>{form.busy ? 'Saving…' : 'Save'}</Button>
          </Stack>
        </Paper>

        {testing && (
          <SendTestDialog
            templateId={template.id}
            dirty={dirty}
            variables={Object.entries(values).map(([key, sample]) => ({ key, sample }))}
            onClose={() => setTesting(false)}
          />
        )}
      </Stack>
    </FormScope>
  );
}
