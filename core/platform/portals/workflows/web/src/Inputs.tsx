import { type AnySchema, FormDialog, FormSelect, FormSwitch, FormText, request, rules, useSchemaForm, y } from '@dashapp/platform-ui';
import Typography from '@mui/material/Typography';
import { flowAt, type Input, type RunLine } from './api.ts';

const TYPES: Record<string, string> = { number: 'number', date: 'date', email: 'email' };
const RULES: Record<string, () => AnySchema> = { boolean: () => y.boolean(), number: () => y.number(), date: rules.day, email: rules.email };
const startOf = (input: Input, value: unknown = input.default) => (input.kind === 'boolean' ? value === true || value === 'true' : String(value ?? ''));

/** The form's values for what a run asks: those of `saved`, else the defaults. */
export const inputValues = (inputs: readonly Input[], saved: Record<string, unknown> = {}) => Object.fromEntries(inputs.map((i) => [i.key, startOf(i, saved[i.key])]));
/** Checks them as the server does, which puts the default where nothing stands. */
export const inputsSchema = (inputs: readonly Input[]) => y.object(Object.fromEntries(inputs.map((i) => {
  const rule = (RULES[i.kind] ?? (() => y.string().trim()))();
  return [i.key, i.required && startOf(i) === '' ? rule.required('This is needed.') : rule];
})));

/** The fields for the values a run asks for, under the names `<at><key>`. */
export function InputsForm({ inputs, at = '' }: Readonly<{ inputs: readonly Input[]; at?: string }>) {
  return inputs.map(({ key, kind, label, required, options, help }) => {
    const field = { name: at + key, label: label || key, hint: help };
    if (kind === 'boolean') return <FormSwitch key={key} {...field} />;
    if (kind === 'select') return <FormSelect key={key} {...field} required={required} options={options.map((value) => ({ value, label: value }))} />;
    const long = kind === 'longtext';
    return <FormText key={key} {...field} required={required} type={TYPES[kind] ?? 'text'} multiline={long} minRows={long ? 3 : undefined} slotProps={{ inputLabel: kind === 'date' ? { shrink: true } : {} }} />;
  });
}

type RunProps = Readonly<{
  org: string; flow: { id: string; name: string; inputs: readonly Input[] };
  /** Tries the latest version: nothing is sent or changed. */
  test: boolean; onClose: () => void; onStarted: (run: RunLine) => void;
}>;

export function RunDialog({ org, flow, test, onClose, onStarted }: RunProps) {
  const form = useSchemaForm(inputsSchema(flow.inputs), {
    defaultValues: inputValues(flow.inputs),
    onSubmit: async (inputs) => onStarted(await request<RunLine>(flowAt(org, flow.id, '/run'), { method: 'POST', body: { inputs, test } })),
  });
  return (
    <FormDialog
      title={test ? `Test ${flow.name}` : `Run ${flow.name}`}
      description={test ? 'Tries the version on screen. Nothing is sent, and no record is changed.' : 'Runs the live version now, with your rights in the other portals.'}
      submitLabel={test ? 'Test' : 'Run'}
      busyLabel="Starting…"
      onClose={onClose}
      form={form}
    >
      {flow.inputs.length === 0 && <Typography variant="body2">It asks for nothing.</Typography>}
      <InputsForm inputs={flow.inputs} />
    </FormDialog>
  );
}
