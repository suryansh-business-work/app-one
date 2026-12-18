import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from '../../api.ts';

/**
 * Puts a failed request where people see it: on its fields when the server named fields of this form (the first one
 * gets the focus), otherwise above the form. A request that never reached the server says so.
 */
export function submitError<T extends FieldValues>(error: unknown, fields: ReadonlyArray<Path<T>>, setError: UseFormSetError<T>, setFormError: (message: string) => void): void {
  if (!(error instanceof ApiError)) {
    setFormError('Could not reach the server. Check your connection and try again.');
    return;
  }
  const named = fields.filter((field) => error.fields[field]);
  named.forEach((field, i) => setError(field, { message: error.fields[field] ?? '' }, { shouldFocus: i === 0 }));
  if (named.length === 0) setFormError(error.message);
}
