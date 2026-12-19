/**
 * CRM › Data › Services offered: service titles filed under the organization's own group and sub-group, each shown on
 * the lead forms of the lead types it applies to.
 */
import {
  DataTable, formatDateTime, notifyError, notifySuccess, StatusChip, useConfirm, usePortal, type DataColumn, type TableQuery,
} from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import HandymanOutlinedIcon from '@mui/icons-material/HandymanOutlined';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createServices, deleteService, listServices, normalizeTitles, serviceGroups, targetLabels, updateService,
  type LeadType, type ServiceDraft, type ServiceGroups, type ServiceRow,
} from './api.ts';

const ADD = 'Add service offered';

/** The lead types (from the leads' "Lead type" field), so the page paints before the groups load. */
function useLeadTypes(): LeadType[] {
  const { definition } = usePortal();
  return useMemo(
    () => definition.modules.find((m) => m.id === 'leads')?.fields.find((f) => f.key === 'leadType')?.options ?? [],
    [definition],
  );
}

export function ServicesOffered({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const types = useLeadTypes();
  const refetch = useRef<(() => void) | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ServiceRow | null>(null);

  const remove = useCallback(async (s: ServiceRow) => {
    const yes = await confirm({ title: 'Delete service', message: `Delete service "${s.title}"?`, confirmLabel: 'Delete', destructive: true });
    if (!yes) return;
    try {
      await deleteService(org.slug, s.id);
      notifySuccess('Service deleted');
      refetch.current?.();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Deleting failed');
    }
  }, [confirm, org.slug]);

  const columns = useMemo<DataColumn<ServiceRow>[]>(() => [
    { field: 'title', header: 'Title', hideable: false, minWidth: 180, render: (s) => <Typography variant="body2" component="span" sx={{ fontWeight: 700 }}>{s.title}</Typography> },
    { field: 'group', header: 'Group', sortable: false, minWidth: 140, render: (s) => s.group || '—' },
    { field: 'subGroup', header: 'Sub-group', sortable: false, minWidth: 140, render: (s) => s.subGroup || '—' },
    {
      field: 'appliesTo', header: 'Applies to', sortable: false, filterable: false, minWidth: 180,
      exportValue: (s) => targetLabels(s.appliesTo, types).join(', ') || '—',
      render: (s) => {
        const labels = targetLabels(s.appliesTo, types);
        if (labels.length === 0) return '—';
        return (
          <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap', py: 0.5 }}>
            {labels.map((l) => <Chip key={l} size="small" variant="outlined" color="primary" label={l} />)}
          </Stack>
        );
      },
    },
    ...types.map((t): DataColumn<ServiceRow> => ({ field: `for_${t.value}`, header: `For ${t.label}`, type: 'boolean', hidden: true, width: 130 })),
    { field: 'active', header: 'Active', type: 'boolean', render: (s) => <StatusChip label={s.active ? 'Active' : 'Inactive'} tone={s.active ? 'good' : 'neutral'} /> },
    { field: 'sortOrder', header: 'Sort', type: 'number', hidden: true, width: 90 },
    { field: 'createdAt', header: 'Created', type: 'date', render: (s) => formatDateTime(s.createdAt) },
    {
      field: 'actions', header: 'Actions', type: 'actions', align: 'right',
      render: (s) => (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Tooltip title="Edit"><IconButton size="small" aria-label={`Edit ${s.title}`} onClick={(e) => { e.stopPropagation(); setEditing(s); }}><EditOutlinedIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Delete"><IconButton size="small" color="error" aria-label={`Delete ${s.title}`} onClick={(e) => { e.stopPropagation(); void remove(s); }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
        </Stack>
      ),
    },
  ], [remove, types]);

  const fetchRows = useCallback((query: TableQuery, signal: AbortSignal) => listServices(org.slug, query, signal), [org.slug]);

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <HandymanOutlinedIcon color="primary" />
        <Box>
          <Typography component="h1" variant="h1">{title}</Typography>
          <Typography variant="body2" color="text.secondary">
            Service titles filed under a group and sub-group. Each lead form offers the titles switched on for its lead type.
          </Typography>
        </Box>
      </Stack>
      <DataTable<ServiceRow>
        tableId="crm-services-offered"
        ariaLabel={title}
        columns={columns}
        fetchRows={fetchRows}
        getRowId={(s) => s.id}
        rowLabel={(s) => s.title}
        onRowClick={setEditing}
        searchPlaceholder="Search title or slug"
        emptyText={'No services yet. Click "Add service offered" to create your first one.'}
        refetchRef={refetch}
        toolbarActions={<Button size="small" variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{ADD}</Button>}
      />
      {adding && (
        <AddServicesDialog
          types={types}
          onClose={() => setAdding(false)}
          onAdded={(n, skipped) => {
            setAdding(false);
            notifySuccess(skipped ? `${n} added, ${skipped} already in the group` : `${n} added`);
            refetch.current?.();
          }}
        />
      )}
      {editing && (
        <EditServiceDialog
          service={editing}
          types={types}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); notifySuccess('Service saved'); refetch.current?.(); }}
        />
      )}
    </Stack>
  );
}

/**
 * One switch per lead type a service can show on, plus "All lead types" (on turns every type on, off turns them
 * all off). At least one must stay on.
 */
export function TargetSwitches({ types: every, value, onChange }: Readonly<{ types: readonly LeadType[]; value: readonly string[]; onChange: (next: string[]) => void }>) {
  // A switched-off lead type shows only while the service is still on for it.
  const types = every.filter((t) => !t.hidden || value.includes(t.value));
  const all = types.length > 0 && types.every((t) => value.includes(t.value));
  const toggle = (type: string, on: boolean) => onChange(types.map((t) => t.value).filter((v) => (v === type ? on : value.includes(v))));
  return (
    <Stack spacing={0.5}>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: 0.4 }}>
        AVAILABLE FOR · lead forms that show this service
      </Typography>
      <Stack direction="row" useFlexGap spacing={2} sx={{ flexWrap: 'wrap' }}>
        {types.map((t) => (
          <FormControlLabel key={t.value} control={<Switch checked={value.includes(t.value)} onChange={(e) => toggle(t.value, e.target.checked)} />} label={t.label} />
        ))}
        <FormControlLabel control={<Switch checked={all} onChange={(e) => onChange(e.target.checked ? types.map((t) => t.value) : [])} />} label="All lead types" />
      </Stack>
      {value.length === 0 && <Alert severity="warning" sx={{ py: 0 }}>Turn on at least one lead type.</Alert>}
    </Stack>
  );
}

/** Add one or many titles under one group (required) and optional sub-group, for the lead types switched on. */
export function AddServicesDialog({ types, onClose, onAdded }: Readonly<{ types: readonly LeadType[]; onClose: () => void; onAdded: (added: number, skipped: number) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<ServiceDraft>(() => ({ group: '', subGroup: '', titles: [], appliesTo: types.filter((t) => !t.hidden).map((t) => t.value) }));
  const [titleInput, setTitleInput] = useState('');
  const [groups, setGroups] = useState<ServiceGroups['groups']>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    serviceGroups(org.slug).then((g) => { if (live) setGroups(g.groups); }).catch(() => undefined);
    return () => { live = false; };
  }, [org.slug]);

  const set = (patch: Partial<ServiceDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const subGroups = groups.find((g) => g.group.toLowerCase() === draft.group.trim().toLowerCase())?.subGroups ?? [];
  const ready = draft.group.trim() !== '' && draft.titles.length > 0 && draft.appliesTo.length > 0;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await createServices(org.slug, draft);
      onAdded(out.created.length, out.skipped);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Adding failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="add-service-title">
      <DialogTitle id="add-service-title">{ADD}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        <Stack spacing={2} sx={{ mt: 0.5 }}>
          <Autocomplete
            freeSolo size="small" options={groups.map((g) => g.group)} value={draft.group}
            inputValue={draft.group} onInputChange={(_, v) => set({ group: v, subGroup: '' })}
            renderInput={(params) => <TextField {...params} label="Group" required helperText="Top-level group: pick one or type a new one" />}
          />
          <Autocomplete
            freeSolo size="small" options={subGroups} value={draft.subGroup} disabled={!draft.group.trim()}
            inputValue={draft.subGroup} onInputChange={(_, v) => set({ subGroup: v })}
            renderInput={(params) => (
              <TextField
                {...params} label="Sub-group"
                helperText={draft.group.trim() && subGroups.length === 0 ? 'No sub-groups under this group yet. Type one, or leave it empty.' : 'Optional'}
              />
            )}
          />
          <Autocomplete
            multiple freeSolo size="small" options={[]} value={draft.titles}
            inputValue={titleInput} onInputChange={(_, v) => setTitleInput(v)}
            onChange={(_, v) => { set({ titles: normalizeTitles(v as string[]) }); setTitleInput(''); }}
            renderValue={(tags, getItemProps) => tags.map((tag, index) => <Chip size="small" label={tag} {...getItemProps({ index })} key={tag} />)}
            renderInput={(params) => (
              <TextField {...params} label="Service titles" required placeholder="Type a title and press Enter" helperText="Add one or more (e.g. Catering, Decor, Sound)" />
            )}
          />
          <Divider flexItem />
          <TargetSwitches types={types} value={draft.appliesTo} onChange={(appliesTo) => set({ appliesTo })} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={busy || !ready}>{busy ? 'Adding…' : 'Add'}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Edit one service's title, active switch and lead types. The group stays. */
export function EditServiceDialog({ service, types, onClose, onSaved }: Readonly<{ service: ServiceRow; types: readonly LeadType[]; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const [title, setTitle] = useState(service.title);
  const [active, setActive] = useState(service.active);
  const [appliesTo, setAppliesTo] = useState<string[]>(service.appliesTo);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await updateService(org.slug, service.id, { title: title.trim(), active, appliesTo });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="edit-service-title">
      <DialogTitle id="edit-service-title">Edit service offered</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        <Stack spacing={2} sx={{ mt: 0.5 }}>
          <Typography variant="body2" color="text.secondary">
            {service.subGroup ? `${service.group} › ${service.subGroup}` : service.group}
          </Typography>
          <TextField
            size="small" label="Title" required fullWidth autoFocus value={title} onChange={(e) => setTitle(e.target.value)}
            helperText="Duplicate titles in the same group are blocked."
          />
          <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Active" />
          <Divider flexItem />
          <TargetSwitches types={types} value={appliesTo} onChange={setAppliesTo} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy || !title.trim() || appliesTo.length === 0}>{busy ? 'Saving…' : 'Save'}</Button>
      </DialogActions>
    </Dialog>
  );
}
