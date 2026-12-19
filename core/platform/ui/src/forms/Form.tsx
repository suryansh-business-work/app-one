import Alert from '@mui/material/Alert';
import Button, { type ButtonProps } from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import type { SxProps, Theme } from '@mui/material/styles';
import { createContext, useContext, type FocusEvent, type ReactNode } from 'react';
import { useController } from 'react-hook-form';
import { t } from '../i18n/texts.ts';
import { flatErrors, type AnyForm, type SchemaForm } from './useSchemaForm.ts';

const FormContext = createContext<AnyForm | null>(null);
/** Gives the fields inside their form. `Form`, `FormDialog`, `SectionedForm` and `Wizard` do it. */
export const FormScope = FormContext.Provider;

/** The form around a component. */
export function useFormScope(): SchemaForm {
  const form = useContext(FormContext);
  if (!form) throw new Error('Put this field inside a Form, FormDialog, SectionedForm or Wizard with `form`.');
  return form as SchemaForm;
}

/** One field of the form around it, for an input of your own (`FormField` does the same in JSX). */
export function useFormField<T>(name: string) {
  const { control } = useFormScope();
  const { field, fieldState } = useController({ name, control });
  return {
    name,
    value: field.value as T,
    onChange: (value: T): void => field.onChange(value),
    /** Not when the person goes to a button: a message that appears then would move the button away from the click. */
    onBlur: (event?: FocusEvent): void => { if (!(event?.relatedTarget instanceof HTMLButtonElement)) field.onBlur(); },
    /** Where focus goes when the field is wrong. */
    inputRef: field.ref,
    error: Object.values(flatErrors({ [name]: fieldState.error }))[0],
  };
}

export type FormFieldState<T> = ReturnType<typeof useFormField<T>>;

/** A field with an input of its own: `<FormField<string> name="body">{({ value, onChange, error }) => …}</FormField>`. */
export function FormField<T>({ name, children }: Readonly<{ name: string; children: (field: FormFieldState<T>) => ReactNode }>) {
  return children(useFormField<T>(name));
}

/** The line for what went wrong apart from the fields. */
export function FormProblem({ problem }: Readonly<{ problem: string | null }>) {
  return problem && <Alert severity="error">{problem}</Alert>;
}

/** A form on a page: its fields, the line for a failure, and the buttons (`FormSubmit`) you put inside. */
export function Form({ form, children, label, spacing = 2, sx }: Readonly<{ form: AnyForm; children: ReactNode; label?: string; spacing?: number; sx?: SxProps<Theme> }>) {
  return (
    <FormScope value={form}>
      <Stack component="form" noValidate aria-label={label} onSubmit={(event) => void form.submit(event)} spacing={spacing} sx={sx}>
        {children}
        <FormProblem problem={form.problem} />
      </Stack>
    </FormScope>
  );
}

/** The button that sends the form around it. It says so while it does, and never sends twice. */
export function FormSubmit({ children = t('Save'), busyLabel = t('Saving…'), disabled, ...props }: ButtonProps & { busyLabel?: string }) {
  const { busy } = useFormScope();
  return <Button type="submit" variant="contained" color="inherit" {...props} disabled={busy || disabled}>{busy ? busyLabel : children}</Button>;
}
