/**
 * Fragments: reusable email headers and footers. A template names one and its body is sent between them; editing a
 * fragment changes every template that uses it, so the page says which ones do and lets a person choose them.
 */
import {
  canManage, check, CodeEditor, errorMessage, FormDialog, HtmlPreview, notify, SectionHeader, useApi, useConfirm, usePortal,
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
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { createRecord, listPath, str, updateRecord } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';
import { connectFragment, libraryPath, removeRecord, resetToOriginal, type Library } from './deskApi.ts';
import { useRecords } from './records.ts';
import { fragmentSchema } from './schemas.ts';

const SAMPLE_BODY = '<p style="padding:16px;border:1px dashed #999">The template body goes here.</p>';

/** What a template sent through this fragment looks like (the footer sentence shown as a sample). */
export function fragmentPreview(header: string, footer: string): string {
  const parts = [header.trim(), SAMPLE_BODY, footer.trim().replace(/\{\{\s*footer_note\s*\}\}/g, 'You get this email because you have an account with us.')];
  return parts.filter(Boolean).join('\n');
}

type Draft = { name: string; key: string; description: string; header: string; footer: string; active: boolean };
const draftOf = (f: PortalRecord): Draft => ({
  name: str(f.values.name), key: str(f.values.key), description: str(f.values.description),
  header: str(f.values.header), footer: str(f.values.footer), active: f.values.active !== false,
});

/** Which email templates are sent through this fragment. */
function ConnectDialog({ org, fragment, templates, names, onDone, onClose }: Readonly<{ org: string; fragment: PortalRecord; templates: PortalRecord[]; names: Record<string, string>; onDone: () => void; onClose: () => void }>) {
  const [chosen, setChosen] = useState(() => templates.filter((t) => t.values.fragment === fragment.id).map((t) => t.id));
  const submit = async () => {
    const a = await connectFragment(org, fragment.id, chosen);
    const parts = [`Connected ${a.added.length}`, `disconnected ${a.removed.length}`];
    if (a.failed.length) parts.push(`not saved: ${a.failed.join(', ')}`);
    notify(`${parts.join(' · ')}.`, a.failed.length ? 'warning' : 'success');
    onDone();
  };
  const label = (t: PortalRecord) => {
    const other = str(t.values.fragment);
    return `${str(t.values.name)}${other && other !== fragment.id ? ` (uses ${names[other] ?? 'another fragment'} now)` : ''}`;
  };
  return (
    <FormDialog title="Templates that use it" description="Ticked templates are sent between this header and footer." onSubmit={submit} onClose={onClose}>
      {templates.length === 0 && <Empty>No email templates yet.</Empty>}
      <Stack>
        {templates.map((t) => (
          <FormControlLabel
            key={t.id} label={label(t)}
            control={<Checkbox checked={chosen.includes(t.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, t.id] : c.filter((id) => id !== t.id)))} />}
          />
        ))}
      </Stack>
    </FormDialog>
  );
}

type EditorProps = Readonly<{ org: string; fragment: PortalRecord; usedBy: string[]; manager: boolean; resettable: boolean; onSaved: (r: PortalRecord) => void; onDeleted: () => void; onConnect: () => void }>;

function Editor({ org, fragment, usedBy, manager, resettable, onSaved, onDeleted, onConnect }: EditorProps) {
  const confirm = useConfirm();
  const saved = useMemo(() => draftOf(fragment), [fragment]);
  const [draft, setDraft] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const set = (k: 'name' | 'key' | 'description') => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const run = async (work: () => Promise<void>) => {
    setSaving(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    const c = check(fragmentSchema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    await run(async () => onSaved(await updateRecord(org, 'fragments', fragment, { ...c.value, description: draft.description.trim(), active: draft.active })));
  };
  const reset = async () => {
    if (!(await confirm({ title: `Put ${saved.name} back as it was?`, message: 'Your changes to its header and footer are lost, in every template that uses it.', destructive: true, confirmLabel: 'Put back' }))) return;
    await run(async () => onSaved(await resetToOriginal(org, 'fragments', fragment.id)));
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${saved.name}?`, message: 'A fragment that templates still use cannot be deleted.', destructive: true, confirmLabel: 'Delete' }))) return;
    await run(async () => { await removeRecord(org, 'fragments', fragment); onDeleted(); });
  };
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{saved.name}</Typography>
        <Typography variant="caption" color="text.secondary">{dirty ? 'Unsaved changes' : 'All changes saved'}</Typography>
        {manager && <Button color="error" onClick={() => void remove()} disabled={saving}>Delete</Button>}
        {resettable && <Button onClick={() => void reset()} disabled={saving}>Put back as it was</Button>}
        <Button onClick={onConnect}>Choose templates</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save'}</Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {usedBy.length ? `Used by ${usedBy.length} template${usedBy.length === 1 ? '' : 's'}: ${usedBy.join(', ')}` : 'No template uses this fragment yet.'}
      </Typography>
      {problem && <Alert severity="error">{problem}</Alert>}
      <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />} label="Active" />
      {!draft.active && usedBy.length > 0 && <Alert severity="warning">Switched off, its templates send without a header and footer.</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 1.5 }}>
        <Stack spacing={1.5}>
          <TextField label="Name" value={draft.name} onChange={set('name')} required error={!!errors.name} helperText={errors.name} />
          <TextField label="Key" value={draft.key} onChange={set('key')} required error={!!errors.key} helperText={errors.key} />
          <TextField label="Description" value={draft.description} onChange={set('description')} />
          {(['header', 'footer'] as const).map((k) => (
            <CodeEditor
              key={k} label={k === 'header' ? 'Header (HTML)' : 'Footer (HTML)'} language="html" height={220} value={draft[k]} onChange={(v) => setDraft((d) => ({ ...d, [k]: v }))}
              error={!!errors[k]} helperText={errors[k] ?? (k === 'footer' ? 'Write {{footer_note}} where each template’s footer sentence goes.' : undefined)}
            />
          ))}
        </Stack>
        <HtmlPreview html={fragmentPreview(draft.header, draft.footer)} title="Fragment preview" height={420} />
      </Box>
    </Stack>
  );
}

function CreateDialog({ org, onClose, onCreated }: Readonly<{ org: string; onClose: () => void; onCreated: (r: PortalRecord) => void }>) {
  const [draft, setDraft] = useState({ name: '', key: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    const c = check(fragmentSchema, { ...draft, header: '', footer: '' });
    setErrors(c.errors);
    if (!c.ok) return;
    onCreated(await createRecord(org, 'fragments', {
      name: c.value.name,
      key: c.value.key,
      header: '<div style="padding:16px;font-family:sans-serif"><strong>{{company}}</strong></div>',
      footer: '<div style="padding:16px;font-family:sans-serif;color:#666;font-size:12px">{{footer_note}}</div>',
      active: true,
    }));
  };
  return (
    <FormDialog title="New fragment" submitLabel="Create" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <TextField label="Name" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} required error={!!errors.name} helperText={errors.name} />
      <TextField label="Key" value={draft.key} onChange={(e) => setDraft((d) => ({ ...d, key: e.target.value }))} required error={!!errors.key} helperText={errors.key ?? 'e.g. main-header'} />
    </FormDialog>
  );
}

export function Fragments({ title }: Readonly<{ title: string }>) {
  const { org, session, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'fragments');
  const fragments = useApi<RecordPage>(listPath(org.slug, 'fragments', {}, 'name'));
  const templates = useApi<RecordPage>(listPath(org.slug, 'templates', { channel: 'email' }, 'name'));
  const library = useApi<Library>(libraryPath(org.slug));
  const [connecting, setConnecting] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const { all, keep, drop } = useRecords(fragments.data?.items);
  const selected = all.find((f) => f.id === chosen) ?? null;
  const usedBy = (id: string) => (templates.data?.items ?? []).filter((t) => t.values.fragment === id).map((t) => str(t.values.name));
  const original = library.data?.fragment;
  const saved = (r: PortalRecord) => { keep(r); library.reload(); };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={module?.description} actions={<Button variant="contained" onClick={() => setCreating(true)}>New fragment</Button>} />
      {fragments.error && <Problem error={fragments.error} retry={fragments.reload} />}
      {fragments.loading && !fragments.data && <Loading />}
      {fragments.data && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '260px 1fr' }, gap: 2, alignItems: 'start' }}>
          <Paper variant="outlined">
            {all.length === 0 ? (
              <Box sx={{ px: 2 }}><Empty>No fragments yet.</Empty></Box>
            ) : (
              <List dense aria-label="Fragments">
                {all.map((f) => (
                  <ListItem key={f.id} disablePadding>
                    <ListItemButton selected={f.id === chosen} onClick={() => setChosen(f.id)}>
                      <ListItemText primary={`${str(f.values.name)}${f.values.active === false ? ' (off)' : ''}`} secondary={`${str(f.values.key)} · ${usedBy(f.id).length} templates`} />
                    </ListItemButton>
                  </ListItem>
                ))}
              </List>
            )}
          </Paper>
          {selected ? (
            <Editor
              key={`${selected.id}/${selected.version}`} org={org.slug} fragment={selected} usedBy={usedBy(selected.id)} manager={canManage(session, org)}
              resettable={original?.id === selected.id && original.changed} onSaved={saved} onConnect={() => setConnecting(true)}
              onDeleted={() => { drop(selected.id); setChosen(null); library.reload(); }}
            />
          ) : <Empty>Select a fragment from the left.</Empty>}
        </Box>
      )}
      {connecting && selected && (
        <ConnectDialog
          org={org.slug} fragment={selected} templates={templates.data?.items ?? []} names={Object.fromEntries(all.map((f) => [f.id, str(f.values.name)]))}
          onClose={() => setConnecting(false)} onDone={() => { setConnecting(false); templates.reload(); }}
        />
      )}
      {creating && <CreateDialog org={org.slug} onClose={() => setCreating(false)} onCreated={(r) => { keep(r); setChosen(r.id); setCreating(false); }} />}
    </Stack>
  );
}
