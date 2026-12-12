/**
 * Fragments: reusable email headers and footers. A template names one and its body is sent between them; editing a
 * fragment changes every template that uses it, so the page says which ones do.
 */
import { check, FormDialog, SectionHeader, useApi, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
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

function Editor({ org, fragment, usedBy, onSaved }: Readonly<{ org: string; fragment: PortalRecord; usedBy: string[]; onSaved: (r: PortalRecord) => void }>) {
  const saved = useMemo(() => draftOf(fragment), [fragment]);
  const [draft, setDraft] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const set = (k: Exclude<keyof Draft, 'active'>) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const save = async () => {
    const c = check(fragmentSchema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    setSaving(true);
    setProblem(null);
    try {
      onSaved(await updateRecord(org, 'fragments', fragment, { ...c.value, description: draft.description.trim(), active: draft.active }));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The fragment was not saved');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{saved.name}</Typography>
        <Typography variant="caption" color="text.secondary">{dirty ? 'Unsaved changes' : 'All changes saved'}</Typography>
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
            <TextField
              key={k} label={k === 'header' ? 'Header (HTML)' : 'Footer (HTML)'} value={draft[k]} onChange={set(k)} multiline minRows={6}
              error={!!errors[k]} helperText={errors[k] ?? (k === 'footer' ? 'Write {{footer_note}} where each template’s footer sentence goes.' : undefined)}
              slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'monospace', fontSize: 13 } } }}
            />
          ))}
        </Stack>
        <Stack spacing={1}>
          <Typography variant="caption" color="text.secondary">Preview</Typography>
          <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box component="iframe" title="Fragment preview" sandbox="" srcDoc={fragmentPreview(draft.header, draft.footer)} sx={{ border: 0, width: '100%', height: 420, bgcolor: '#fff' }} />
          </Paper>
        </Stack>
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
  const { org, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'fragments');
  const fragments = useApi<RecordPage>(listPath(org.slug, 'fragments', {}, 'name'));
  const templates = useApi<RecordPage>(listPath(org.slug, 'templates', { channel: 'email' }, 'name'));
  const [local, setLocal] = useState<Record<string, PortalRecord>>({});
  const [chosen, setChosen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const loaded = (fragments.data?.items ?? []).map((f) => local[f.id] ?? f);
  const all = [...loaded, ...Object.values(local).filter((r) => !loaded.some((f) => f.id === r.id))];
  const selected = all.find((f) => f.id === chosen) ?? null;
  const usedBy = (id: string) => (templates.data?.items ?? []).filter((t) => t.values.fragment === id).map((t) => str(t.values.name));
  const keep = (r: PortalRecord) => setLocal((l) => ({ ...l, [r.id]: r }));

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
                  <ListItemButton key={f.id} selected={f.id === chosen} onClick={() => setChosen(f.id)}>
                    <ListItemText primary={`${str(f.values.name)}${f.values.active === false ? ' (off)' : ''}`} secondary={`${str(f.values.key)} · ${usedBy(f.id).length} templates`} />
                  </ListItemButton>
                ))}
              </List>
            )}
          </Paper>
          {selected ? <Editor key={`${selected.id}/${selected.version}`} org={org.slug} fragment={selected} usedBy={usedBy(selected.id)} onSaved={keep} /> : <Empty>Select a fragment from the left.</Empty>}
        </Box>
      )}
      {creating && <CreateDialog org={org.slug} onClose={() => setCreating(false)} onCreated={(r) => { keep(r); setChosen(r.id); setCreating(false); }} />}
    </Stack>
  );
}
