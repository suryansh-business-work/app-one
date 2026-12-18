/** A small text field bound to one key of a form's draft, with its error or help under it. */
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import type { HTMLInputTypeAttribute } from 'react';

export type FieldProps = Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: string;
  type?: HTMLInputTypeAttribute;
  rows?: number;
  options?: ReadonlyArray<{ value: string; label: string }>;
  disabled?: boolean;
}>;

export function Field({ label, value, onChange, error, help, type = 'text', rows, options, disabled }: FieldProps) {
  return (
    <TextField
      label={label} value={value} onChange={(e) => onChange(e.target.value)} error={Boolean(error)} helperText={error ?? help} type={type}
      select={Boolean(options)} multiline={Boolean(rows)} minRows={rows} disabled={disabled} size="small" fullWidth
      slotProps={type === 'date' ? { inputLabel: { shrink: true } } : undefined}
    >
      {options?.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}
