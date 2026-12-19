/**
 * One managed option list, edited in place: search, "Add <entry>", rows with their place, name (an "Inactive" chip
 * when off), an active switch that saves at once, and inline edit and delete.
 */
import { FormDialog, notifySuccess, ScrollBox, useConfirm, usePortal } from '@dashapp/platform-ui';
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
import MenuItem from '@mui/material/MenuItem';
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
import {
  createOption, deleteOption, filterOptions, listOptions, nextOrder, parseOrder, sortOptions, updateOption, type ManagedOption, type OptionList,
} from './api.ts';

/** Every lead form offers it, in the list or not. */
const OTHER = 'Other';

export type EditRow = { id?: string; name: string; sortOrder: string; active: boolean };

/** The plural of an entry word for the empty text ("amenity" → "amenities"). */
export function plural(word: string): string {
  const w = word.trim() || 'option';
  if (/[^aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(w)) return `${w}es`;
  return `${w}s`;
}

function EditRowView({ draft, setDraft, onSave, onCancel, busy, placeholder }: Readonly<{
  draft: EditRow; setDraft: (r: EditRow) => void; onSave: () => void; onCancel: () => void; busy: boolean; placeholder: string;
}>) {
  return (
    <TableRow>
      <TableCell>
        <TextField
          size="small" value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })} sx={{ width: 70 }}
          slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Order' } }}
        />
      </TableCell>
      <TableCell>
        <TextField
          size="small" fullWidth autoFocus placeholder={placeholder} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') onSave(); if (e.key === 'Escape') onCancel(); }}
          slotProps={{ htmlInput: { 'aria-label': 'Name' } }}
        />
      </TableCell>
      <TableCell>
        <Switch checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} slotProps={{ input: { 'aria-label': 'Active' } }} />
      </TableCell>
      <TableCell align="right">
        <Tooltip title="Save" describeChild><span><IconButton size="small" color="primary" aria-label="Save" onClick={onSave} disabled={busy}><SaveOutlinedIcon fontSize="small" /></IconButton></span></Tooltip>
        <Tooltip title="Cancel" describeChild><span><IconButton size="small" aria-label="Cancel" onClick={onCancel} disabled={busy}><CloseIcon fontSize="small" /></IconButton></span></Tooltip>
      </TableCell>
    </TableRow>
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
  const [to, setTo] = useState('');
  const names = rows.filter((r) => r.active && r.id !== row.id && r.name !== OTHER).map((r) => r.name);
  if (row.name !== OTHER) names.push(OTHER);
  return (
    <FormDialog
      title={`Delete "${row.name}"`} submitLabel="Delete" busyLabel="Deleting…" danger disabled={!to} onClose={onClose} onSubmit={() => onDelete(to)}
      description={`${leadCount(row.leads!)} ${row.leads === 1 ? 'has' : 'have'} it. Pick what they get instead, or cancel and switch it off: then they keep it and new picks lose it.`}
    >
      <TextField select size="small" label="Change it on those leads to" value={to} onChange={(e) => setTo(e.target.value)}>
        {names.map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
      </TextField>
    </FormDialog>
  );
}

export function ManagedOptionList({ list, onChanged }: Readonly<{ list: OptionList; onChanged?: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [rows, setRows] = useState<ManagedOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditRow | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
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

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      setFormError(null);
      await reload();
      onChanged?.();
      return true;
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Saving failed');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startCreate = () => { setDraft({ name: '', sortOrder: String(nextOrder(rows)), active: true }); setFormError(null); };

  const save = async () => {
    const row = draft!;
    const name = row.name.trim();
    if (!name) { setFormError('Name is required.'); return; }
    const sortOrder = parseOrder(row.sortOrder);
    if (sortOrder === null) { setFormError('Use a whole number from 0 up.'); return; }
    const value = { name, sortOrder, active: row.active };
    const ok = await run(() => (row.id ? updateOption(org.slug, list.key, row.id, value) : createOption(org.slug, list.key, value)));
    if (ok) setDraft(null);
  };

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
          <Button variant="outlined" startIcon={<AddIcon />} onClick={startCreate} disabled={busy || Boolean(draft)}>{addLabel}</Button>
        </Stack>
        {loadError && <Alert severity="error" sx={{ mb: 1 }}>{loadError}</Alert>}
        {formError && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setFormError(null)}>{formError}</Alert>}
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
                {draft && !draft.id && (
                  <EditRowView draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} busy={busy} placeholder={`e.g. a new ${item}`} />
                )}
                {rows.length === 0 && !draft && (
                  <TableRow><TableCell colSpan={4} align="center">
                    <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>{`No ${plural(item)} yet. Add the first one with "${addLabel}".`}</Typography>
                  </TableCell></TableRow>
                )}
                {rows.length > 0 && visible.length === 0 && !draft && (
                  <TableRow><TableCell colSpan={4} align="center">
                    <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>No matches for your search.</Typography>
                  </TableCell></TableRow>
                )}
                {visible.map((row) => (draft?.id === row.id ? (
                  <EditRowView key={row.id} draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} busy={busy} placeholder={`e.g. a new ${item}`} />
                ) : (
                  <ReadRow
                    key={row.id} row={row} busy={busy} disableActions={busy || Boolean(draft)}
                    onToggleActive={() => void run(() => updateOption(org.slug, list.key, row.id, { active: !row.active }))}
                    onEdit={() => { setDraft({ id: row.id, name: row.name, sortOrder: String(row.sortOrder), active: row.active }); setFormError(null); }}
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
              await reload();
              onChanged?.();
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
