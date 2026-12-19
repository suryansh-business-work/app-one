import { Card, check, errorMessage, FormDialog, formatDate, moduleApi, notifyError, notifySuccess, recordApi, request, useApi, useConfirm, usePortal, z } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type ChartNote, type NotesAnswer, type Window } from './api.ts';
import { Loaded } from './Shared.tsx';

const schema = z.object({
  text: z.string().trim().min(1, 'Say what happened').max(200, 'Keep it under 200 characters'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the day'),
  details: z.string().trim(),
});

function NoteDialog({ day, onClose, onSaved }: Readonly<{ day: string; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState({ text: '', date: day, details: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = async () => {
    const parsed = check(schema, form);
    setErrors(parsed.errors);
    if (!parsed.ok) return;
    await request(moduleApi(org.slug, 'chart-notes'), { method: 'POST', body: { values: parsed.value } });
    notifySuccess('Note saved.');
    onClose();
    onSaved();
  };
  return (
    <FormDialog title="Add a note" description="Everyone who opens Analytics sees it under the charts that have this day in them." submitLabel="Save note" maxWidth="xs" onSubmit={save} onFieldErrors={setErrors} onClose={onClose}>
      <TextField autoFocus label="What happened" value={form.text} onChange={set('text')} error={!!errors.text} helperText={errors.text ?? 'Short, like "New prices" or "Website was down".'} />
      <TextField type="date" label="Day" value={form.date} onChange={set('date')} error={!!errors.date} helperText={errors.date} slotProps={{ inputLabel: { shrink: true } }} />
      <TextField label="Details" multiline minRows={2} value={form.details} onChange={set('details')} error={!!errors.details} helperText={errors.details} />
    </FormDialog>
  );
}

/** What happened on the days of the charts above, so that a jump keeps its reason. */
export function ChartNotes({ notes, day, onChange }: Readonly<{ notes: ChartNote[]; day: string; onChange: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const remove = async (note: ChartNote) => {
    if (!(await confirm({ title: `Remove "${note.text}"?`, message: 'It goes from every chart, for everybody.', confirmLabel: 'Remove', destructive: true }))) return;
    try {
      await request(recordApi(org.slug, 'chart-notes', note.id), { method: 'DELETE' });
      notifySuccess('Note removed.');
    } catch (error) {
      notifyError(errorMessage(error));
    }
    onChange();
  };
  return (
    <Card title="Notes on these days" action={<Button size="small" color="inherit" onClick={() => setAdding(true)}>Add a note</Button>}>
      {notes.length === 0 ? (
        <Typography variant="body2" color="text.secondary">None yet. Note a new price, a campaign or an outage, and later everybody knows why the line moved.</Typography>
      ) : (
        <Stack component="ul" spacing={1} sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {notes.map((n) => (
            <Stack key={n.id} component="li" direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
              <Stack sx={{ flexGrow: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography variant="body2"><strong>{formatDate(n.date)}</strong>{` · ${n.text}`}</Typography>
                {n.details && <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'pre-line' }}>{n.details}</Typography>}
              </Stack>
              <Button size="small" color="inherit" aria-label={`Remove ${n.text}`} onClick={() => void remove(n)}>Remove</Button>
            </Stack>
          ))}
        </Stack>
      )}
      {adding && <NoteDialog day={day} onClose={() => setAdding(false)} onSaved={onChange} />}
    </Card>
  );
}

/** The last day of a period, which a new note starts with. */
export const lastDay = (w: Window) => new Date(Date.parse(w.to) - 1 + w.offset * 60_000).toISOString().slice(0, 10);

/** The notes of a page's period. */
export function PeriodNotes({ query }: Readonly<{ query: string }>) {
  const { org } = usePortal();
  const state = useApi<NotesAnswer>(`${analyticsApi(org.slug, 'notes')}?${query}`);
  return <Loaded state={state}>{(d) => <ChartNotes notes={d.notes} day={lastDay(d.window)} onChange={state.reload} />}</Loaded>;
}
