import { canManage, check, FormDialog, StaffPicker, usePortal, z } from '@dashapp/platform-ui';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import type { DashboardDraft } from './api.ts';
import { emailList } from './emails.ts';
import { PRESETS } from './Period.tsx';

export const EMPTY: DashboardDraft = { name: '', description: '', widgets: [], days: 30, compare: 'previous', sharing: 'private', people: [], mail: { every: '', recipients: [], summary: false } };

/** What is sent to the server of a dashboard that was read: what a person writes, and nothing the server adds. */
export function draftOf({ name, description, widgets, days, compare, sharing, people, mail }: DashboardDraft): DashboardDraft {
  return { name, description, widgets, days, compare, sharing, people, mail };
}

const schema = z.object({ name: z.string().trim().min(1, 'Give it a name').max(120, 'Keep it under 120 characters') });

function People({ value, error, onChange }: Readonly<{ value: string[]; error?: string; onChange: (next: string[]) => void }>) {
  return (
    <Stack spacing={1}>
      <StaffPicker label="Add a person" value={null} onChange={(m) => { if (m && !value.includes(m.email)) onChange([...value, m.email]); }} error={!!error} helperText={error ?? 'They can open it; only you and the owners and admins can change it.'} />
      {value.length > 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          {value.map((email) => <Chip key={email} size="small" label={email} onDelete={() => onChange(value.filter((e) => e !== email))} />)}
        </Stack>
      )}
    </Stack>
  );
}

type Props = Readonly<{ title: string; draft: DashboardDraft; onSave: (next: DashboardDraft) => Promise<void>; onClose: () => void }>;

/** A dashboard's name, its usual period, who may open it and who gets it by mail. */
export function DashboardForm({ title, draft, onSave, onClose }: Props) {
  const { org, session } = usePortal();
  const [form, setForm] = useState(draft);
  const [mailTo, setMailTo] = useState(draft.mail.recipients.join(', '));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = (next: Partial<DashboardDraft>) => setForm({ ...form, ...next });
  const mail = (next: Partial<DashboardDraft['mail']>) => change({ mail: { ...form.mail, ...next } });
  const lengths = PRESETS.some((d) => d === form.days) ? [...PRESETS] : [form.days, ...PRESETS];

  const save = async () => {
    const parsed = check(schema, { name: form.name });
    setErrors(parsed.errors);
    if (!parsed.ok) return;
    await onSave({ ...form, name: parsed.value.name, mail: { ...form.mail, recipients: emailList(mailTo) } });
  };

  return (
    <FormDialog title={title} onSubmit={save} onFieldErrors={setErrors} onClose={onClose}>
      <TextField autoFocus required label="Name" value={form.name} onChange={(e) => change({ name: e.target.value })} error={!!errors.name} helperText={errors.name} />
      <TextField label="Description" multiline minRows={2} value={form.description} onChange={(e) => change({ description: e.target.value })} error={!!errors.description} helperText={errors.description} />
      <TextField select label="Opens with" value={String(form.days)} onChange={(e) => change({ days: Number(e.target.value) })} error={!!errors.days} helperText={errors.days}>
        {lengths.map((d) => <MenuItem key={d} value={String(d)}>{`Last ${d} days`}</MenuItem>)}
      </TextField>
      <TextField select label="Compared with" value={form.compare} onChange={(e) => change({ compare: e.target.value as DashboardDraft['compare'] })}>
        <MenuItem value="previous">The period before</MenuItem>
        <MenuItem value="year">The same time last year</MenuItem>
      </TextField>
      <TextField
        select
        label="Who can open it"
        value={form.sharing}
        onChange={(e) => change({ sharing: e.target.value as DashboardDraft['sharing'] })}
        helperText="Nobody sees a figure of a portal they cannot open: its card says so instead."
      >
        <MenuItem value="private">Only me</MenuItem>
        <MenuItem value="people">People I choose</MenuItem>
        <MenuItem value="team">Everyone who opens Analytics</MenuItem>
      </TextField>
      {form.sharing === 'people' && <People value={form.people} error={errors.people} onChange={(people) => change({ people })} />}
      {canManage(session, org) && (
        <>
          <TextField select label="Mail it" value={form.mail.every || 'never'} onChange={(e) => mail({ every: (e.target.value === 'never' ? '' : e.target.value) as DashboardDraft['mail']['every'] })} error={!!errors['mail.every']} helperText={errors['mail.every'] ?? 'At the hour set under Analytics mails.'}>
            <MenuItem value="never">Not on a schedule</MenuItem>
            <MenuItem value="daily">Every day</MenuItem>
            <MenuItem value="weekly">Every week</MenuItem>
            <MenuItem value="monthly">Every month</MenuItem>
          </TextField>
          <TextField label="Mailed to" value={mailTo} onChange={(e) => setMailTo(e.target.value)} error={!!errors['mail.recipients']} helperText={errors['mail.recipients'] ?? 'Email addresses, separated by commas. They get every figure on it.'} />
          <FormControlLabel control={<Checkbox checked={form.mail.summary} onChange={(e) => mail({ summary: e.target.checked })} />} label="Start the mail with a few sentences by AI" />
        </>
      )}
    </FormDialog>
  );
}
