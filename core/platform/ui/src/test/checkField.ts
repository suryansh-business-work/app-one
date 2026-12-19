import { flatErrors } from '../forms/useSchemaForm.ts';
import { recordSchema } from '../records/recordSchema.ts';
import type { Field } from '../types.ts';
import { y } from '../yup.ts';

/** What the form of a record makes of one field: the stored value, or the first message. */
export function checkField(field: Field, typed: unknown): { value: unknown; error?: string } {
  try {
    const values: Record<string, unknown> = recordSchema([field]).validateSync({ [field.key]: typed }, { abortEarly: false });
    return { value: values[field.key] };
  } catch (failed) {
    const { value, message } = (failed as InstanceType<typeof y.ValidationError>).inner[0]!;
    return { value, error: flatErrors({ x: { message } }).x };
  }
}
