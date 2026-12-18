/**
 * Templates: wording with {{variables}} that documents and contracts start from. Using one asks for a value for each
 * variable and opens the record it made.
 */
import { FormDialog, LogView, notifySuccess, plainTextOf, sectionPath, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, str } from './api.ts';
import { Confirm, OptionField, Problem, toneOf, useDraft, useManager, useModule, useOpened } from './common.tsx';
import { toHtml, WordingField, WordingView } from './wording.tsx';

const OWN = ['today', 'organization'];

/** The names a wording asks for, once each; {{today}} and {{organization}} fill themselves. */
export function variablesOf(content: string): string[] {
  const names = [...plainTextOf(toHtml(content)).matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => (m[1] as string).trim());
  return names.filter((n, i) => !OWN.includes(n.toLowerCase()) && names.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i);
}

export function Templates({ title }: Readonly<{ title: string }>) {
  const module = useModule('templates');
  const [creating, setCreating] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const { opened, problem, open } = useOpened('templates');
  const refresh = () => setReloadKey((k) => k + 1);
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      {problem && <Problem error={problem} />}
      <LogView
        module={module}
        tabs={{ field: 'makes', all: 'All templates' }}
        columns={['title', 'makes', 'documentType', 'contractType', 'used', 'active']}
        tone={toneOf}
        reloadKey={reloadKey}
        onOpen={open}
        empty="No templates yet. Write the wording once and fill in the names each time."
        actions={<Button variant="contained" color="inherit" onClick={() => setCreating(true)}>New template</Button>}
      />
      {creating && <TemplateForm template={null} onClose={() => setCreating(false)} onSaved={(t) => { setCreating(false); refresh(); open(t); }} />}
      {opened && <TemplateView key={opened.id} template={opened} onClose={() => open(null)} onChanged={(t) => { refresh(); open(t); }} />}
    </Stack>
  );
}

export function TemplateForm({ template, onClose, onSaved }: Readonly<{ template: PortalRecord | null; onClose: () => void; onSaved: (t: PortalRecord) => void }>) {
  const { org } = usePortal();
  const v = template?.values ?? {};
  const { draft, errors, setErrors, put, text } = useDraft({
    title: str(v.title),
    makes: str(v.makes) || 'document',
    documentType: str(v.documentType),
    category: str(v.category) || 'other',
    contractType: str(v.contractType) || 'other',
    description: str(v.description),
    content: str(v.content),
    active: v.active !== false,
  });
  return (
    <FormDialog
      title={template ? 'Edit template' : 'New template'}
      submitLabel={template ? 'Save' : 'Create template'}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        onSaved(await api.saveTemplate(org.slug, template, draft));
      }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('title', 'Name')}
        <OptionField module="templates" field="makes" value={draft.makes} onChange={(x) => put('makes', x)} error={errors.makes} />
      </Stack>
      {draft.makes === 'contract' ? (
        <OptionField module="templates" field="contractType" value={draft.contractType} onChange={(x) => put('contractType', x)} error={errors.contractType} />
      ) : (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          {text('documentType', 'Document type')}
          <OptionField module="templates" field="category" value={draft.category} onChange={(x) => put('category', x)} error={errors.category} />
        </Stack>
      )}
      {text('description', 'When to use it', { multiline: true, minRows: 2 })}
      <WordingField
        label="Wording" value={draft.content} onChange={(content) => put('content', content)} error={errors.content}
        help="Write what changes each time as {{Customer name}}. {{today}} and {{organization}} fill themselves."
      />
      <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => put('active', e.target.checked)} />} label="In use" />
    </FormDialog>
  );
}

/** A value for every variable, and the record it makes. */
export function UseDialog({ template, onClose }: Readonly<{ template: PortalRecord; onClose: () => void }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const contract = template.values.makes === 'contract';
  const names = variablesOf(str(template.values.content));
  const [values, setValues] = useState<Record<string, string>>({});
  const { draft, errors, setErrors, text } = useDraft({ title: str(template.values.title), counterparty: '' });
  return (
    <FormDialog
      title={`New ${contract ? 'contract' : 'document'} from “${str(template.values.title)}”`}
      submitLabel="Create"
      busyLabel="Creating…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const made = await api.useTemplate(org.slug, template.id, { ...draft, values });
        notifySuccess(`Made “${str(made.record.values.title)}”.`);
        navigate(`${sectionPath(org.slug, made.makes === 'contract' ? 'contracts' : 'documents')}?open=${encodeURIComponent(made.record.id)}`);
      }}
    >
      {text('title', 'Title')}
      {contract && text('counterparty', 'Counterparty', { helperText: 'Who the contract is with' })}
      {names.map((name) => (
        <TextField
          key={name} label={name} value={values[name] ?? ''} onChange={(e) => setValues((x) => ({ ...x, [name]: e.target.value }))}
          error={Boolean(errors[`values.${name}`])} helperText={errors[`values.${name}`]} fullWidth
        />
      ))}
      {names.length === 0 && <Typography variant="body2" color="text.secondary">This template asks for nothing else.</Typography>}
    </FormDialog>
  );
}

function TemplateView({ template: t, onClose, onChanged }: Readonly<{ template: PortalRecord; onClose: () => void; onChanged: (t: PortalRecord | null) => void }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [dialog, setDialog] = useState<'edit' | 'use' | 'delete' | null>(null);
  const close = () => setDialog(null);
  const off = t.values.active === false;
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="template-title">
      <DialogTitle id="template-title">{str(t.values.title)}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {off && <Alert severity="info">This template is not in use.</Alert>}
          {str(t.values.description) && <Typography variant="body2" color="text.secondary">{str(t.values.description)}</Typography>}
          <WordingView content={str(t.values.content)} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {manager && <Button color="error" onClick={() => setDialog('delete')} sx={{ mr: 'auto' }}>Delete</Button>}
        <Button color="inherit" onClick={() => setDialog('edit')}>Edit</Button>
        <Button variant="contained" color="inherit" disabled={off} onClick={() => setDialog('use')}>Use it</Button>
        <Button color="inherit" onClick={onClose}>Close</Button>
      </DialogActions>
      {dialog === 'edit' && <TemplateForm template={t} onClose={close} onSaved={(next) => { close(); onChanged(next); }} />}
      {dialog === 'use' && <UseDialog template={t} onClose={close} />}
      {dialog === 'delete' && (
        <Confirm
          title="Delete template?" confirmLabel="Delete" danger onClose={close}
          onConfirm={async () => {
            await api.remove(org.slug, 'templates', t);
            onChanged(null);
          }}
        >
          “{str(t.values.title)}” can no longer be used. What was made from it stays.
        </Confirm>
      )}
    </Dialog>
  );
}
