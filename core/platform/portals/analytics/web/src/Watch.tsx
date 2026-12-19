import { check, FormDialog, moduleApi, notifySuccess, request, usePortal, z } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { emailList } from './emails.ts';
import { useModule } from './Shared.tsx';

/** What an alert watches: a figure of the ready dashboards, or `<dashboard>/<figure>` of one of our own. */
export type Watched = { tile: string; figure?: string };
export const OWN_FIGURE = 'dashboard-figure';

const schema = z.object({
  name: z.string().trim().min(1, 'Give the alert a name'),
  threshold: z.string().trim().regex(/^-?\d+(\.\d+)?$/, 'Write a number'),
});

/** An alert on the figure that is open: who is mailed when it crosses a line. */
export function WatchDialog({ title, watched, onClose }: Readonly<{ title: string; watched: Watched; onClose: () => void }>) {
  const { org, session } = usePortal();
  const fields = useModule('alerts')!.fields;
  const options = (key: string) => fields.find((f) => f.key === key)!.options!;
  const [form, setForm] = useState({ name: title, condition: 'falls-by', threshold: '', days: '7', recipients: session.user.email });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const save = async () => {
    const parsed = check(schema, { name: form.name, threshold: form.threshold });
    const recipients = emailList(form.recipients);
    const problems = { ...parsed.errors, ...(recipients.length === 0 && { recipients: 'Write at least one email address' }) };
    setErrors(problems);
    if (!parsed.ok || Object.keys(problems).length) return;
    const values = { ...watched, name: parsed.value.name, condition: form.condition, threshold: Number(parsed.value.threshold), days: form.days, recipients, active: true };
    await request(moduleApi(org.slug, 'alerts'), { method: 'POST', body: { values } });
    notifySuccess('Alert saved. It is checked every hour; see Alerts.');
    onClose();
  };

  return (
    <FormDialog title={`Watch ${title}`} description="Mails people when the figure crosses the line, then once a day while it stays there." submitLabel="Save alert" maxWidth="xs" onSubmit={save} onFieldErrors={setErrors} onClose={onClose}>
      <TextField label="Name" value={form.name} onChange={set('name')} error={!!errors.name} helperText={errors.name} />
      <TextField select label="Mail when it" value={form.condition} onChange={set('condition')} error={!!errors.condition} helperText={errors.condition}>
        {options('condition').map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
      </TextField>
      <TextField label="Line" value={form.threshold} onChange={set('threshold')} error={!!errors.threshold} helperText={errors.threshold ?? (form.condition.endsWith('-by') ? 'The change in % against the period before.' : 'In the same unit as the figure.')} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
      <TextField select label="Measured over" value={form.days} onChange={set('days')}>
        {options('days').map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
      </TextField>
      <TextField label="Who is mailed" value={form.recipients} onChange={set('recipients')} error={!!errors.recipients || !!errors.figure} helperText={errors.recipients ?? errors.figure ?? 'Email addresses, separated by commas.'} />
    </FormDialog>
  );
}
