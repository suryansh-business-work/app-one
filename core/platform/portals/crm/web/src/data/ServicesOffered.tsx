/**
 * CRM › Data › Services offered: service titles filed under the organization's own group and sub-group, each shown on
 * the lead forms of the lead types it applies to.
 */
import {
  type DataColumn, DataTable, formatDateTime, FormAutocomplete, FormDialog, FormSwitch, FormTags, FormText, notifyError, notifySuccess, StatusChip, type TableQuery, useConfirm,
  useFormField, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import HandymanOutlinedIcon from '@mui/icons-material/HandymanOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { serviceSchema, servicesSchema } from '../schemas.ts';
import { createServices, deleteService, listServices, serviceGroups, targetLabels, updateService, type LeadType, type ServiceGroups, type ServiceRow } from './api.ts';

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
export function TargetSwitches({ types: every }: Readonly<{ types: readonly LeadType[] }>) {
  const { value, onChange, inputRef } = useFormField<string[]>('appliesTo');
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
        <FormControlLabel control={<Switch checked={all} slotProps={{ input: { ref: inputRef } }} onChange={(e) => onChange(e.target.checked ? types.map((t) => t.value) : [])} />} label="All lead types" />
      </Stack>
      {value.length === 0 && <Alert severity="warning" sx={{ py: 0 }}>Turn on at least one lead type.</Alert>}
    </Stack>
  );
}

/** Add one or many titles under one group (required) and optional sub-group, for the lead types switched on. */
export function AddServicesDialog({ types, onClose, onAdded }: Readonly<{ types: readonly LeadType[]; onClose: () => void; onAdded: (added: number, skipped: number) => void }>) {
  const { org } = usePortal();
  const [groups, setGroups] = useState<ServiceGroups['groups']>([]);
  const form = useSchemaForm(servicesSchema, {
    defaultValues: { group: '', subGroup: '', titles: [] as string[], appliesTo: types.filter((t) => !t.hidden).map((t) => t.value) },
    onSubmit: async (values) => {
      const out = await createServices(org.slug, values);
      onAdded(out.created.length, out.skipped);
    },
  });
  const { setValue } = form;
  const group = form.watch('group').trim();

  useEffect(() => {
    let live = true;
    serviceGroups(org.slug).then((g) => { if (live) setGroups(g.groups); }).catch(() => undefined);
    return () => { live = false; };
  }, [org.slug]);

  // A sub-group belongs to its group.
  useEffect(() => setValue('subGroup', ''), [group, setValue]);

  const subGroups = groups.find((g) => g.group.toLowerCase() === group.toLowerCase())?.subGroups ?? [];
  const named = (names: readonly string[]) => names.map((name) => ({ value: name, label: name }));

  return (
    <FormDialog title={ADD} submitLabel="Add" busyLabel="Adding…" form={form} onClose={onClose}>
      <FormAutocomplete name="group" label="Group" required freeSolo options={named(groups.map((g) => g.group))} hint="Top-level group: pick one or type a new one" />
      <FormAutocomplete
        name="subGroup" label="Sub-group" freeSolo options={named(subGroups)} disabled={!group}
        hint={group && subGroups.length === 0 ? 'No sub-groups under this group yet. Type one, or leave it empty.' : 'Optional'}
      />
      <FormTags name="titles" label="Service titles" required placeholder="Type a title and press Enter" hint="Add one or more (e.g. Catering, Decor, Sound)" />
      <Divider flexItem />
      <TargetSwitches types={types} />
    </FormDialog>
  );
}

/** Edit one service's title, active switch and lead types. The group stays. */
export function EditServiceDialog({ service, types, onClose, onSaved }: Readonly<{ service: ServiceRow; types: readonly LeadType[]; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(serviceSchema, {
    defaultValues: { title: service.title, active: service.active, appliesTo: service.appliesTo },
    onSubmit: async (values) => {
      await updateService(org.slug, service.id, values);
      onSaved();
    },
  });
  return (
    <FormDialog title="Edit service offered" description={service.subGroup ? `${service.group} › ${service.subGroup}` : service.group} form={form} onClose={onClose}>
      <FormText name="title" label="Title" required autoFocus hint="Duplicate titles in the same group are blocked." />
      <FormSwitch name="active" label="Active" />
      <Divider flexItem />
      <TargetSwitches types={types} />
    </FormDialog>
  );
}
