/**
 * Dynamic fields: extra fields on the lead form, for every lead type or for the ones picked. A select has choices of
 * its own or takes them from an option list (Data › Option lists) and follows it. A field's key is made from its label
 * once and never changes, so values already on leads stay with it. Drag rows (or use the arrows) to reorder; the switch
 * turns a field on or off at once; a switched-off field keeps its saved values but leaves the form. Below them,
 * where the form's built-in details show (`LeadForm`).
 */
import { Card, check, FormDialog, notifyError, notifySuccess, ScrollBox, SectionHeader, useApi, useConfirm, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { fieldsPath, type CustomField, type FieldKind, type FieldsAnswer, type Option, type Shown } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';
import { optionListsPath, type OptionList } from './data/api.ts';
import { LeadFormGroups, shownFor, TypesPicker } from './LeadForm.tsx';
import { deleteField, reorderFields, saveField } from './leads/api.ts';
import { fieldSchema } from './schemas.ts';

export const KINDS: Record<FieldKind, string> = { text: 'Text', textarea: 'Long text', number: 'Number', boolean: 'Yes / no', date: 'Date', select: 'Select' };

const blank = (): CustomField => ({ key: '', label: '', kind: 'text', options: [], optionList: '', multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true });

/** A value made from a label, as the server makes keys ("Loud Music" → "loud-music"). */
export const slug = (label: string) => label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** "Option" per line → options (value made from the label, as the server does). */
export function optionsOf(text: string, old: Option[] = []): Option[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((label) => old.find((o) => o.label === label) ?? { value: slug(label), label });
}

/** `list` with the item at `from` moved to `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function CustomFields({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const answer = useApi<FieldsAnswer>(fieldsPath(org.slug));
  const [editing, setEditing] = useState<CustomField | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = answer.data!;
  const manage = a.canManage;

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      notifySuccess(done);
      answer.reload();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    }
  };
  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= a.fields.length || from === to) return;
    void run(() => reorderFields(org.slug, moved(a.fields, from, to).map((f) => f.key)), 'Order saved');
  };
  const remove = async (f: CustomField) => {
    const ok = await confirm({ title: `Delete “${f.label}”?`, message: 'Values already saved on leads are kept but no longer shown.', confirmLabel: 'Delete', destructive: true });
    if (ok) await run(() => deleteField(org.slug, f.key), 'Field deleted');
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Extra fields on the lead form, for the lead types you pick. Drag to reorder."
        actions={manage ? <Button variant="contained" color="inherit" onClick={() => setEditing(blank())}>Add field</Button> : undefined}
      />
      {!manage && <Alert severity="info">Only owners and admins can change dynamic fields.</Alert>}
      <Card>
        {a.fields.length === 0 ? <Empty>No dynamic fields yet.</Empty> : (
          <ScrollBox label="Dynamic fields">
            <Table size="small" aria-label="Dynamic fields">
              <TableHead>
                <TableRow>
                  {manage && <TableCell sx={{ width: 96 }}>Order</TableCell>}
                  <TableCell>Label</TableCell>
                  <TableCell>Kind</TableCell>
                  <TableCell>Shown for</TableCell>
                  <TableCell>Active</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {a.fields.map((f, i) => (
                  <TableRow
                    key={f.key}
                    draggable={manage}
                    onDragStart={() => setDragging(i)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragging !== null) reorder(dragging, i);
                      setDragging(null);
                    }}
                    sx={{ opacity: dragging === i ? 0.5 : 1 }}
                  >
                    {manage && (
                      <TableCell>
                        <Stack direction="row" sx={{ alignItems: 'center' }}>
                          <Typography aria-hidden sx={{ cursor: 'grab', color: 'text.secondary', px: 0.5 }}>⠿</Typography>
                          <IconButton size="small" aria-label={`Move ${f.label} up`} disabled={i === 0} onClick={() => reorder(i, i - 1)}>↑</IconButton>
                          <IconButton size="small" aria-label={`Move ${f.label} down`} disabled={i === a.fields.length - 1} onClick={() => reorder(i, i + 1)}>↓</IconButton>
                        </Stack>
                      </TableCell>
                    )}
                    <TableCell>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                        <span>{f.label}</span>
                        {f.required && <Chip size="small" label="required" />}
                        {f.kind === 'select' && f.multi && <Chip size="small" label="multi" />}
                      </Stack>
                      {f.hint && <Typography variant="caption" color="text.secondary" component="div">{f.hint}</Typography>}
                    </TableCell>
                    <TableCell>{KINDS[f.kind]}</TableCell>
                    <TableCell>{shownFor(shownOf(f), a.leadTypes)}</TableCell>
                    <TableCell>
                      <Switch
                        checked={f.active}
                        disabled={!manage}
                        slotProps={{ input: { 'aria-label': `${f.label} active` } }}
                        onChange={(e) => void run(() => saveField(org.slug, { ...f, active: e.target.checked }), e.target.checked ? 'Field switched on' : 'Field switched off')}
                      />
                    </TableCell>
                    <TableCell align="right">
                      {manage && (
                        <>
                          <Button size="small" color="inherit" onClick={() => setEditing(f)}>Edit</Button>
                          <Button size="small" color="error" onClick={() => void remove(f)}>Delete</Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      <LeadFormGroups types={a.leadTypes} canManage={manage} />
      {editing && (
        <FieldDialog
          field={editing}
          types={a.leadTypes}
          onClose={() => setEditing(null)}
          onSave={async (f) => {
            await saveField(org.slug, f);
            notifySuccess(f.key ? 'Field saved' : 'Field added');
            setEditing(null);
            answer.reload();
          }}
        />
      )}
    </Stack>
  );
}

function OptionsEditor({ options, onChange, error }: Readonly<{ options: Option[]; onChange: (o: Option[]) => void; error?: string }>) {
  const set = (i: number, patch: Partial<Option>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  return (
    <Stack spacing={1} role="group" aria-label="Options">
      <Typography variant="subtitle2">Options</Typography>
      {options.map((o, i) => (
        <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <TextField size="small" label={`Option ${i + 1} label`} value={o.label} onChange={(e) => set(i, { label: e.target.value, value: o.value && o.value !== slug(o.label) ? o.value : slug(e.target.value) })} />
          <TextField size="small" label={`Option ${i + 1} value`} value={o.value} onChange={(e) => set(i, { value: e.target.value })} />
          <IconButton size="small" aria-label={`Remove option ${i + 1}`} onClick={() => onChange(options.filter((_, j) => j !== i))}>✕</IconButton>
        </Stack>
      ))}
      <Button size="small" sx={{ alignSelf: 'flex-start' }} onClick={() => onChange([...options, { value: '', label: '' }])}>Add option</Button>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Stack>
  );
}

const OWN = '';

/** Where the choices of a select come from: its own, or one of the option lists. */
function ListPicker({ value, onChange, error }: Readonly<{ value: string; onChange: (key: string) => void; error?: string }>) {
  const { org } = usePortal();
  const lists = useApi<{ items: OptionList[] }>(optionListsPath(org.slug));
  const items = lists.data?.items ?? [];
  const problem = error ?? lists.error?.message;
  return (
    <TextField
      select size="small" label="Choices from" value={value} onChange={(e) => onChange(e.target.value)} error={Boolean(problem)}
      helperText={problem ?? (value ? 'The field follows the list: change the list and every form has it.' : undefined)}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
    >
      <MenuItem value={OWN}>Options of its own</MenuItem>
      {value && !items.some((l) => l.key === value) && <MenuItem value={value}>{value}</MenuItem>}
      {items.map((l) => <MenuItem key={l.key} value={l.key}>{`List: ${l.name}`}</MenuItem>)}
    </TextField>
  );
}

const shownOf = (f: CustomField): Shown => ({ every: f.leadTypes.length === 0, leadTypes: f.leadTypes });

export function FieldDialog({ field, types, onClose, onSave }: Readonly<{ field: CustomField; types: readonly Option[]; onClose: () => void; onSave: (f: CustomField) => Promise<void> }>) {
  const [draft, setDraft] = useState<CustomField>(field);
  const [shown, setShown] = useState<Shown>(() => shownOf(field));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<CustomField>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <FormDialog
      title={field.key ? `Edit ${field.label}` : 'Add field'}
      onClose={onClose}
      onFieldErrors={(fields) => setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.replace(/^\d+\./, ''), v])))}
      onSubmit={async () => {
        const listed = draft.kind === 'select' && draft.optionList !== OWN;
        const next = { ...draft, label: draft.label.trim(), leadTypes: shown.leadTypes, optionList: listed ? draft.optionList : OWN, options: draft.kind === 'select' && !listed ? draft.options.filter((o) => o.label.trim()).map((o) => ({ label: o.label.trim(), value: o.value.trim() || slug(o.label) })) : [], multi: draft.kind === 'select' && draft.multi };
        const c = check(fieldSchema, next);
        const found: Record<string, string> = c.ok ? {} : { ...c.errors };
        if (!shown.every && shown.leadTypes.length === 0) found.leadTypes = 'Pick at least one lead type, or switch the field off.';
        if (Object.keys(found).length) return { fields: found };
        setErrors({});
        await onSave(next);
      }}
    >
      <TextField size="small" label="Label" value={draft.label} onChange={(e) => set({ label: e.target.value })} error={Boolean(errors.label)} helperText={errors.label ?? (field.key ? `Key: ${field.key}` : 'The key is made from the label and never changes.')} />
      <TextField select size="small" label="Kind" value={draft.kind} disabled={Boolean(field.key)} onChange={(e) => set({ kind: e.target.value as FieldKind })} helperText={field.key ? 'The kind cannot change once leads may hold values.' : undefined}>
        {Object.entries(KINDS).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
      </TextField>
      {draft.kind === 'select' && (
        <>
          <ToggleButtonGroup exclusive size="small" value={draft.multi ? 'multi' : 'single'} onChange={(_, v: string | null) => v && set({ multi: v === 'multi' })} aria-label="Choices">
            <ToggleButton value="single">Single choice</ToggleButton>
            <ToggleButton value="multi">Multiple choices</ToggleButton>
          </ToggleButtonGroup>
          <ListPicker value={draft.optionList} onChange={(optionList) => set({ optionList })} error={errors.optionList} />
          {!draft.optionList && <OptionsEditor options={draft.options} onChange={(options) => set({ options })} error={errors.options} />}
        </>
      )}
      <TypesPicker label="Shown for" value={shown} types={types} onChange={setShown} helperText={errors.leadTypes} />
      <TextField size="small" label="Placeholder (optional)" value={draft.placeholder} onChange={(e) => set({ placeholder: e.target.value })} error={Boolean(errors.placeholder)} helperText={errors.placeholder} />
      <TextField size="small" label="Default value (optional)" value={draft.defaultValue} onChange={(e) => set({ defaultValue: e.target.value })} helperText={draft.kind === 'select' && draft.multi ? 'Option values, separated by commas' : undefined} />
      <TextField size="small" label="Hint (optional)" value={draft.hint} onChange={(e) => set({ hint: e.target.value })} error={Boolean(errors.hint)} helperText={errors.hint} />
      <FormControlLabel label="Required" control={<Checkbox checked={draft.required} onChange={(e) => set({ required: e.target.checked })} />} />
      <FormControlLabel label="Active" control={<Checkbox checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />} />
    </FormDialog>
  );
}
