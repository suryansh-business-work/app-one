/**
 * CRM › Call prompts ("Static Content"): reusable context blocks an AI call speaks in, also shown on the lead page
 * for their lead type. Duncit's `pages/call-prompts` (`CallPromptsTable`, `CallPromptDialog`) and
 * `forms/call-prompt`.
 */
import {
  DataTable, formatDateTime, notifyError, notifySuccess, StatusChip, useConfirm, usePortal, type DataColumn, type TableQuery,
} from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CALL_PROMPT_LANGUAGES, callPromptDefaults, callPromptErrors, createCallPrompt, deleteCallPrompt, languageLabel, listCallPrompts, PROMPTS_MODULE,
  updateCallPrompt, type CallPrompt, type CallPromptValues,
} from './api.ts';

const ADD = 'Add Static Content';

/** The module's "For" options (the lead types, plus "Any lead type"). */
function useAudiences(): Array<{ value: string; label: string }> {
  const { definition } = usePortal();
  return useMemo(() => {
    const field = definition.modules.find((m) => m.id === PROMPTS_MODULE)?.fields.find((f) => f.key === 'audience');
    return field?.options ?? [{ value: 'any', label: 'Any lead type' }];
  }, [definition]);
}

export function CallPrompts(_props: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const audiences = useAudiences();
  const refetch = useRef<(() => void) | null>(null);
  const [editing, setEditing] = useState<CallPrompt | null>(null);
  const [open, setOpen] = useState(false);

  const openCreate = () => { setEditing(null); setOpen(true); };
  const openEdit = useCallback((p: CallPrompt) => { setEditing(p); setOpen(true); }, []);

  const remove = useCallback(async (p: CallPrompt) => {
    const yes = await confirm({ title: 'Delete Static Content', message: `Delete "${p.name}"? This cannot be undone.`, confirmLabel: 'Delete', destructive: true });
    if (!yes) return;
    try {
      await deleteCallPrompt(org.slug, p);
      notifySuccess('Static content deleted');
      refetch.current?.();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Deleting failed');
    }
  }, [confirm, org.slug]);

  const columns = useMemo<DataColumn<CallPrompt>[]>(() => [
    {
      field: 'name', header: 'Name', hideable: false, minWidth: 220,
      render: (p) => (
        <Stack component="span" sx={{ lineHeight: 1.2 }}>
          <Typography variant="body2" component="span" sx={{ fontWeight: 700 }}>{p.name}</Typography>
          {p.description && <Typography variant="caption" component="span" color="text.secondary">{p.description}</Typography>}
        </Stack>
      ),
    },
    { field: 'language', header: 'Language', type: 'enum', options: CALL_PROMPT_LANGUAGES, width: 150, render: (p) => languageLabel(p.language) },
    { field: 'audience', header: 'For', type: 'enum', options: audiences, hidden: true, render: (p) => audiences.find((a) => a.value === p.audience)?.label ?? p.audience },
    { field: 'active', header: 'Active', type: 'boolean', render: (p) => <StatusChip label={p.active ? 'Active' : 'Inactive'} tone={p.active ? 'good' : 'neutral'} /> },
    { field: 'createdAt', header: 'Created', type: 'date', render: (p) => formatDateTime(p.createdAt) },
    { field: 'updatedAt', header: 'Updated', type: 'date', hidden: true, filterable: false, render: (p) => formatDateTime(p.updatedAt) },
    {
      field: 'actions', header: 'Actions', type: 'actions', align: 'right',
      render: (p) => (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Tooltip title="Edit"><IconButton size="small" aria-label={`Edit ${p.name}`} onClick={(e) => { e.stopPropagation(); openEdit(p); }}><EditOutlinedIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Delete"><IconButton size="small" color="error" aria-label={`Delete ${p.name}`} onClick={(e) => { e.stopPropagation(); void remove(p); }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
        </Stack>
      ),
    },
  ], [audiences, openEdit, remove]);

  const fetchRows = useCallback((query: TableQuery, signal: AbortSignal) => listCallPrompts(org.slug, query, signal), [org.slug]);

  return (
    <Stack spacing={2.5}>
      <Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <SmartToyOutlinedIcon color="primary" />
          <Typography component="h1" variant="h1">Static Content</Typography>
        </Stack>
        <Typography variant="body2" color="text.secondary">
          Reusable context blocks the AI agent speaks in during an AI Call. Each one is also shown on the lead page for its lead type.
        </Typography>
      </Box>
      <DataTable<CallPrompt>
        tableId="crm-call-prompts"
        ariaLabel="Static Content"
        columns={columns}
        fetchRows={fetchRows}
        getRowId={(p) => p.id}
        rowLabel={(p) => p.name}
        onRowClick={openEdit}
        searchPlaceholder="Search name, description or context"
        emptyText={'No Static Content yet. Click "Add Static Content" to create your first AI Call prompt.'}
        refetchRef={refetch}
        toolbarActions={<Button size="small" variant="contained" startIcon={<AddIcon />} onClick={openCreate}>{ADD}</Button>}
      />
      {open && (
        <CallPromptDialog
          prompt={editing}
          audiences={audiences}
          onClose={() => setOpen(false)}
          onSaved={() => { setOpen(false); notifySuccess(editing ? 'Static content saved' : 'Static content added'); refetch.current?.(); }}
        />
      )}
    </Stack>
  );
}

type Field = keyof CallPromptValues;

/** Create or edit one prompt. Save stays off until the form is valid; a server error shows in the dialog. */
export function CallPromptDialog({ prompt, audiences, onClose, onSaved }: Readonly<{
  prompt: CallPrompt | null; audiences: ReadonlyArray<{ value: string; label: string }>; onClose: () => void; onSaved: () => void;
}>) {
  const { org } = usePortal();
  const [values, setValues] = useState<CallPromptValues>(() => (prompt
    ? { name: prompt.name, description: prompt.description, language: prompt.language, audience: prompt.audience, script: prompt.script, active: prompt.active }
    : callPromptDefaults));
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [serverFields, setServerFields] = useState<Partial<Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errors = callPromptErrors(values);
  const valid = Object.keys(errors).length === 0;

  const set = <K extends Field>(key: K, value: CallPromptValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setTouched((t) => ({ ...t, [key]: true }));
    setServerFields((f) => ({ ...f, [key]: undefined }));
  };
  const problem = (key: Field) => serverFields[key] ?? (touched[key] ? errors[key] : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      if (prompt) await updateCallPrompt(org.slug, prompt, values);
      else await createCallPrompt(org.slug, values);
      onSaved();
    } catch (err) {
      setServerFields((err as { fields?: Record<string, string> }).fields ?? {});
      setError(err instanceof Error ? err.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  const hint = (key: Field, text: string) => problem(key) ?? text;

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="call-prompt-title">
      <DialogTitle id="call-prompt-title">{prompt ? 'Edit Static Content' : ADD}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        <form onSubmit={submit} noValidate data-testid="call-prompt-form">
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <TextField
              size="small" label="Name" required fullWidth autoFocus value={values.name} onChange={(e) => set('name', e.target.value)}
              error={Boolean(problem('name'))} helperText={hint('name', 'A short label, e.g. "Venue onboarding pitch"')}
            />
            <TextField
              size="small" label="Description" fullWidth value={values.description} onChange={(e) => set('description', e.target.value)}
              error={Boolean(problem('description'))} helperText={hint('description', 'Optional — what this prompt is for')}
            />
            <TextField
              select size="small" label="Language" fullWidth value={values.language} onChange={(e) => set('language', e.target.value)}
              error={Boolean(problem('language'))} helperText={hint('language', 'Language the AI agent speaks')}
            >
              {CALL_PROMPT_LANGUAGES.map((l) => <MenuItem key={l.value} value={l.value}>{l.label}</MenuItem>)}
            </TextField>
            <TextField
              select size="small" label="For" fullWidth value={values.audience} onChange={(e) => set('audience', e.target.value)}
              helperText="The lead type whose lead page shows it"
            >
              {audiences.map((a) => <MenuItem key={a.value} value={a.value}>{a.label}</MenuItem>)}
            </TextField>
            <TextField
              label="Static content" required fullWidth multiline minRows={6} value={values.script} onChange={(e) => set('script', e.target.value)}
              error={Boolean(problem('script'))} helperText={hint('script', 'The context/script the AI agent uses on the call')}
            />
            <FormControlLabel control={<Switch checked={values.active} onChange={(e) => set('active', e.target.checked)} />} label="Active" />
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
              <Button onClick={onClose} disabled={busy}>Cancel</Button>
              <Button type="submit" variant="contained" loading={busy} disabled={!valid}>{busy ? 'Saving…' : prompt ? 'Save changes' : 'Add'}</Button>
            </Stack>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
