/**
 * Dynamic fields on a lead: the inputs on the lead form (`DynamicFieldsRenderer`) and the read-only rows on the lead's
 * page (`DynamicValuesView`). A field shows its default until someone types; a multi-select shows chips.
 */
import { Empty, useFormField } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { CustomField } from '../api.ts';
import { fieldsFor } from './model.ts';

/** The value shown: the saved one, else the field's default. */
export function shownValue(f: CustomField, value?: unknown): unknown {
  if (value !== undefined) return value;
  if (!f.defaultValue) return f.kind === 'select' && f.multi ? [] : f.kind === 'boolean' ? false : '';
  if (f.kind === 'boolean') return f.defaultValue === 'true';
  if (f.kind === 'number') return Number(f.defaultValue);
  if (f.kind === 'select' && f.multi) return f.defaultValue.split(',').map((s) => s.trim()).filter(Boolean);
  return f.defaultValue;
}

/** The choices a lead holds that its field no longer offers. */
const goneChoices = (f: CustomField, v: unknown): string[] =>
  (Array.isArray(v) ? (v as string[]) : typeof v === 'string' && v ? [v] : []).filter((x) => !f.options.some((o) => o.value === x));

/** One dynamic field of the lead form around it. */
function DynamicInput({ f }: Readonly<{ f: CustomField }>) {
  const name = `custom.${f.key}`;
  const { value, onChange, error, inputRef, onBlur } = useFormField<unknown>(name);
  const v = shownValue(f, value);
  if (f.kind === 'boolean') return <FormControlLabel label={f.label} control={<Checkbox name={name} checked={v === true} onBlur={onBlur} onChange={(e) => onChange(e.target.checked)} />} />;
  const common = {
    name, id: name, inputRef, onBlur, label: f.label, required: f.required, error: Boolean(error), helperText: error ?? (f.hint || undefined),
    placeholder: f.placeholder || undefined, fullWidth: true, value: String(v ?? ''),
  };
  const typed = (e: { target: { value: string } }) => onChange(e.target.value);
  switch (f.kind) {
    case 'select':
      return (
        <TextField
          {...common} select value={f.multi ? (Array.isArray(v) ? v : []) : common.value} onChange={typed}
          slotProps={{ select: { multiple: f.multi, renderValue: f.multi ? (sel) => (
            <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
              {(sel as string[]).map((s) => <Chip key={s} size="small" label={f.options.find((o) => o.value === s)?.label ?? s} />)}
            </Stack>
          ) : undefined } }}
        >
          {!f.multi && !f.required && <MenuItem value="">None</MenuItem>}
          {f.options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          {goneChoices(f, v).map((x) => <MenuItem key={x} value={x}>{`${x} (no longer offered)`}</MenuItem>)}
        </TextField>
      );
    case 'number':
      return <TextField {...common} type="number" onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'date':
      return <TextField {...common} type="date" onChange={typed} slotProps={{ inputLabel: { shrink: true } }} />;
    case 'textarea':
      return <TextField {...common} multiline minRows={3} onChange={typed} />;
    default:
      return <TextField {...common} onChange={typed} />;
  }
}

/** The dynamic fields of a lead type, inside the lead's form (their values are under `custom`). */
export function DynamicFieldsRenderer({ fields, leadType }: Readonly<{ fields: readonly CustomField[]; leadType: string }>) {
  const shown = fieldsFor(fields, leadType);
  if (shown.length === 0) return <Typography variant="body2" color="text.secondary">No dynamic fields for this lead type.</Typography>;
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
      {shown.map((f) => <DynamicInput key={f.key} f={f} />)}
    </Box>
  );
}

/** One value as text: Yes/No, option labels, or the value. */
export function valueText(f: CustomField, v: unknown): string {
  if (v === undefined || v === null || v === '') return '';
  if (f.kind === 'boolean') return v === true || v === 'true' ? 'Yes' : 'No';
  if (f.kind === 'select') {
    const list = Array.isArray(v) ? (v as string[]) : [String(v)];
    return list.map((x) => f.options.find((o) => o.value === x)?.label ?? x).join(', ');
  }
  return String(v);
}

export function DynamicValuesView({ fields, values }: Readonly<{ fields: readonly CustomField[]; values: Record<string, unknown> }>) {
  const rows = fields.filter((f) => valueText(f, values[f.key]) !== '');
  if (rows.length === 0) return <Empty>No dynamic field values yet.</Empty>;
  return (
    <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 30%) 1fr', gap: 1, m: 0 }}>
      {rows.map((f) => {
        const v = values[f.key];
        return (
          <Box key={f.key} sx={{ display: 'contents' }}>
            <Typography component="dt" variant="body2" color="text.secondary">{f.label}</Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0 }}>
              {f.kind === 'select' && f.multi && Array.isArray(v)
                ? <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>{(v as string[]).map((x) => <Chip key={x} size="small" label={f.options.find((o) => o.value === x)?.label ?? x} />)}</Stack>
                : valueText(f, v)}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}
