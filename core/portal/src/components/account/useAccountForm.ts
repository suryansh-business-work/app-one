import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type FormEvent } from 'react';
import { useForm, type DefaultValues, type FieldValues, type Path, type Resolver } from 'react-hook-form';
import { submitError } from '../login/submitError.ts';

/** A form that checks with the server's own schema, and shows its answer on the fields or above the buttons. */
export function useAccountForm<T extends FieldValues>(schema: Parameters<typeof zodResolver>[0], defaultValues: DefaultValues<T>, send: (values: T) => Promise<unknown>) {
  const form = useForm<T>({ resolver: zodResolver(schema as never) as unknown as Resolver<T>, defaultValues });
  const [problem, setProblem] = useState<string | null>(null);
  const busy = form.formState.isSubmitting;
  const run = form.handleSubmit(async (values) => {
    setProblem(null);
    try {
      await send(values);
    } catch (error) {
      submitError(error, Object.keys(defaultValues) as Array<Path<T>>, form.setError, setProblem);
    }
  });
  const errorOf = (name: Path<T>): string | undefined => form.getFieldState(name, form.formState).error?.message;
  /** A text field's props: its value, and its error or hint under it. */
  const field = (name: Path<T>, hint?: string) => ({ ...form.register(name), error: !!errorOf(name), helperText: errorOf(name) ?? hint });
  return {
    form, field, errorOf, problem, busy,
    onSubmit: (event: FormEvent) => {
      if (busy) event.preventDefault();
      else void run(event);
    },
  };
}
