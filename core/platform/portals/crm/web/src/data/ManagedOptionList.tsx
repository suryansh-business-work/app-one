/**
 * One managed option list, edited in place: search, "Add <entry>", rows with their place, name (an "Inactive" chip
 * when off), an active switch that saves at once, and inline edit and delete.
 */
import { FormDialog, FormField, FormProblem, FormScope, FormSelect, FormText, notifySuccess, ScrollBox, useConfirm, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import SearchIcon from '@mui/icons-material/Search';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { leadCount } from '../common.tsx';
import { insteadSchema, optionSchema } from '../schemas.ts';
import {
  createOption, deleteOption, filterOptions, listOptions, nextOrder, sortOptions, updateOption, type ManagedOption, type OptionList,
} from './api.ts';

/** Every lead form offers it, in the list or not. */
const OTHER = 'Other';

/** The plural of an entry word for the empty text ("amenity" → "amenities"). */
export function plural(word: string): string {
  const w = word.trim() || 'option';
  if (/[^aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(w)) return `${w}es`;
  return `${w}s`;
}

/** A new entry or the one being changed, in its place in the table. */
function EditRow({ row, placeholder, onSave, onCancel }: Readonly<{
  row: { name: string; sortOrder: number; active: boolean }; placeholder: string; onCancel: () => void;
  onSave: (value: { name: string; sortOrder: number; active: boolean }) => Promise<void>;
}>) {
  const form = useSchemaForm(optionSchema, { defaultValues: { name: row.name, sortOrder: String(row.sortOrder), active: row.active }, onSubmit: onSave });
  return (
    <FormScope value={form}>
      <TableRow sx={{ '& > td': { verticalAlign: 'top' } }}>
        <TableCell><FormText name="sortOrder" slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Order' } }} /></TableCell>
        <TableCell>
          <FormText
            name="name" autoFocus placeholder={placeholder} slotProps={{ htmlInput: { 'aria-label': 'Name' } }}
            onKeyDown={(e) => { if (e.key === 'Enter') void form.submit(); if (e.key === 'Escape') onCancel(); }}
          />
          <FormProblem problem={form.problem} />
        </TableCell>
        <TableCell>
          <FormField<boolean> name="active">
            {({ value, onChange }) => <Switch checked={value} onChange={(e) => onChange(e.target.checked)} slotProps={{ input: { 'aria-label': 'Active' } }} />}
          </FormField>
        </TableCell>
        <TableCell align="right">
          <Tooltip title="Save" describeChild><span><IconButton size="small" color="primary" aria-label="Save" onClick={() => void form.submit()} disabled={form.busy}><SaveOutlinedIcon fontSize="small" /></IconButton></span></Tooltip>
          <Tooltip title="Cancel" describeChild><span><IconButton size="small" aria-label="Cancel" onClick={onCancel} disabled={form.busy}><CloseIcon fontSize="small" /></IconButton></span></Tooltip>
        </TableCell>
      </TableRow>
    </FormScope>
  );
}

function ReadRow({ row, busy, disableActions, onToggleActive, onEdit, onDelete }: Readonly<{
  row: ManagedOption; busy: boolean; disableActions: boolean; onToggleActive: () => void; onEdit: () => void; onDelete: () => void;
}>) {
  return (
    <TableRow hover>
      <TableCell>{row.sortOrder}</TableCell>
      <TableCell>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{row.name}</Typography>
          {!row.active && <Chip size="small" label="Inactive" color="warning" />}
          {Boolean(row.leads) && <Typography variant="caption" color="text.secondary">{leadCount(row.leads!)}</Typography>}
        </Stack>
      </TableCell>
      <TableCell>
        <Switch checked={row.active} onChange={onToggleActive} disabled={busy} slotProps={{ input: { 'aria-label': `Active: ${row.name}` } }} />
      </TableCell>
      <TableCell align="right">
        <Tooltip title="Edit" describeChild><span><IconButton size="small" aria-label={`Edit ${row.name}`} onClick={onEdit} disabled={disableActions}><EditOutlinedIcon fontSize="small" /></IconButton></span></Tooltip>
        <Tooltip title="Delete" describeChild><span><IconButton size="small" color="error" aria-label={`Delete ${row.name}`} onClick={onDelete} disabled={disableActions}><DeleteOutlineIcon fontSize="small" /></IconButton></span></Tooltip>
      </TableCell>
    </TableRow>
  );
}

/** Deletes an entry leads have: they get the entry picked here instead. */
function DeleteUsed({ row, rows, onDelete, onClose }: Readonly<{
  row: ManagedOption; rows: readonly ManagedOption[]; onDelete: (moveTo: string) => Promise<void>; onClose: () => void;
}>) {
  const form = useSchemaForm(insteadSchema, { defaultValues: { to: '' }, onSubmit: ({ to }) => onDelete(to) });
  const names = rows.filter((r) => r.active && r.id !== row.id && r.name !== OTHER).map((r) => r.name);
  if (row.name !== OTHER) names.push(OTHER);
  return (
    <FormDialog
      title={`Delete "${row.name}"`} submitLabel="Delete" busyLabel="Deleting…" danger form={form} onClose={onClose}
      description={`${leadCount(row.leads!)} ${row.leads === 1 ? 'has' : 'have'} it. Pick what they get instead, or cancel and switch it off: then they keep it and new picks lose it.`}
    >
      <FormSelect name="to" label="Change it on those leads to" options={names.map((n) => ({ value: n, label: n }))} />
    </FormDialog>
  );
}

export function ManagedOptionList({ list, onChanged }: Readonly<{ list: OptionList; onChanged?: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [rows, setRows] = useState<ManagedOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ManagedOption | 'new' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ManagedOption | null>(null);
  const item = list.itemName || 'option';
  const addLabel = `Add ${item}`;

  const reload = useCallback(async () => {
    try {
      const out = await listOptions(org.slug, list.key);
      setRows(sortOptions(out.items));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Loading failed');
    } finally {
      setLoading(false);
    }
  }, [org.slug, list.key]);

  useEffect(() => { void reload(); }, [reload]);

  const visible = useMemo(() => filterOptions(rows, search), [rows, search]);

  const changed = async () => {
    setProblem(null);
    await reload();
    onChanged?.();
  };

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      await changed();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  const edit = (row: ManagedOption | 'new') => { setEditing(row); setProblem(null); };
  const editRow = (id?: string, row = { name: '', sortOrder: nextOrder(rows), active: true }) => (
    <EditRow
      key={id} row={row} placeholder={`e.g. a new ${item}`} onCancel={() => setEditing(null)}
      onSave={async (value) => {
        await (id ? updateOption(org.slug, list.key, id, value) : createOption(org.slug, list.key, value));
        await changed();
        setEditing(null);
      }}
    />
  );

  const remove = async (row: ManagedOption) => {
    if (row.leads) { setDeleting(row); return; }
    const yes = await confirm({
      title: `Delete "${row.name}"`, message: 'No lead has it. Forms stop offering it.', confirmLabel: 'Delete', destructive: true,
    });
    if (yes) await run(() => deleteOption(org.slug, list.key, row.id));
  };

  return (
    <Card>
      <CardContent>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
          <TextField
            size="small" placeholder={`Search ${plural(item)}…`} value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 220, flex: 1 }}
            slotProps={{
              input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
              htmlInput: { 'aria-label': `Search ${plural(item)}` },
            }}
          />
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => edit('new')} disabled={busy || Boolean(editing)}>{addLabel}</Button>
        </Stack>
        {loadError && <Alert severity="error" sx={{ mb: 1 }}>{loadError}</Alert>}
        {problem && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setProblem(null)}>{problem}</Alert>}
        {loading && rows.length === 0 ? (
          <Stack sx={{ alignItems: 'center', py: 4 }}><CircularProgress aria-label="Loading" /></Stack>
        ) : (
          <ScrollBox label={list.name}>
            <Table size="small" aria-label={list.name}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: 80 }}>Order</TableCell>
                  <TableCell>Name</TableCell>
                  <TableCell sx={{ width: 90 }}>Active</TableCell>
                  <TableCell sx={{ width: 110 }} align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {editing === 'new' && editRow()}
                {rows.length === 0 && !editing && (
                  <TableRow><TableCell colSpan={4} align="center">
                    <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>{`No ${plural(item)} yet. Add the first one with "${addLabel}".`}</Typography>
                  </TableCell></TableRow>
                )}
                {rows.length > 0 && visible.length === 0 && !editing && (
                  <TableRow><TableCell colSpan={4} align="center">
                    <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>No matches for your search.</Typography>
                  </TableCell></TableRow>
                )}
                {visible.map((row) => (editing !== 'new' && editing?.id === row.id ? editRow(row.id, row) : (
                  <ReadRow
                    key={row.id} row={row} busy={busy} disableActions={busy || Boolean(editing)}
                    onToggleActive={() => void run(() => updateOption(org.slug, list.key, row.id, { active: !row.active }))}
                    onEdit={() => edit(row)}
                    onDelete={() => void remove(row)}
                  />
                )))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
        {deleting && (
          <DeleteUsed
            row={deleting} rows={rows} onClose={() => setDeleting(null)}
            onDelete={async (to) => {
              await deleteOption(org.slug, list.key, deleting.id, to);
              notifySuccess(`"${deleting.name}" is deleted. Its leads get "${to}" in the background.`);
              setDeleting(null);
              await changed();
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
