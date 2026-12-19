import { useFormField } from '@dashapp/platform-ui';
import { Button, FormControl, FormHelperText } from '@mui/material';
import { useId } from 'react';

/** Chooses one file of a form. `onPick` takes over what is done with it; else the form holds the file itself. */
export function FileButton({ name, label, accept, disabled, onPick }: Readonly<{ name: string; label: string; accept?: string; disabled?: boolean; onPick?: (file: File | undefined) => void }>) {
  const { value, error, onChange, inputRef } = useFormField<{ name: string } | null>(name);
  const id = useId();
  const pick = onPick ?? ((file: File | undefined) => onChange(file ?? null));
  return (
    <FormControl error={Boolean(error)}>
      <Button variant="outlined" color={error ? 'error' : 'primary'} component="label" disabled={disabled} ref={inputRef}>
        {value ? value.name : 'Choose a file'}
        <input hidden type="file" accept={accept} aria-label={label} aria-invalid={Boolean(error)} aria-describedby={error ? id : undefined} onChange={(e) => pick(e.target.files?.[0])} />
      </Button>
      {error && <FormHelperText id={id}>{error}</FormHelperText>}
    </FormControl>
  );
}
