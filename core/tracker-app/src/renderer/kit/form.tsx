import { TextField, type TextFieldProps } from '@mui/material';
import { useState } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { CallError, messageOf } from '../bridge.tsx';

type Form<In extends FieldValues, Out> = UseFormReturn<In, unknown, Out>;
type FieldProps<In extends FieldValues, Out> = Readonly<{
  form: Form<In, Out>; name: Path<In>; label: string; hint?: string;
  /** The values to choose from; the field is a list then. */
  options?: readonly { value: string; label: string }[];
  onChange?: () => void;
}> & Pick<TextFieldProps, 'type' | 'multiline' | 'minRows' | 'maxRows' | 'disabled' | 'autoComplete' | 'placeholder'> & { input?: Record<string, string | number> };

/** A field of a form with its error right under it. */
export function Field<In extends FieldValues, Out>({ form, name, label, hint, options, onChange, input, ...rest }: FieldProps<In, Out>) {
  const { ref, ...field } = form.register(name, onChange && { onChange });
  const error = form.getFieldState(name, form.formState).error?.message;
  return (
    <TextField
      {...rest} {...field} inputRef={ref} label={label} error={Boolean(error)} helperText={error ?? hint} select={Boolean(options)}
      slotProps={{ htmlInput: input, formHelperText: error ? { role: 'alert' } : {}, ...(options && { select: { native: true }, inputLabel: { shrink: true } }), ...(rest.type && { inputLabel: { shrink: true } }) }}
    >
      {options?.map(({ value, label: text }) => <option key={value} value={value}>{text}</option>)}
    </TextField>
  );
}

/** Sends a checked form. What the server says about a field goes under that field, everything else above the button. */
export function useSubmit<In extends FieldValues, Out>(form: Form<In, Out>, send: (values: Out) => Promise<unknown>) {
  const [error, setError] = useState<string | null>(null);
  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await send(values);
    } catch (failure) {
      const known = form.getValues();
      const fields = failure instanceof CallError ? Object.entries(failure.fields).filter(([name]) => name in known) : [];
      for (const [index, [name, message]] of fields.entries()) form.setError(name as Path<In>, { type: 'server', message }, { shouldFocus: index === 0 });
      if (fields.length === 0) setError(messageOf(failure));
    }
  });
  return { onSubmit, error, busy: form.formState.isSubmitting };
}
