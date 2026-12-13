/**
 * Custom fields: extra fields on leads, for every lead type or only some. A field's key is made from its label once
 * and never changes, so values already on leads stay with it; switch a field off instead of deleting it.
 */
import { Card, check, FormDialog, SectionHeader, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { fieldsPath, saveFields, type CustomField, type FieldKind, type FieldsAnswer, type Option } from './api.ts';
import { Empty, labelOf, Loading, Problem } from './common.tsx';
import { fieldSchema } from './schemas.ts';

export const KINDS: Record<FieldKind, string> = { text: 'Text', textarea: 'Long text', number: 'Number', boolean: 'Yes / no', date: 'Date', select: 'Select' };

const blank = (): CustomField => ({ key: '', label: '', kind: 'text', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true });

/** "Option" per line → options (value made from the label, as the server does). */
export function optionsOf(text: string, old: Option[] = []): Option[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((label) => old.find((o) => o.label === label) ?? { value: label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''), label });
}

export function CustomFields({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const answer = useApi<FieldsAnswer>(fieldsPath(org.slug));
  const [editing, setEditing] = useState<{ index: number; field: CustomField } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = answer.data!;

  const save = async (fields: CustomField[]) => {
    await saveFields(org.slug, { fields, revision: a.revision });
    setNotice('Saved.');
    answer.reload();
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Extra fields on leads. Leave the lead types empty to show a field on every lead."
        actions={a.canManage ? <Button variant="contained" color="inherit" onClick={() => setEditing({ index: -1, field: blank() })}>Add field</Button> : undefined}
      />
      {!a.canManage && <Alert severity="info">Only owners and admins can change custom fields.</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
      <Card>
        {a.fields.length === 0 ? <Empty>No custom fields yet.</Empty> : (
          <Table size="small" aria-label="Custom fields">
            <TableHead>
              <TableRow>
                <TableCell>Label</TableCell>
                <TableCell>Kind</TableCell>
                <TableCell>Lead types</TableCell>
                <TableCell>Status</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {a.fields.map((f, i) => (
                <TableRow key={f.key}>
                  <TableCell>{f.label}{f.required ? ' *' : ''}<Typography variant="caption" color="text.secondary" component="div">{f.key}</Typography></TableCell>
                  <TableCell>{KINDS[f.kind]}</TableCell>
                  <TableCell>{f.leadTypes.length ? f.leadTypes.map((t) => labelOf(a.leadTypes, t)).join(', ') : 'All'}</TableCell>
                  <TableCell><StatusChip label={f.active ? 'On' : 'Off'} tone={f.active ? 'good' : 'neutral'} /></TableCell>
                  <TableCell align="right">{a.canManage && <Button size="small" color="inherit" onClick={() => setEditing({ index: i, field: f })}>Edit</Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {editing && (
        <FieldDialog
          field={editing.field}
          leadTypes={a.leadTypes}
          onClose={() => setEditing(null)}
          onSave={async (f) => {
            const next = editing.index < 0 ? [...a.fields, f] : a.fields.map((x, i) => (i === editing.index ? f : x));
            await save(next);
            setEditing(null);
          }}
        />
      )}
    </Stack>
  );
}

export function FieldDialog({ field, leadTypes, onClose, onSave }: Readonly<{ field: CustomField; leadTypes: Option[]; onClose: () => void; onSave: (f: CustomField) => Promise<void> }>) {
  const [draft, setDraft] = useState(field);
  const [optionText, setOptionText] = useState(field.options.map((o) => o.label).join('\n'));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<CustomField>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <FormDialog
      title={field.key ? `Edit ${field.label}` : 'Add field'}
      onClose={onClose}
      onFieldErrors={(fields) => {
        // The server answers "<index>.<field>"; show them on this form.
        setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.replace(/^\d+\./, ''), v])));
      }}
      onSubmit={async () => {
        const next = { ...draft, options: draft.kind === 'select' ? optionsOf(optionText, field.options) : [] };
        const c = check(fieldSchema, next);
        if (!c.ok) return { fields: c.errors };
        setErrors({});
        await onSave({ ...next, label: next.label.trim() });
      }}
    >
      <TextField size="small" label="Label" value={draft.label} onChange={(e) => set({ label: e.target.value })} error={Boolean(errors.label)} helperText={errors.label} />
      <TextField select size="small" label="Kind" value={draft.kind} disabled={Boolean(field.key)} onChange={(e) => set({ kind: e.target.value as FieldKind })} helperText={field.key ? 'The kind cannot change once leads may hold values.' : undefined}>
        {Object.entries(KINDS).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
      </TextField>
      {draft.kind === 'select' && (
        <TextField size="small" label="Options, one per line" multiline minRows={3} value={optionText} onChange={(e) => setOptionText(e.target.value)} error={Boolean(errors.options)} helperText={errors.options} />
      )}
      <TextField size="small" label="Hint (optional)" value={draft.hint} onChange={(e) => set({ hint: e.target.value })} error={Boolean(errors.hint)} helperText={errors.hint} />
      <TextField size="small" label="Placeholder (optional)" value={draft.placeholder} onChange={(e) => set({ placeholder: e.target.value })} error={Boolean(errors.placeholder)} helperText={errors.placeholder} />
      <Typography variant="subtitle2">Lead types</Typography>
      <FormGroup row>
        {leadTypes.map((t) => (
          <FormControlLabel
            key={t.value}
            label={t.label}
            control={<Checkbox checked={draft.leadTypes.includes(t.value)} onChange={(e) => set({ leadTypes: e.target.checked ? [...draft.leadTypes, t.value] : draft.leadTypes.filter((x) => x !== t.value) })} />}
          />
        ))}
      </FormGroup>
      <FormControlLabel label="Required" control={<Checkbox checked={draft.required} onChange={(e) => set({ required: e.target.checked })} />} />
      <FormControlLabel label="On" control={<Checkbox checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />} />
    </FormDialog>
  );
}
