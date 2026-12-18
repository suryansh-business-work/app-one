/**
 * One email template: its fields, the MJML source beside a live preview and the variables, the attachments, and
 * the actions bar (send a test, save). Duncit's `EditorPage` with `useEmailTemplateEditor`.
 */
import { ApiError, Card, Loading, notifyError, notifySuccess, Problem, sectionPath, useChoices, useConfirm, usePortal } from '@dashapp/platform-ui';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AttachmentsSection } from './AttachmentsSection.tsx';
import { deleteTemplate, getTemplate, updateTemplate, type Template, type TemplateChange, type Variable } from './api.ts';
import { MjmlPane } from './MjmlPane.tsx';
import { PreviewPane } from './PreviewPane.tsx';
import { SendTestDialog } from './SendTestDialog.tsx';

type Draft = { name: string; slug: string; audience: string; subject: string; description: string; active: boolean; mjml: string; variables: Variable[] };

const draftOf = (t: Template): Draft => ({
  name: t.name, slug: t.slug, audience: t.audience, subject: t.subject, description: t.description, active: t.active, mjml: t.mjml, variables: t.variables,
});

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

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
  const confirm = useConfirm();
  const choices = useChoices('email-templates', 'audience');
  const [template, setTemplate] = useState<Template | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const t = await getTemplate(org.slug, id);
      setTemplate(t);
      setDraft(draftOf(t));
    } catch (e) {
      setError(e instanceof Error ? e : new Error('Loading failed'));
    }
  }, [org.slug, id]);

  useEffect(() => { void load(); }, [load]);

  const dirty = useMemo(() => Boolean(template && draft && !same(draftOf(template), draft)), [template, draft]);
  const back = () => navigate(sectionPath(org.slug, 'email-templates'));

  // Leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (error) {
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <Stack spacing={2}>
        <Box><Button startIcon={<ArrowBackIcon />} onClick={back}>Back to templates</Button></Box>
        {missing ? <Alert severity="warning">Template not found.</Alert> : <Problem error={error} retry={() => void load()} />}
      </Stack>
    );
  }
  if (!template || !draft) return <Loading />;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value });

  /** Saves `changes` (the draft by default); answers the saved template. */
  const save = async (changes?: TemplateChange): Promise<Template | null> => {
    const body: TemplateChange = changes ?? {
      name: draft.name, audience: draft.audience, subject: draft.subject, description: draft.description, active: draft.active,
      mjml: draft.mjml, variables: draft.variables,
    };
    const next: Record<string, string> = {};
    if (!changes) {
      if (!draft.name.trim()) next.name = 'Name is required.';
      if (!draft.subject.trim()) next.subject = 'Subject is required.';
      if (!draft.mjml.trim()) next.mjml = 'The MJML is empty.';
    }
    setErrors(next);
    if (Object.keys(next).length) return null;
    setSaving(true);
    try {
      const t = await updateTemplate(org.slug, id, template.version, body);
      setTemplate(t);
      setDraft(changes ? { ...draft, ...draftOf(t), ...pick(draft, changes) } : draftOf(t));
      if (!changes) notifySuccess('Template saved');
      return t;
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      notifyError(e instanceof Error ? e.message : 'Saving failed');
      return null;
    } finally {
      setSaving(false);
    }
  };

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

  /** A change saved on its own (attachments, images) keeps the other unsaved edits. */
  const pick = (d: Draft, changes: TemplateChange): Partial<Draft> => {
    const keep: Partial<Draft> = { ...d };
    for (const k of Object.keys(changes)) delete (keep as Record<string, unknown>)[k];
    return keep;
  };

  const onFiles = (t: Template) => {
    setTemplate((cur) => ({ ...cur!, version: t.version, images: t.images, attachments: t.attachments, updatedAt: t.updatedAt }));
  };

  const values = previewValues(draft.audience === 'static' ? [] : template.available, draft.variables);
  const audiences = choices.options.filter((o) => ['any', 'static', template.audience].includes(o.value));

  return (
    <Stack spacing={2} sx={{ pb: 10 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Button startIcon={<ArrowBackIcon />} onClick={back}>Back to templates</Button>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700, flexGrow: 1, minWidth: 0 }} noWrap>{draft.name || 'Untitled template'}</Typography>
        <Chip size="small" label={template.slug} sx={{ fontFamily: 'monospace' }} />
      </Stack>

      <Card title="Template">
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
          <TextField size="small" label="Name" required value={draft.name} onChange={(e) => set('name', e.target.value)} error={Boolean(errors.name)} helperText={errors.name} />
          <TextField size="small" label="Slug" value={draft.slug} disabled helperText="Used by code, cannot be edited" slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }} />
          <TextField size="small" label="Subject" required value={draft.subject} onChange={(e) => set('subject', e.target.value)} error={Boolean(errors.subject)} helperText={errors.subject ?? 'Variables {{ name }} are interpolated.'} />
          <TextField size="small" select label="For" value={draft.audience} onChange={(e) => set('audience', e.target.value)}>
            {audiences.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
          <TextField size="small" label="Description" value={draft.description} onChange={(e) => set('description', e.target.value)} error={Boolean(errors.description)} helperText={errors.description} />
          <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => set('active', e.target.checked)} />} label="Active" />
        </Box>
      </Card>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, alignItems: 'start' }}>
        <MjmlPane
          template={template}
          value={draft.mjml}
          audience={draft.audience}
          error={errors.mjml}
          onChange={(m) => set('mjml', m)}
          onImages={onFiles}
        />
        <PreviewPane
          name={draft.name}
          mjml={draft.mjml}
          available={draft.audience === 'static' ? [] : template.available}
          declared={draft.variables}
          values={values}
          onDeclared={(list) => set('variables', list)}
        />
      </Box>

      <AttachmentsSection
        templateId={template.id}
        attachments={template.attachments}
        busy={saving}
        onChange={async (change: { attachmentIds?: string[]; addAttachments?: string[] }) => {
          const t = await save(change);
          if (t) onFiles(t);
          return Boolean(t);
        }}
      />

      <Paper elevation={3} sx={{ position: 'sticky', bottom: 16, p: 1.5, zIndex: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="body2" color={dirty ? 'warning.main' : 'text.secondary'} sx={{ flexGrow: 1 }}>
            {dirty ? 'Unsaved changes' : 'All changes saved'}
          </Typography>
          <Button color="error" onClick={() => void remove()}>Delete</Button>
          <Button variant="outlined" color="inherit" onClick={() => setTesting(true)}>Send test</Button>
          <Button variant="contained" disabled={!dirty || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</Button>
        </Stack>
      </Paper>

      {testing && (
        <SendTestDialog
          templateId={id}
          dirty={dirty}
          variables={Object.keys(values).length ? Object.entries(values).map(([key, sample]) => ({ key, sample })) : []}
          onClose={() => setTesting(false)}
        />
      )}
    </Stack>
  );
}

