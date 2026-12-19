/**
 * WhatsApp templates: the list, an editor for each part WhatsApp knows (header, text, small footer line, buttons),
 * the sample values, the message as a phone shows it in light and dark, and a test to one number. Approval happens
 * at the provider; the status here says where it stands.
 */
import {
  ApiError, canManage, check, errorMessage, FormDialog, notifySuccess, notifyWarning, RepeatingRows, SectionHeader, StatusChip, useApi, useConfirm, usePortal, z,
  type PortalRecord, type RecordPage, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { createRecord, detectVariables, listPath, str, updateRecord, variablesOf } from './api.ts';
import { categoryLabel, Empty, Loading, Problem } from './common.tsx';
import { onItsWay, removeRecord, sendTestMessage } from './deskApi.ts';
import { useRecords } from './records.ts';
import { templateSchema } from './schemas.ts';
import { buttonsOf, fillText, safeUrl, WhatsappBubble, type WaButton } from './WhatsappBubble.tsx';

const CATEGORIES = ['utility', 'marketing', 'authentication', 'service'];
const STATUS: Record<string, [string, Tone]> = { draft: ['Draft', 'neutral'], 'pending-approval': ['Waiting for approval', 'info'], approved: ['Approved', 'good'], rejected: ['Rejected', 'bad'] };
const HEADERS: Array<[string, string]> = [['none', 'None'], ['text', 'Text'], ['image', 'Image'], ['video', 'Video'], ['document', 'Document']];
const BUTTONS: Array<[WaButton['kind'], string, string]> = [['reply', 'Quick reply', ''], ['url', 'Open a website', 'Web address'], ['phone', 'Call a number', 'Phone number']];
const MEDIA = ['image', 'video', 'document'];

type Draft = { category: string; language: string; status: string; header: string; headerText: string; mediaUrl: string; body: string; footerNote: string; buttons: WaButton[]; samples: Record<string, string> };
const draftOf = (t: PortalRecord): Draft => ({
  category: str(t.values.category), language: str(t.values.language) || 'en', status: str(t.values.status) || 'draft',
  header: str(t.values.header) || 'none', headerText: str(t.values.headerText), mediaUrl: str(t.values.mediaUrl),
  body: str(t.values.body), footerNote: str(t.values.footerNote), buttons: buttonsOf(t.values.buttons),
  samples: Object.fromEntries(variablesOf(t.values.variables).map((v) => [v.key, v.sample ?? ''])),
});

/** The `{{n}}` parts, in the order of their numbers. */
export const placeholders = (body: string) => detectVariables(body).sort((a, b) => Number(a) - Number(b));

/** What WhatsApp itself refuses, said before the provider does. */
const schema = z
  .object({
    header: z.string(), headerText: z.string().trim().max(60, 'At most 60 characters'), mediaUrl: z.string().trim(),
    body: z.string().trim().min(1, 'Write the message').max(1024, 'WhatsApp allows at most 1024 characters'),
    footerNote: z.string().trim().max(60, 'At most 60 characters'),
    buttons: z.array(z.object({ text: z.string().trim().min(1, 'Write what the button says').max(25, 'At most 25 characters'), kind: z.enum(['reply', 'url', 'phone']), value: z.string().trim() })).max(10),
  })
  .superRefine((v, ctx) => {
    const wrong = (path: Array<string | number>, message: string) => ctx.addIssue({ code: 'custom', path, message });
    if (v.header === 'text' && !v.headerText) wrong(['headerText'], 'Write the header line');
    if (MEDIA.includes(v.header) && !/^https:\/\/\S+$/i.test(v.mediaUrl)) wrong(['mediaUrl'], 'Enter the https address of the file');
    if (placeholders(v.body).some((k, i) => k !== String(i + 1))) wrong(['body'], 'Number the parts in order: {{1}}, {{2}}, {{3}} …');
    v.buttons.forEach((b, i) => {
      if (b.kind === 'url' && !safeUrl(b.value)) wrong(['buttons', i, 'value'], 'Enter a web address that starts with https://');
      if (b.kind === 'phone' && !/^\+?[\d\s-]{8,20}$/.test(b.value)) wrong(['buttons', i, 'value'], 'Enter the number with its country code');
    });
  });

function CreateDialog({ org, onClose, onCreated }: Readonly<{ org: string; onClose: () => void; onCreated: (r: PortalRecord) => void }>) {
  const [draft, setDraft] = useState({ name: '', category: 'utility', description: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const submit = async () => {
    // The subject rule is for email only.
    const c = check(templateSchema, { ...draft, subject: draft.name.padEnd(2, '_') });
    setErrors(c.errors);
    if (!c.ok) return;
    const { name, category, description } = c.value;
    onCreated(await createRecord(org, 'templates', { name, category, description, channel: 'whatsapp', language: 'en', body: 'Hello {{1}}, ', variables: JSON.stringify([{ key: '1', sample: 'Asha' }]), status: 'draft', active: true }));
  };
  return (
    <FormDialog title="New WhatsApp template" submitLabel="Create" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <TextField label="Name" value={draft.name} onChange={set('name')} required error={!!errors.name} helperText={errors.name ?? 'The same name as at your WhatsApp provider, e.g. order_update.'} />
      <TextField select label="Category" value={draft.category} onChange={set('category')}>
        {CATEGORIES.map((c) => <MenuItem key={c} value={c}>{categoryLabel(c)}</MenuItem>)}
      </TextField>
      <TextField label="Description" value={draft.description} onChange={set('description')} error={!!errors.description} helperText={errors.description ?? 'When it is sent.'} />
    </FormDialog>
  );
}

function TestDialog({ org, template, samples, onClose }: Readonly<{ org: string; template: PortalRecord; samples: Record<string, string>; onClose: () => void }>) {
  const [to, setTo] = useState('');
  const [vars, setVars] = useState(samples);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    setErrors({});
    const { record } = await sendTestMessage(org, template.id, { to, vars });
    const status = str(record.values.status);
    if (onItsWay(status)) notifySuccess('Test queued; see WhatsApp logs for what became of it.');
    else notifyWarning(`Not sent yet: ${str(record.values.error)}`);
    onClose();
  };
  return (
    <FormDialog title="Send a test message" description="Sends the saved template to one number. WhatsApp delivers it only when the template is approved." submitLabel="Send test" busyLabel="Sending…" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <TextField label="WhatsApp number" type="tel" value={to} onChange={(e) => setTo(e.target.value)} required error={!!errors.to} helperText={errors.to ?? 'With the country code, e.g. +91 98765 43210.'} />
      {Object.keys(samples).map((k) => <TextField key={k} label={`{{${k}}}`} value={vars[k]} onChange={(e) => setVars((v) => ({ ...v, [k]: e.target.value }))} />)}
      {errors.vars && <Alert severity="error">{errors.vars}</Alert>}
    </FormDialog>
  );
}

function Preview({ draft }: Readonly<{ draft: Draft }>) {
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>On the phone</Typography>
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v: 'light' | 'dark' | null) => v && setMode(v)} aria-label="Phone colours">
          <ToggleButton value="light">Light</ToggleButton>
          <ToggleButton value="dark">Dark</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <WhatsappBubble mode={mode} body={fillText(draft.body, draft.samples)} header={{ kind: draft.header, text: draft.headerText, url: draft.mediaUrl }} footer={draft.footerNote} buttons={draft.buttons} />
    </Stack>
  );
}

function Editor({ org, template, languages, manager, onSaved, onDeleted }: Readonly<{ org: string; template: PortalRecord; languages: Array<{ value: string; label: string }>; manager: boolean; onSaved: (r: PortalRecord) => void; onDeleted: () => void }>) {
  const confirm = useConfirm();
  const saved = useMemo(() => draftOf(template), [template]);
  const [draft, setDraft] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const keys = placeholders(draft.body);
  const samples = Object.fromEntries(keys.map((k) => [k, draft.samples[k] ?? '']));
  type TextKey = Exclude<keyof Draft, 'buttons' | 'samples'>;
  const set = (k: TextKey) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const c = check(schema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    const v = c.value;
    await run(async () => {
      onSaved(await updateRecord(org, 'templates', template, {
        category: draft.category, language: draft.language, status: draft.status,
        header: v.header, headerText: v.header === 'image' || v.header === 'video' ? '' : v.headerText, mediaUrl: MEDIA.includes(v.header) ? v.mediaUrl : '',
        body: draft.body.trim(), footerNote: v.footerNote, buttons: v.buttons.length ? JSON.stringify(v.buttons) : '',
        variables: JSON.stringify(keys.map((key) => ({ key, sample: samples[key] }))),
      }));
    });
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${str(template.values.name)}?`, message: 'It is deleted here, not at your WhatsApp provider.', destructive: true, confirmLabel: 'Delete' }))) return;
    await run(async () => {
      await removeRecord(org, 'templates', template);
      onDeleted();
    });
  };
  const text = (k: TextKey, label: string, hint?: string, more = {}) => <TextField label={label} value={draft[k]} onChange={set(k)} error={!!errors[k]} helperText={errors[k] ?? hint} {...more} />;
  const pick = (k: TextKey, label: string, options: Array<[string, string]>, hint?: string) => (
    <TextField select label={label} value={draft[k]} onChange={set(k)} helperText={hint}>
      {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
  const approved = saved.status === 'approved' && (saved.body !== draft.body || saved.footerNote !== draft.footerNote || saved.header !== draft.header);
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{str(template.values.name)}</Typography>
        <Typography variant="caption" color="text.secondary">{dirty ? 'Unsaved changes' : 'All changes saved'}</Typography>
        {manager && <Button color="error" onClick={() => void remove()} disabled={busy}>Delete</Button>}
        <Button onClick={() => setTesting(true)} disabled={dirty}>Send test</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save'}</Button>
      </Stack>
      {problem && <Alert severity="error">{problem}</Alert>}
      {approved && <Alert severity="warning">This template is approved. Change it at your WhatsApp provider too: it sends the text that was approved there.</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 360px' }, gap: 2 }}>
        <Stack spacing={1.5}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
            {pick('category', 'Category', [...new Set([...CATEGORIES, saved.category])].map((c) => [c, categoryLabel(c)]))}
            {pick('language', 'Language', languages.map((l) => [l.value, l.label]))}
            {pick('status', 'Status', Object.entries(STATUS).map(([v, [l]]) => [v, l]))}
          </Box>
          {pick('header', 'Header', HEADERS)}
          {(draft.header === 'text' || draft.header === 'document') && text('headerText', draft.header === 'text' ? 'Header text' : 'File name')}
          {MEDIA.includes(draft.header) && text('mediaUrl', 'Address of the file', 'A public https address; WhatsApp fetches the file from there.')}
          {text('body', 'Message', 'Use {{1}}, {{2}} for what changes; *bold*, _italic_ and ~struck~ as in WhatsApp.', { multiline: true, minRows: 5, required: true })}
          {keys.map((k) => (
            <TextField key={k} size="small" label={`Sample for {{${k}}}`} value={samples[k]} onChange={(e) => setDraft((d) => ({ ...d, samples: { ...d.samples, [k]: e.target.value } }))} />
          ))}
          {text('footerNote', 'Footer', 'The small line under the message.')}
          <RepeatingRows<WaButton>
            label="Buttons" prefix="buttons" rows={draft.buttons} errors={errors} max={10} addLabel="Add a button"
            onChange={(buttons) => setDraft((d) => ({ ...d, buttons }))} newRow={() => ({ text: '', kind: 'reply', value: '' })}
            renderRow={(row, { set: put, update, errors: wrong }) => (
              <Stack spacing={1}>
                <TextField size="small" label="Button text" value={row.text} onChange={(e) => put('text', e.target.value)} error={!!wrong.text} helperText={wrong.text} />
                <TextField size="small" select label="What it does" value={row.kind} onChange={(e) => update({ ...row, kind: e.target.value as WaButton['kind'], value: '' })}>
                  {BUTTONS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
                </TextField>
                {row.kind !== 'reply' && <TextField size="small" label={BUTTONS.find(([v]) => v === row.kind)![2]} value={row.value} onChange={(e) => put('value', e.target.value)} error={!!wrong.value} helperText={wrong.value} />}
              </Stack>
            )}
          />
        </Stack>
        <Preview draft={draft} />
      </Box>
      {testing && <TestDialog org={org} template={template} samples={samples} onClose={() => setTesting(false)} />}
    </Stack>
  );
}

export function WhatsappTemplates({ title }: Readonly<{ title: string }>) {
  const { org, session, definition } = usePortal();
  const { data, error, reload } = useApi<RecordPage>(listPath(org.slug, 'templates', { channel: 'whatsapp' }, 'name'));
  const [chosen, setChosen] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [creating, setCreating] = useState(false);
  const languages = definition.modules.find((m) => m.id === 'templates')!.fields.find((f) => f.key === 'language')!.options!;
  const { all, keep, drop } = useRecords(data?.items);
  const shown = all.filter((t) => `${str(t.values.name)} ${str(t.values.description)} ${str(t.values.body)}`.toLowerCase().includes(find.trim().toLowerCase()));
  const selected = all.find((t) => t.id === chosen);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Messages WhatsApp has to approve before a business may send them first." actions={<Button variant="contained" onClick={() => setCreating(true)}>New template</Button>} />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '280px 1fr' }, gap: 2, alignItems: 'start' }}>
          <Paper variant="outlined" sx={{ p: 1 }}>
            <TextField size="small" fullWidth label="Search" value={find} onChange={(e) => setFind(e.target.value)} />
            {shown.length === 0 ? <Empty>{all.length ? 'No template matches.' : 'No WhatsApp templates yet.'}</Empty> : (
              <List dense aria-label="WhatsApp templates">
                {shown.map((t) => {
                  const [label, tone] = STATUS[str(t.values.status)] ?? STATUS.draft!;
                  return (
                    <ListItem key={t.id} disablePadding>
                      <ListItemButton selected={t.id === chosen} onClick={() => setChosen(t.id)}>
                        <ListItemText primary={str(t.values.name)} secondary={categoryLabel(str(t.values.category))} />
                        <StatusChip label={label} tone={tone} />
                      </ListItemButton>
                    </ListItem>
                  );
                })}
              </List>
            )}
          </Paper>
          {selected ? (
            <Editor
              key={`${selected.id}/${selected.version}`} org={org.slug} template={selected} languages={languages} manager={canManage(session, org)} onSaved={keep}
              onDeleted={() => { drop(selected.id); setChosen(null); }}
            />
          ) : <Empty>Select a template from the left.</Empty>}
        </Box>
      )}
      {creating && <CreateDialog org={org.slug} onClose={() => setCreating(false)} onCreated={(r) => { keep(r); setChosen(r.id); setCreating(false); }} />}
    </Stack>
  );
}
