/**
 * Email templates: the list on the left (with how much each was used), an editor on the right with a live preview
 * through the template's fragment, written in HTML or made of blocks, its variables with sample values, an AI writer, and a test send to one address.
 * Ready-made templates can be added, and put back as they were after a change.
 */
import {
  canManage, Card, check, CodeEditor, errorMessage, FormDialog, formatDateTime, HtmlPreview, notifySuccess, SectionHeader, useApi, useConfirm, useDebounced, usePortal,
  type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import {
  createRecord, detectVariables, listPath, render, sendTest, str, updateRecord, usagePath, variablesOf,
  type Rendered, type RenderInput, type TemplateUsage, type Variable,
} from './api.ts';
import { categoryLabel, Empty, Loading, Problem } from './common.tsx';
import { draftEmail, installStarters, libraryPath, removeRecord, resetToOriginal, type Library } from './deskApi.ts';
import { useRecords } from './records.ts';
import { designOf, firstDesign } from './design.ts';
import { EmailDesigner } from './EmailDesigner.tsx';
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

/** `design` is the JSON of its blocks; empty when the body is written in HTML. */
type Draft = { subject: string; body: string; design: string; footerNote: string; fragment: string; active: boolean; samples: Record<string, string> };

function draftOf(t: PortalRecord): Draft {
  const vars = variablesOf(t.values.variables);
  return {
    subject: str(t.values.subject),
    body: str(t.values.body),
    design: designOf(str(t.values.design)) ? str(t.values.design) : '',
    footerNote: str(t.values.footerNote),
    fragment: str(t.values.fragment),
    active: t.values.active !== false,
    samples: Object.fromEntries(vars.map((v) => [v.key, v.sample ?? ''])),
  };
}

/** The variables the draft uses (the footer sentence is filled by the template itself), each with its sample. */
export function draftVariables(d: Draft): Variable[] {
  return detectVariables(`${d.subject}\n${d.design || d.body}\n${d.footerNote}`)
    .filter((k) => k !== 'footer_note')
    .map((key) => ({ key, sample: d.samples[key] ?? '' }));
}

/** A draft as it is saved: what counts as a change, and what autosave has already tried. */
const snapshot = (d: Draft) => JSON.stringify([d.subject.trim(), d.design || d.body.trim(), d.footerNote.trim(), d.fragment, d.active, draftVariables(d)]);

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

/** Asks the AI for a subject and body; nothing is saved until the person saves the template. */
function WriterDialog({ org, category, draft, onWritten, onClose }: Readonly<{ org: string; category: string; draft: Draft; onWritten: (subject: string, body: string, samples: Record<string, string>) => void; onClose: () => void }>) {
  const [instruction, setInstruction] = useState('');
  const [error, setError] = useState<string | undefined>();
  const submit = async () => {
    setError(undefined);
    const a = await draftEmail(org, { instruction, category, subject: draft.subject, body: draft.body });
    onWritten(a.subject, a.body, Object.fromEntries(a.variables.map((v) => [v.key, v.sample ?? ''])));
  };
  return (
    <FormDialog title="Write with AI" description={`The AI sees this template as it is now. Read what it wrote before you save.${draft.design ? ' It writes HTML, which takes the place of the blocks.' : ''}`} submitLabel="Write" busyLabel="Writing…" onSubmit={submit} onFieldErrors={(f) => setError(f.instruction)} onClose={onClose}>
      <TextField label="What should the email say?" value={instruction} onChange={(e) => setInstruction(e.target.value)} required multiline minRows={3} error={!!error} helperText={error ?? 'For example: shorter and friendlier, or: tell people their booking is confirmed, with the date and place.'} />
    </FormDialog>
  );
}

/** The ready-made templates: the ones not here yet can be added. */
function StarterDialog({ org, library, onAdded, onClose }: Readonly<{ org: string; library: Library; onAdded: () => void; onClose: () => void }>) {
  const [chosen, setChosen] = useState(() => library.items.filter((i) => !i.id).map((i) => i.name));
  const submit = async () => {
    const { added } = await installStarters(org, chosen);
    notifySuccess(`${added.length} template${added.length === 1 ? '' : 's'} added.`);
    onAdded();
  };
  const state = (i: Library['items'][number]) => (i.id ? (i.changed ? ' Added, changed since.' : ' Added.') : '');
  return (
    <FormDialog title="Ready-made templates" description="Common emails and WhatsApp messages to start from. Change them as you like; each can be put back as it was." submitLabel="Add" busyLabel="Adding…" disabled={chosen.length === 0} onSubmit={submit} onClose={onClose}>
      <Stack>
        {library.items.map((i) => (
          <FormControlLabel
            key={i.name} disabled={!!i.id} label={`${i.name} (${i.channel === 'email' ? 'Email' : 'WhatsApp'}): ${i.description}${state(i)}`}
            control={<Checkbox checked={!!i.id || chosen.includes(i.name)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, i.name] : c.filter((n) => n !== i.name)))} />}
          />
        ))}
      </Stack>
    </FormDialog>
  );
}

/** What the preview shows: the blocks when it has any, else the HTML. */
const inputOf = (d: Draft, vars: Record<string, string>): RenderInput => ({
  ...(d.design ? { design: designOf(d.design)!, body: '' } : { body: d.body }),
  subject: d.subject, fragment: d.fragment || null, footerNote: d.footerNote, vars,
});

type EditorProps = Readonly<{
  org: string; template: PortalRecord; fragments: PortalRecord[]; usage?: TemplateUsage; manager: boolean;
  /** It is a ready-made template that was changed. */
  resettable: boolean;
  autosave: boolean; onAutosave: (on: boolean) => void;
  onSaved: (r: PortalRecord) => void; onReset: (r: PortalRecord) => void; onDeleted: () => void;
}>;

function Editor({ org, template, fragments, usage, manager, resettable, autosave, onAutosave, onSaved, onReset, onDeleted }: EditorProps) {
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Draft>(() => draftOf(template));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [writing, setWriting] = useState(false);
  const now = snapshot(draft);
  const dirty = snapshot(draftOf(template)) !== now;
  const variables = draftVariables(draft);
  const vars = Object.fromEntries(variables.map((v) => [v.key, v.sample || `{{${v.key}}}`]));
  const settled = useDebounced(JSON.stringify({ draft, vars }), 400);

  useEffect(() => {
    const { draft: d, vars: v } = JSON.parse(settled) as { draft: Draft; vars: Record<string, string> };
    let live = true;
    render(org, inputOf(d, v))
      .then((r) => { if (live) { setPreview(r); setPreviewError(null); } })
      .catch((e: unknown) => { if (live) setPreviewError(errorMessage(e)); });
    return () => { live = false; };
  }, [org, settled]);

  const set = (k: 'subject' | 'footerNote' | 'fragment') => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const save = async () => {
    const c = check(editorSchema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    setSaving(true);
    setSaveError(null);
    try {
      onSaved(await updateRecord(org, 'templates', template, {
        subject: c.value.subject,
        // The server writes the body of one made of blocks.
        ...(draft.design ? { design: draft.design } : { design: null, body: draft.body }),
        footerNote: c.value.footerNote,
        fragment: draft.fragment || null,
        active: draft.active,
        variables: JSON.stringify(variables),
      }));
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  // Saves once there is a pause in typing; a text that was refused is not tried again until it changes.
  const typed = useDebounced(now, 1200);
  const tried = useRef<string | null>(null);
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    if (!autosave || !dirty || saving || typed !== now || tried.current === now) return;
    tried.current = now;
    void latest.current();
  }, [autosave, dirty, saving, typed, now]);

  const name = str(template.values.name);
  const act = async (question: Parameters<typeof confirm>[0], work: () => Promise<void>) => {
    if (!(await confirm({ ...question, destructive: true }))) return;
    setSaveError(null);
    try {
      await work();
    } catch (e) {
      setSaveError(errorMessage(e));
    }
  };
  const reset = () => act({ title: `Put ${name} back as it was?`, message: 'Your changes to this template are lost.', confirmLabel: 'Put back' }, async () => onReset(await resetToOriginal(org, 'templates', template.id)));
  const remove = () => act({ title: `Delete ${name}?`, message: 'What sends this template stops sending it. The email log stays.', confirmLabel: 'Delete' }, async () => {
    await removeRecord(org, 'templates', template);
    onDeleted();
  });

  const toBlocks = () => act({ title: 'Make it with blocks?', message: 'It starts with a heading and a text. The HTML it has now is replaced when you save.', confirmLabel: 'Use blocks' }, async () => {
    setDraft((d) => ({ ...d, design: JSON.stringify(firstDesign(d.subject)) }));
  });
  const toHtml = () => act({ title: 'Go on in HTML?', message: 'You get the HTML of these blocks to change by hand. The blocks are gone when you save.', confirmLabel: 'Use HTML' }, async () => {
    const { body } = await render(org, inputOf(draft, vars));
    setDraft((d) => ({ ...d, body: body!, design: '' }));
  });
  const design = designOf(draft.design);

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{name}</Typography>
        <Typography variant="caption" color="text.secondary">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}</Typography>
        {manager && <Button color="error" onClick={() => void remove()}>Delete</Button>}
        {resettable && <Button onClick={() => void reset()}>Put back as it was</Button>}
        <Button onClick={() => setWriting(true)}>Write with AI</Button>
        <Button onClick={() => setTesting(true)} disabled={dirty}>Send test email</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!dirty || saving}>Save</Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">{usageLine(usage)}</Typography>
      {saveError && <Alert severity="error">{saveError}</Alert>}
      <FormControlLabel
        control={<Switch checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />}
        label="Active"
      />
      <FormControlLabel control={<Switch checked={autosave} onChange={(e) => onAutosave(e.target.checked)} />} label="Save as I type" />
      {!draft.active && <Alert severity="warning">A switched-off template sends nothing, even when an automation asks for it. Every skipped send is logged.</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 1.5 }}>
        <Stack spacing={1.5}>
          <TextField label="Subject" value={draft.subject} onChange={set('subject')} required error={!!errors.subject} helperText={errors.subject} />
          <TextField select label="Header / footer" value={draft.fragment} onChange={set('fragment')} helperText="The fragment the body is sent between.">
            <MenuItem value="">None</MenuItem>
            {fragments.map((f) => <MenuItem key={f.id} value={f.id}>{str(f.values.name)}{f.values.active === false ? ' (off)' : ''}</MenuItem>)}
          </TextField>
          <TextField label="Footer note" value={draft.footerNote} onChange={set('footerNote')} error={!!errors.footerNote} helperText={errors.footerNote ?? 'Fills {{footer_note}} in the fragment, e.g. "You get this because you joined {{company}}."'} />
          {design ? (
            <EmailDesigner design={design} onChange={(d) => setDraft((now) => ({ ...now, design: JSON.stringify(d) }))} onHtml={() => void toHtml()} />
          ) : (
            <>
              <CodeEditor label="Body (HTML)" language="html" value={draft.body} onChange={(body) => setDraft((d) => ({ ...d, body }))} height={360} error={!!errors.body} helperText={errors.body} />
              <Box><Button onClick={() => void toBlocks()}>Make it with blocks</Button></Box>
            </>
          )}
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
          {previewError && <Alert severity="error">{previewError}</Alert>}
          {preview?.errors.map((e) => <Alert key={e} severity="error">{e}</Alert>)}
          {preview?.warnings.map((w) => <Alert key={w} severity="warning">{w}</Alert>)}
          {preview && <Typography variant="body2" sx={{ fontWeight: 600 }}>Subject: {preview.subject}</Typography>}
          {preview && <HtmlPreview html={preview.html} title="Email preview" height={480} />}
        </Stack>
      </Box>
      {testing && <TestDialog org={org} template={template} vars={vars} onClose={() => setTesting(false)} />}
      {writing && (
        <WriterDialog
          org={org} category={str(template.values.category)} draft={draft} onClose={() => setWriting(false)}
          onWritten={(subject, body, samples) => { setDraft((d) => ({ ...d, subject, body, design: '', samples: { ...samples, ...d.samples } })); setWriting(false); }}
        />
      )}
    </Stack>
  );
}

type Order = 'name' | 'used' | 'recent';
const ORDERS: Array<[Order, string]> = [['name', 'Name'], ['used', 'Most used'], ['recent', 'Changed last']];

export function EmailTemplates({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const templates = useApi<RecordPage>(listPath(org.slug, 'templates', { channel: 'email' }, 'name'));
  const fragments = useApi<RecordPage>(listPath(org.slug, 'fragments', {}, 'name'));
  const usage = useApi<{ items: TemplateUsage[] }>(usagePath(org.slug));
  const [chosen, setChosen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [starting, setStarting] = useState(false);
  const [autosave, setAutosave] = useState(false);
  const [find, setFind] = useState('');
  const [order, setOrder] = useState<Order>('name');
  // A template put back as it was opens its editor anew; a save must not, or the cursor would jump.
  const [round, setRound] = useState(0);
  const library = useApi<Library>(libraryPath(org.slug));
  const { all, keep, drop } = useRecords(templates.data?.items);
  const selected = all.find((t) => t.id === chosen) ?? null;
  const usageOf = (t: PortalRecord) => usage.data?.items.find((u) => u.slug === str(t.values.name));
  const shown = all.filter((t) => [t.values.name, t.values.subject, t.values.description].some((v) => str(v).toLowerCase().includes(find.trim().toLowerCase())));
  if (order === 'used') shown.sort((a, b) => (usageOf(b)?.total ?? 0) - (usageOf(a)?.total ?? 0));
  if (order === 'recent') shown.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const saved = (r: PortalRecord) => { keep(r); library.reload(); };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="HTML emails sent between a fragment's header and footer. Counts come from the email log, test sends included."
        actions={(
          <Stack direction="row" sx={{ gap: 1 }}>
            <Button onClick={() => setStarting(true)} disabled={!library.data}>Ready-made templates</Button>
            <Button variant="contained" onClick={() => setCreating(true)}>New email template</Button>
          </Stack>
        )}
      />
      {templates.error && <Problem error={templates.error} retry={templates.reload} />}
      {templates.loading && !templates.data && <Loading />}
      {templates.data && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '280px 1fr' }, gap: 2, alignItems: 'start' }}>
          <Paper variant="outlined">
            <Stack spacing={1} sx={{ p: 1 }}>
              <TextField size="small" label="Search" value={find} onChange={(e) => setFind(e.target.value)} />
              <TextField size="small" select label="Sort by" value={order} onChange={(e) => setOrder(e.target.value as Order)}>
                {ORDERS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
              </TextField>
            </Stack>
            {shown.length === 0 ? (
              <Box sx={{ px: 2 }}><Empty>{all.length ? 'No template matches.' : 'No templates yet.'}</Empty></Box>
            ) : (
              <List dense aria-label="Email templates">
                {shown.map((t) => (
                  <ListItem key={t.id} disablePadding>
                    <ListItemButton selected={t.id === chosen} onClick={() => setChosen(t.id)}>
                      <ListItemText
                        primary={`${str(t.values.name)}${t.values.active === false ? ' (off)' : ''}`}
                        secondary={`${categoryLabel(str(t.values.category))} · ${usageOf(t)?.total ?? 0} sends recorded`}
                      />
                    </ListItemButton>
                  </ListItem>
                ))}
              </List>
            )}
          </Paper>
          {selected ? (
            <Editor
              key={`${selected.id}/${round}`} org={org.slug} template={selected} fragments={fragments.data?.items ?? []} usage={usageOf(selected)}
              manager={canManage(session, org)} resettable={library.data?.items.some((i) => i.id === selected.id && i.changed) ?? false}
              autosave={autosave} onAutosave={setAutosave} onSaved={saved}
              onReset={(r) => { saved(r); setRound((n) => n + 1); }}
              onDeleted={() => { drop(selected.id); setChosen(null); library.reload(); }}
            />
          ) : (
            <Empty>Select a template from the left.</Empty>
          )}
        </Box>
      )}
      {starting && library.data && (
        <StarterDialog org={org.slug} library={library.data} onClose={() => setStarting(false)} onAdded={() => { setStarting(false); templates.reload(); fragments.reload(); library.reload(); }} />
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
