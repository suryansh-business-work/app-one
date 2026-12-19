/**
 * The reminder form dialog: title (required, at most 200), due date and time (starts at now, must be a real
 * time), notes (at most 2000) and, on the calendar page, an optional lead. Used to add and to edit.
 */
import { type Field, FormDateTime, FormDialog, FormRecordInput, FormText, useSchemaForm } from '@dashapp/platform-ui';
import { reminderSchema } from '../../schemas.ts';
import type { ReminderInput } from '../detail/tabsApi.ts';

/** A date as the datetime-local input wants it (local time, minutes). */
export function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function ReminderFormDialog({ title, initial, leadField, onClose, onSave }: Readonly<{
  title: string;
  initial?: { title: string; dueAt: string; notes: string; lead?: string | null };
  /** Shown when adding from the calendar (a lead is optional; none makes a general reminder). */
  leadField?: Field;
  onClose: () => void;
  onSave: (input: ReminderInput) => Promise<void>;
}>) {
  const form = useSchemaForm(reminderSchema, {
    defaultValues: { title: initial?.title ?? '', dueAt: localInput(initial?.dueAt ? new Date(initial.dueAt) : new Date()), notes: initial?.notes ?? '', lead: initial?.lead ?? '' },
    onSubmit: ({ title: name, dueAt, notes, lead }) => onSave({ title: name, dueAt: new Date(dueAt).toISOString(), notes, ...(leadField ? { lead: lead || null } : {}) }),
  });
  return (
    <FormDialog title={title} form={form} onClose={onClose}>
      <FormText name="title" label="Title" required />
      <FormDateTime name="dueAt" label="Due" required />
      {leadField && <FormRecordInput field={leadField} name="lead" module="reminders" />}
      <FormText name="notes" label="Notes (optional)" multiline minRows={2} />
    </FormDialog>
  );
}
