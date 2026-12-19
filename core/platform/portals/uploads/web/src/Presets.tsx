/** The picture shapes the crop tool offers, and their events for other portals. */
import {
  type DataColumn, DataTable, errorMessage, FormDialog, FormNumber, FormSwitch, FormText, notifyError, notifySuccess, Problem, request, rules as checks, SectionHeader, StatusChip, useApi, useConfirm,
  useSchemaForm, y,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { libraryApi, useLibrary, type Preset, type RulesView } from './api.ts';

const side = y.number().required('Enter a whole number.').integer('Enter a whole number.').min(16, 'At least 16 pixels.').max(8192, 'At most 8192 pixels.');
const PRESET = y.object({ name: checks.text(80).required('Enter a name.'), width: side, height: side, active: y.boolean() });

function PresetDialog({ preset, onClose, onDone }: Readonly<{ preset: Preset | null; onClose: () => void; onDone: () => void }>) {
  const { org } = useLibrary();
  const form = useSchemaForm(PRESET, {
    defaultValues: { name: preset?.name ?? '', width: String(preset?.width ?? 1200), height: String(preset?.height ?? 800), active: preset?.active ?? true },
    onSubmit: async (body) => {
      await request(libraryApi(org, preset ? `/presets/${preset.id}` : '/presets'), { method: preset ? 'PUT' : 'POST', body });
      notifySuccess('Crop preset saved.');
      onDone();
    },
  });
  return (
    <FormDialog title={preset ? `Change “${preset.name}”` : 'New crop preset'} maxWidth="xs" onClose={onClose} form={form}>
      <FormText name="name" label="Name" required />
      <Stack direction="row" spacing={1}><FormNumber name="width" label="Width (pixels)" required /><FormNumber name="height" label="Height (pixels)" required /></Stack>
      <FormSwitch name="active" label="Offer it in the crop tool" />
    </FormDialog>
  );
}

export function Presets({ title }: Readonly<{ title: string }>) {
  const { org, admin } = useLibrary();
  const confirm = useConfirm();
  const rules = useApi<RulesView>(libraryApi(org, '/rules'));
  const [open, setOpen] = useState<{ preset: Preset | null } | null>(null);
  const remove = async (p: Preset) => {
    if (!(await confirm({ title: `Delete “${p.name}”?`, message: 'Pictures cut with it stay as they are.', confirmLabel: 'Delete', destructive: true }))) return;
    try {
      await request(libraryApi(org, `/presets/${p.id}`), { method: 'DELETE' });
      notifySuccess('Crop preset deleted.');
      rules.reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  const columns: DataColumn<Preset>[] = [
    { field: 'name', header: 'Name', hideable: false },
    { field: 'width', header: 'Width', type: 'number' },
    { field: 'height', header: 'Height', type: 'number' },
    { field: 'active', header: 'Offered', type: 'boolean', render: (p) => <StatusChip label={p.active ? 'Offered' : 'Hidden'} tone={p.active ? 'good' : 'neutral'} /> },
  ];
  const buttons: DataColumn<Preset> = {
    field: 'buttons', header: 'Actions', type: 'actions',
    render: (p) => (
      <>
        <Button size="small" color="inherit" onClick={() => setOpen({ preset: p })}>Change</Button>
        <Button size="small" color="error" onClick={() => void remove(p)}>Delete</Button>
      </>
    ),
  };
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Picture shapes the crop tool offers." actions={admin && <Button variant="contained" onClick={() => setOpen({ preset: null })}>New crop preset</Button>} />
      {rules.error && <Problem error={rules.error} retry={rules.reload} />}
      {rules.data && (
        <DataTable<Preset>
          tableId="uploads-presets"
          ariaLabel="Crop presets"
          columns={admin ? [...columns, buttons] : columns}
          rows={rules.data.presets}
          getRowId={(p) => p.id}
          defaultSort={{ field: 'name', dir: 'asc' }}
          savedViews={false}
          emptyText="No crop presets yet."
        />
      )}
      {open && <PresetDialog preset={open.preset} onClose={() => setOpen(null)} onDone={() => { setOpen(null); rules.reload(); }} />}
    </Stack>
  );
}
