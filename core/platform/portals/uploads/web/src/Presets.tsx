/** The picture shapes the crop tool offers, and their events for other portals. */
import { check, type DataColumn, DataTable, errorMessage, FormDialog, notifyError, notifySuccess, Problem, request, SectionHeader, StatusChip, useApi, useConfirm, z } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { libraryApi, useLibrary, type Preset, type RulesView } from './api.ts';

const side = z.coerce.number().int('Enter a whole number.').min(16, 'At least 16 pixels.').max(8192, 'At most 8192 pixels.');
const PRESET = z.object({ name: z.string().trim().min(1, 'Enter a name.').max(80), width: side, height: side, active: z.boolean() });

function PresetDialog({ preset, onClose, onDone }: Readonly<{ preset: Preset | null; onClose: () => void; onDone: () => void }>) {
  const { org } = useLibrary();
  const [form, setForm] = useState({ name: preset?.name ?? '', width: String(preset?.width ?? 1200), height: String(preset?.height ?? 800), active: preset?.active ?? true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const text = (key: 'name' | 'width' | 'height', label: string, type = 'number') => (
    <TextField type={type} label={label} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} error={Boolean(errors[key])} helperText={errors[key]} required fullWidth />
  );
  return (
    <FormDialog
      title={preset ? `Change “${preset.name}”` : 'New crop preset'}
      maxWidth="xs"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(PRESET, form);
        setErrors(checked.errors);
        if (!checked.ok) return;
        await request(libraryApi(org, preset ? `/presets/${preset.id}` : '/presets'), { method: preset ? 'PUT' : 'POST', body: checked.value });
        notifySuccess('Crop preset saved.');
        onDone();
      }}
    >
      {text('name', 'Name', 'text')}
      <Stack direction="row" spacing={1}>{text('width', 'Width (pixels)')}{text('height', 'Height (pixels)')}</Stack>
      <FormControlLabel control={<Switch checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />} label="Offer it in the crop tool" />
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
