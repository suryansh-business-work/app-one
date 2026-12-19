/** A small field outside of a form: a filter, or the choice of what to look at. */
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import type { HTMLInputTypeAttribute } from 'react';

export type FieldProps = Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  type?: HTMLInputTypeAttribute;
  options?: ReadonlyArray<{ value: string; label: string }>;
}>;

export function Field({ label, value, onChange, help, type = 'text', options }: FieldProps) {
  return (
    <TextField
      label={label} value={value} onChange={(e) => onChange(e.target.value)} helperText={help} type={type} select={Boolean(options)} size="small" fullWidth
    >
      {options?.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}
