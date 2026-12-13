/**
 * Email templates: the list on the left (with how much each was used), an editor on the right with a live preview
 * through the template's fragment, its variables with sample values, and a test send to one address.
 */
import { check, Card, FormDialog, formatDateTime, SectionHeader, useApi, useDebounced, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import {
  createRecord, detectVariables, listPath, render, sendTest, str, updateRecord, usagePath, variablesOf,
  type Rendered, type TemplateUsage, type Variable,
} from './api.ts';
import { categoryLabel, Empty, Loading, Problem } from './common.tsx';
import { editorSchema, templateSchema, testSchema } from './schemas.ts';

const CATEGORIES = ['transactional', 'authentication', 'marketing', 'service', 'notification', 'support', 'billing', 'legal', 'internal'];
const STARTER = '<p>Hello {{name}},</p>\n<p></p>';

/** One line about a template's use: "Sent 3 · Skipped 1 · Failed 0", and when it last went out. */
export function usageLine(u: TemplateUsage | undefined): string {
  if (!u || u.total === 0) return 'Never used';
  const counts = `Sent ${u.sent} · Skipped ${u.skipped} · Failed ${u.failed}`;
  if (u.last_sent_at) return `${counts} · Last sent ${formatDateTime(u.last_sent_at)}`;
  return `${counts} · Never sent, last attempt ${u.last_attempt_at ? formatDateTime(u.last_attempt_at) : '—'}`;
}

type Draft = { subject: string; body: string; footerNote: string; fragment: string; active: boolean; samples: Record<string, string> };

function draftOf(t: PortalRecord): Draft {
  const vars = variablesOf(t.values.variables);
  return {
    subject: str(t.values.subject),
    body: str(t.values.body),
    footerNote: str(t.values.footerNote),
    fragment: str(t.values.fragment),
    active: t.values.active !== false,
    samples: Object.fromEntries(vars.map((v) => [v.key, v.sample ?? ''])),
  };
}

/** The variables the draft uses (the footer sentence is filled by the template itself), each with its sample. */
export function draftVariables(d: Draft): Variable[] {
  return detectVariables(`${d.subject}\n${d.body}\n${d.footerNote}`)
    .filter((k) => k !== 'footer_note')
    .map((key) => ({ key, sample: d.samples[key] ?? '' }));
}

function CreateDialog({ org, onClose, onCreated }: Readonly<{ org: string; onClose: () => void; onCreated: (r: PortalRecord) => void }>) {
  const [draft, setDraft] = useState({ name: '', description: '', category: 'transactional', subject: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const submit = async () => {
    const c = check(templateSchema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    const made = await createRecord(org, 'templates', {
      ...c.value,
      channel: 'email',
      body: STARTER,
      variables: JSON.stringify([{ key: 'name', sample: 'Asha' }]),
      // Email needs no provider approval; the status is for WhatsApp templates.
      status: 'approved',
      active: true,
    });
    onCreated(made);
  };
  return (
    <FormDialog title="New email template" submitLabel="Create" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <TextField label="Name" value={draft.name} onChange={set('name')} required error={!!errors.name} helperText={errors.name ?? 'Used by code and automations, e.g. welcome_email.'} />
      <TextField label="Description" value={draft.description} onChange={set('description')} error={!!errors.description} helperText={errors.description} />
      <TextField select label="Category" value={draft.category} onChange={set('category')} error={!!errors.category} helperText={errors.category ?? 'Decides which preference lets a person switch it off.'}>
        {CATEGORIES.map((c) => <MenuItem key={c} value={c}>{categoryLabel(c)}</MenuItem>)}
      </TextField>
      <TextField label="Subject" value={draft.subject} onChange={set('subject')} required error={!!errors.subject} helperText={errors.subject} />
    </FormDialog>
  );
}

function TestDialog({ org, template, vars, onClose }: Readonly<{ org: string; template: PortalRecord; vars: Record<string, string>; onClose: () => void }>) {
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [done, setDone] = useState<string | null>(null);
  const submit = async () => {
    const c = check(testSchema, { to });
    setError(c.errors.to);
    if (!c.ok) return;
    const res = await sendTest(org, template.id, { to: c.value.to, vars });
    setDone([res.message, ...res.warnings].join(' '));
  };
  return (
    <FormDialog
      title="Send test email"
      description="Sends the saved template, with the sample values, to one address. It is logged like any other email."
      submitLabel="Send test"
      busyLabel="Sending…"
      onSubmit={submit}
      onFieldErrors={(f) => setError(f.to)}
      onClose={onClose}
      disabled={!!done}
    >
      {done && <Alert severity="success">{done}</Alert>}
      <TextField label="To" type="email" value={to} onChange={(e) => setTo(e.target.value)} required error={!!error} helperText={error} />
    </FormDialog>
  );
}

function Editor({ org, template, fragments, usage, onSaved }: Readonly<{ org: string; template: PortalRecord; fragments: PortalRecord[]; usage?: TemplateUsage; onSaved: (r: PortalRecord) => void }>) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(template));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const saved = useMemo(() => draftOf(template), [template]);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const variables = draftVariables(draft);
  const vars = Object.fromEntries(variables.map((v) => [v.key, v.sample || `{{${v.key}}}`]));
  const settled = useDebounced(JSON.stringify({ draft, vars }), 400);

  useEffect(() => {
    const { draft: d, vars: v } = JSON.parse(settled) as { draft: Draft; vars: Record<string, string> };
    let live = true;
    render(org, { body: d.body, subject: d.subject, fragment: d.fragment || null, footerNote: d.footerNote, vars: v })
      .then((r) => { if (live) { setPreview(r); setPreviewError(null); } })
      .catch((e: unknown) => { if (live) setPreviewError(e instanceof Error ? e.message : 'The preview failed'); });
    return () => { live = false; };
  }, [org, settled]);

  const set = (k: 'subject' | 'body' | 'footerNote' | 'fragment') => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const save = async () => {
    const c = check(editorSchema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    setSaving(true);
    setSaveError(null);
    try {
      onSaved(await updateRecord(org, 'templates', template, {
        subject: c.value.subject,
        body: draft.body,
        footerNote: c.value.footerNote,
        fragment: draft.fragment || null,
        active: draft.active,
        variables: JSON.stringify(variables),
      }));
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'The template was not saved');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{str(template.values.name)}</Typography>
        <Typography variant="caption" color="text.secondary">{dirty ? 'Unsaved changes' : 'All changes saved'}</Typography>
        <Button onClick={() => setTesting(true)} disabled={dirty}>Send test email</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save'}</Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">{usageLine(usage)}</Typography>
      {saveError && <Alert severity="error">{saveError}</Alert>}
      <FormControlLabel
        control={<Switch checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />}
        label="Active"
      />
      {!draft.active && <Alert severity="warning">A switched-off template sends nothing, even when an automation asks for it. Every skipped send is logged.</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 1.5 }}>
        <Stack spacing={1.5}>
          <TextField label="Subject" value={draft.subject} onChange={set('subject')} required error={!!errors.subject} helperText={errors.subject} />
          <TextField select label="Header / footer" value={draft.fragment} onChange={set('fragment')} helperText="The fragment the body is sent between.">
            <MenuItem value="">None</MenuItem>
            {fragments.map((f) => <MenuItem key={f.id} value={f.id}>{str(f.values.name)}{f.values.active === false ? ' (off)' : ''}</MenuItem>)}
          </TextField>
          <TextField label="Footer note" value={draft.footerNote} onChange={set('footerNote')} error={!!errors.footerNote} helperText={errors.footerNote ?? 'Fills {{footer_note}} in the fragment, e.g. "You get this because you joined {{company}}."'} />
          <TextField
            label="Body (HTML)" value={draft.body} onChange={set('body')} multiline minRows={10} required
            error={!!errors.body} helperText={errors.body}
            slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'monospace', fontSize: 13 } } }}
          />
          <Card title="Variables">
            {variables.length === 0 ? (
              <Empty>No {'{{variables}}'} in the subject, body or footer note.</Empty>
            ) : (
              <Stack spacing={1}>
                <Typography variant="caption" color="text.secondary">Used for the live preview and Send test email.</Typography>
                {variables.map((v) => (
                  <TextField
                    key={v.key} size="small" label={`{{${v.key}}}`} value={v.sample}
                    onChange={(e) => setDraft((d) => ({ ...d, samples: { ...d.samples, [v.key]: e.target.value } }))}
                  />
                ))}
              </Stack>
            )}
          </Card>
        </Stack>
        <Stack spacing={1}>
          <Typography variant="caption" color="text.secondary">Preview</Typography>
          {previewError && <Alert severity="error">{previewError}</Alert>}
          {preview?.errors.map((e) => <Alert key={e} severity="error">{e}</Alert>)}
          {preview?.warnings.map((w) => <Alert key={w} severity="warning">{w}</Alert>)}
          {preview && <Typography variant="body2" sx={{ fontWeight: 600 }}>Subject: {preview.subject}</Typography>}
          <Paper variant="outlined" sx={{ overflow: 'hidden', minHeight: 360 }}>
            {preview && <Box component="iframe" title="Email preview" sandbox="" srcDoc={preview.html} sx={{ border: 0, width: '100%', height: 480, bgcolor: '#fff' }} />}
          </Paper>
        </Stack>
      </Box>
      {testing && <TestDialog org={org} template={template} vars={vars} onClose={() => setTesting(false)} />}
    </Stack>
  );
}

export function EmailTemplates({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const templates = useApi<RecordPage>(listPath(org.slug, 'templates', { channel: 'email' }, 'name'));
  const fragments = useApi<RecordPage>(listPath(org.slug, 'fragments', {}, 'name'));
  const usage = useApi<{ items: TemplateUsage[] }>(usagePath(org.slug));
  const [chosen, setChosen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [local, setLocal] = useState<Record<string, PortalRecord>>({});
  const items = (templates.data?.items ?? []).map((t) => local[t.id] ?? t);
  const created = Object.values(local).filter((r) => !items.some((t) => t.id === r.id));
  const all = [...items, ...created];
  const selected = all.find((t) => t.id === chosen) ?? null;
  const usageOf = (t: PortalRecord) => usage.data?.items.find((u) => u.slug === str(t.values.name));
  const keep = (r: PortalRecord) => setLocal((l) => ({ ...l, [r.id]: r }));

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="HTML emails sent between a fragment's header and footer. Counts come from the email log, test sends included."
        actions={<Button variant="contained" onClick={() => setCreating(true)}>New email template</Button>}
      />
      {templates.error && <Problem error={templates.error} retry={templates.reload} />}
      {templates.loading && !templates.data && <Loading />}
      {templates.data && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '280px 1fr' }, gap: 2, alignItems: 'start' }}>
          <Paper variant="outlined">
            {all.length === 0 ? (
              <Box sx={{ px: 2 }}><Empty>No templates yet.</Empty></Box>
            ) : (
              <List dense aria-label="Email templates">
                {all.map((t) => (
                  <ListItemButton key={t.id} selected={t.id === chosen} onClick={() => setChosen(t.id)}>
                    <ListItemText
                      primary={`${str(t.values.name)}${t.values.active === false ? ' (off)' : ''}`}
                      secondary={`${categoryLabel(str(t.values.category))} · ${usageOf(t)?.total ?? 0} sends recorded`}
                    />
                  </ListItemButton>
                ))}
              </List>
            )}
          </Paper>
          {selected ? (
            <Editor key={`${selected.id}/${selected.version}`} org={org.slug} template={selected} fragments={fragments.data?.items ?? []} usage={usageOf(selected)} onSaved={keep} />
          ) : (
            <Empty>Select a template from the left.</Empty>
          )}
        </Box>
      )}
      {creating && (
        <CreateDialog
          org={org.slug}
          onClose={() => setCreating(false)}
          onCreated={(r) => { keep(r); setChosen(r.id); setCreating(false); }}
        />
      )}
    </Stack>
  );
}
