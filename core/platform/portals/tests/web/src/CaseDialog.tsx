/** The form of a test case: its details, and its steps as rows of "what to do" and "what should happen". */
import { FieldInput, FormDialog, moduleApi, notifySuccess, recordApi, RepeatingRows, request, StaffPicker, useChoices, usePortal, type Field, type PortalRecord } from '@dashapp/platform-ui';
import TextField from '@mui/material/TextField';
import { useState } from 'react';

type Value = Parameters<typeof FieldInput>[0]['value'];
export type Step = { action: string; expected: string };

const LISTS = ['tags', 'file', 'multiselect'];

/** What the form shows for a stored (or default) value. */
export function toForm(field: Field, stored: unknown): Value {
  if (field.type === 'boolean') return stored === true;
  if (LISTS.includes(field.type)) return Array.isArray(stored) ? stored as string[] : [];
  return stored === null || stored === undefined ? '' : String(stored);
}

/** What is saved for a form's value: null for nothing, so an edit can clear a field. */
export function fromForm(field: Field, value: Value): unknown {
  if (Array.isArray(value)) return value.length > 0 ? value : null;
  if (typeof value === 'boolean') return value;
  const text = value.trim();
  if (text === '') return null;
  // What is not a number goes as it was typed, so the server can say what is wrong with it.
  return field.type === 'number' && !Number.isNaN(Number(text)) ? Number(text) : text;
}

/** The steps as a case keeps them: one per line, `Press Pay => The receipt opens`. */
export const stepsText = (steps: readonly Step[]): string => {
  const line = (text: string) => text.split(/\s+/).join(' ').trim();
  return steps.map((s) => [line(s.action), line(s.expected)]).filter(([a, e]) => a || e).map(([a, e]) => (e ? `${a} => ${e}` : a)).join('\n');
};

/** `start` is what a new case begins with (the project in view). */
export function CaseDialog({ record, steps: first = [], start = {}, onSaved, onClose }: Readonly<{
  record?: PortalRecord; steps?: readonly Step[]; start?: Record<string, unknown>; onSaved: (saved: PortalRecord) => void; onClose: () => void;
}>) {
  const { definition, org } = usePortal();
  const fields = definition.modules.find((m) => m.id === 'cases')!.fields.filter((f) => f.key !== 'steps');
  // A new case starts in the first column of the board, whichever the organization made that.
  const fresh: Record<string, unknown> = { stage: useChoices('cases', 'stage').initial(''), ...start };
  const [form, setForm] = useState<Record<string, Value>>(() => Object.fromEntries(fields.map((f) => [f.key, toForm(f, record ? record.values[f.key] : fresh[f.key] ?? f.defaultValue)])));
  const [steps, setSteps] = useState<Step[]>(first.length > 0 ? [...first] : [{ action: '', expected: '' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = async () => {
    setErrors({});
    const values = { ...Object.fromEntries(fields.map((f) => [f.key, fromForm(f, form[f.key]!)])), steps: stepsText(steps) || null };
    const saved = await request<PortalRecord>(record ? recordApi(org.slug, 'cases', record.id) : moduleApi(org.slug, 'cases'), {
      method: record ? 'PUT' : 'POST', body: record ? { version: record.version, values } : { values },
    });
    notifySuccess('Test case saved.');
    onSaved(saved);
  };

  const input = (field: Field) => {
    const set = (value: Value) => setForm((current) => ({ ...current, [field.key]: value }));
    if (field.key === 'assignee') {
      return <StaffPicker key={field.key} label="Assignee (optional)" value={String(form.assignee) || null} onChange={(m) => set(m?.email ?? '')} error={Boolean(errors.assignee)} helperText={errors.assignee} />;
    }
    return <FieldInput key={field.key} field={field} value={form[field.key]!} onChange={set} error={errors[field.key]} module="cases" link={record?.refs?.[field.key]} />;
  };
  const after = fields.findIndex((f) => f.key === 'preconditions') + 1;

  return (
    <FormDialog title={record ? 'Edit test case' : 'New test case'} maxWidth="md" submitLabel="Save case" onSubmit={save} onFieldErrors={setErrors} onClose={onClose}>
      {fields.slice(0, after).map(input)}
      <RepeatingRows
        label="Steps" prefix="steps" rows={steps} onChange={setSteps} newRow={() => ({ action: '', expected: '' })} rowTitle={(_, i) => `Step ${i + 1}`} addLabel="Add step" max={100}
        reorderable error={errors.steps}
        renderRow={(row, { set }) => (
          <>
            <TextField size="small" fullWidth label="What to do" value={row.action} onChange={(e) => set('action', e.target.value)} sx={{ mb: 1 }} />
            <TextField size="small" fullWidth label="What should happen" value={row.expected} onChange={(e) => set('expected', e.target.value)} />
          </>
        )}
      />
      {fields.slice(after).map(input)}
    </FormDialog>
  );
}
