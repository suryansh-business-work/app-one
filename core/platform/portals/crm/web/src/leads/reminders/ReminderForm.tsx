/**
 * Duncit's reminder form dialog: title (required, at most 200), due date and time (starts at now, must be a real
 * time), notes (at most 2000) and, on the calendar page, an optional lead. Used to add and to edit.
 */
import { FieldInput, FormDialog, type Field } from '@dashapp/platform-ui';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import type { ReminderInput } from '../detail/tabsApi.ts';

/** A date as the datetime-local input wants it (local time, minutes). */
export function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export type ReminderDraft = { title: string; dueAt: string; notes: string };

/** Duncit's rules and messages. */
export function checkReminder(d: ReminderDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!d.title.trim()) errors.title = 'Title is required';
  else if (d.title.trim().length > 200) errors.title = 'Keep the title under 200 characters';
  if (!d.dueAt) errors.dueAt = 'Due date is required';
  else if (Number.isNaN(new Date(d.dueAt).getTime())) errors.dueAt = 'Pick a valid due date & time.';
  if (d.notes.length > 2000) errors.notes = 'Keep the notes under 2000 characters';
  return errors;
}

export function ReminderFormDialog({ title, initial, leadField, onClose, onSave }: Readonly<{
  title: string;
  initial?: { title: string; dueAt: string; notes: string; lead?: string | null };
  /** Shown when adding from the calendar (a lead is optional; none makes a general reminder). */
  leadField?: Field;
  onClose: () => void;
  onSave: (input: ReminderInput) => Promise<void>;
}>) {
  const [draft, setDraft] = useState<ReminderDraft>({
    title: initial?.title ?? '',
    dueAt: initial?.dueAt ? localInput(new Date(initial.dueAt)) : localInput(new Date()),
    notes: initial?.notes ?? '',
  });
  const [lead, setLead] = useState<string>(initial?.lead ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={title}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const e = checkReminder(draft);
        if (Object.keys(e).length) return { fields: e };
        setErrors({});
        await onSave({
          title: draft.title.trim(),
          dueAt: new Date(draft.dueAt).toISOString(),
          notes: draft.notes.trim(),
          ...(leadField ? { lead: lead || null } : {}),
        });
        return undefined;
      }}
    >
      <TextField size="small" label="Title" required value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} error={Boolean(errors.title)} helperText={errors.title} slotProps={{ htmlInput: { maxLength: 200 } }} />
      <TextField size="small" label="Due" type="datetime-local" required value={draft.dueAt} onChange={(e) => setDraft({ ...draft, dueAt: e.target.value })} error={Boolean(errors.dueAt)} helperText={errors.dueAt} slotProps={{ inputLabel: { shrink: true } }} />
      {leadField && <FieldInput field={leadField} value={lead} onChange={(v) => setLead((v as string) ?? '')} module="reminders" />}
      <TextField size="small" label="Notes (optional)" multiline minRows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} error={Boolean(errors.notes)} helperText={errors.notes} />
    </FormDialog>
  );
}
