/**
 * Dynamic fields on a lead: the inputs on the lead form (`DynamicFieldsRenderer`) and the read-only rows on the lead's
 * page (`DynamicValuesView`). A field shows its default until someone types; a multi-select shows chips.
 */
import { Empty } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { CustomField } from '../api.ts';

/** The fields that show on a lead of `leadType` (active, and for every type or this one). */
export const fieldsFor = (fields: readonly CustomField[], leadType: string) =>
  fields.filter((f) => f.active && (f.leadTypes.length === 0 || f.leadTypes.includes(leadType)));

/** The value shown: the saved one, else the field's default. */
export function shownValue(f: CustomField, values: Record<string, unknown>): unknown {
  if (f.key in values) return values[f.key];
  if (!f.defaultValue) return f.kind === 'select' && f.multi ? [] : f.kind === 'boolean' ? false : '';
  if (f.kind === 'boolean') return f.defaultValue === 'true';
  if (f.kind === 'number') return Number(f.defaultValue);
  if (f.kind === 'select' && f.multi) return f.defaultValue.split(',').map((s) => s.trim()).filter(Boolean);
  return f.defaultValue;
}

/** The choices a lead holds that its field no longer offers. */
const goneChoices = (f: CustomField, v: unknown): string[] =>
  (Array.isArray(v) ? (v as string[]) : typeof v === 'string' && v ? [v] : []).filter((x) => !f.options.some((o) => o.value === x));

export function DynamicFieldsRenderer({ fields, leadType, values, onChange, errors = {} }: Readonly<{
  fields: readonly CustomField[];
  leadType: string;
  values: Record<string, unknown>;
  onChange: (values: Record<string, unknown>) => void;
  errors?: Readonly<Record<string, string>>;
}>) {
  const shown = fieldsFor(fields, leadType);
  if (shown.length === 0) return <Typography variant="body2" color="text.secondary">No dynamic fields for this lead type.</Typography>;
  const set = (key: string, v: unknown) => onChange({ ...values, [key]: v });
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
      {shown.map((f) => {
        const v = shownValue(f, values);
        const name = `custom.${f.key}`;
        const error = errors[name];
        const common = { name, id: name, label: f.label, required: f.required, error: Boolean(error), helperText: error ?? (f.hint || undefined), placeholder: f.placeholder || undefined, size: 'small' as const, fullWidth: true };
        switch (f.kind) {
          case 'boolean':
            return <FormControlLabel key={f.key} label={f.label} control={<Checkbox name={name} checked={v === true} onChange={(e) => set(f.key, e.target.checked)} />} />;
          case 'select':
            return (
              <TextField
                key={f.key}
                select
                {...common}
                value={f.multi ? (Array.isArray(v) ? v : []) : String(v ?? '')}
                onChange={(e) => set(f.key, e.target.value)}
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
            return <TextField key={f.key} {...common} type="number" value={v === '' || v === null || v === undefined ? '' : String(v)} onChange={(e) => set(f.key, e.target.value === '' ? null : Number(e.target.value))} />;
          case 'date':
            return <TextField key={f.key} {...common} type="date" value={String(v ?? '')} onChange={(e) => set(f.key, e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />;
          case 'textarea':
            return <TextField key={f.key} {...common} multiline minRows={3} value={String(v ?? '')} onChange={(e) => set(f.key, e.target.value)} />;
          default:
            return <TextField key={f.key} {...common} value={String(v ?? '')} onChange={(e) => set(f.key, e.target.value)} />;
        }
      })}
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
