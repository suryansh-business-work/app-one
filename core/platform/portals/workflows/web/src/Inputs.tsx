import { FormDialog, request } from '@dashapp/platform-ui';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { flowAt, type Input, type RunLine } from './api.ts';

type Values = Record<string, unknown>;
type Props = Readonly<{ inputs: readonly Input[]; values: Values; errors: Record<string, string>; onChange: (values: Values) => void }>;

const TYPES: Record<string, string> = { number: 'number', date: 'date', email: 'email' };

/** The values a run asks for. */
export function InputsForm({ inputs, values, errors, onChange }: Props) {
  return inputs.map((input) => {
    const label = input.label || input.key;
    const value = values[input.key] ?? input.default;
    const set = (v: unknown) => onChange({ ...values, [input.key]: v });
    if (input.kind === 'boolean') {
      return <FormControlLabel key={input.key} control={<Switch checked={value === true || value === 'true'} onChange={(_, on) => set(on)} />} label={label} />;
    }
    const select = input.kind === 'select';
    return (
      <TextField
        key={input.key} size="small" fullWidth label={label} required={input.required} value={value ?? ''} select={select}
        type={TYPES[input.kind] ?? 'text'} multiline={input.kind === 'longtext'} minRows={input.kind === 'longtext' ? 3 : undefined}
        error={Boolean(errors[input.key])} helperText={errors[input.key] ?? input.help} onChange={(e) => set(e.target.value)}
        slotProps={{ inputLabel: input.kind === 'date' ? { shrink: true } : {} }}
      >
        {select ? input.options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>) : undefined}
      </TextField>
    );
  });
}

type RunProps = Readonly<{
  org: string; flow: { id: string; name: string; inputs: readonly Input[] };
  /** Tries the latest version: nothing is sent or changed. */
  test: boolean; onClose: () => void; onStarted: (run: RunLine) => void;
}>;

export function RunDialog({ org, flow, test, onClose, onStarted }: RunProps) {
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={test ? `Test ${flow.name}` : `Run ${flow.name}`}
      description={test ? 'Tries the version on screen. Nothing is sent, and no record is changed.' : 'Runs the live version now, with your rights in the other portals.'}
      submitLabel={test ? 'Test' : 'Run'}
      busyLabel="Starting…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => onStarted(await request<RunLine>(flowAt(org, flow.id, '/run'), { method: 'POST', body: { inputs: values, test } }))}
    >
      <Stack spacing={1.5}>
        {flow.inputs.length === 0 && <Typography variant="body2">It asks for nothing.</Typography>}
        <InputsForm inputs={flow.inputs} values={values} errors={errors} onChange={setValues} />
      </Stack>
    </FormDialog>
  );
}
