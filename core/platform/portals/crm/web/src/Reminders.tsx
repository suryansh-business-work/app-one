/**
 * Reminders: follow-ups due on leads, as a month calendar and a list coloured by how urgent each is (overdue,
 * within a day, later). Mark one done from the list; add one with an optional lead.
 */
import { Card, check, FieldInput, formatDateTime, FormDialog, listQuery, MonthCalendar, moduleApi, recordApi, request, SectionHeader, StatusChip, useApi, usePortal, withQuery, type CalendarEvent, type Field, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { str } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';
import { reminderSchema } from './schemas.ts';

type List = { items: PortalRecord[]; total: number };
const DAY = 86_400_000;

/** Overdue (red), due within a day (amber) or later (green); done reminders are neutral. */
export function urgency(r: PortalRecord, now = Date.now()): { label: string; tone: Tone } {
  if (r.values.status === 'done') return { label: 'Done', tone: 'neutral' };
  const due = Date.parse(str(r.values.dueAt));
  if (Number.isNaN(due)) return { label: 'No date', tone: 'neutral' };
  if (due < now) return { label: 'Overdue', tone: 'bad' };
  if (due - now <= DAY) return { label: 'Due soon', tone: 'warn' };
  return { label: 'Upcoming', tone: 'good' };
}

const thisMonth = () => new Date().toISOString().slice(0, 7);

export function Reminders({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const [status, setStatus] = useState('pending');
  const [month, setMonth] = useState(thisMonth);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const list = useApi<List>(withQuery(moduleApi(org.slug, 'reminders'), listQuery({ filters: { status }, sort: { field: 'dueAt', dir: 'asc' }, pageSize: 100 })));
  const items = list.data?.items ?? [];
  const leadField = definition.modules.find((m) => m.id === 'reminders')?.fields.find((f) => f.key === 'lead');

  const events: CalendarEvent[] = items
    .filter((r) => str(r.values.dueAt))
    .map((r) => {
      const day = str(r.values.dueAt).slice(0, 10);
      const u = urgency(r);
      return { id: r.id, from: day, to: day, title: str(r.values.title), tone: u.tone === 'bad' ? 'warning' : u.tone === 'good' ? 'success' : 'muted' };
    });

  const toggle = async (r: PortalRecord) => {
    setProblem(null);
    try {
      const values = { ...r.values, status: r.values.status === 'done' ? 'pending' : 'done' };
      await request(recordApi(org.slug, 'reminders', r.id), { method: 'PUT', body: { values, version: r.version } });
      list.reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Saving failed');
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Follow-ups due on your leads." actions={<Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Add reminder</Button>} />
      <TextField select size="small" label="Show" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ maxWidth: 200 }}>
        <MenuItem value="pending">Pending</MenuItem>
        <MenuItem value="done">Done</MenuItem>
        <MenuItem value="">All</MenuItem>
      </TextField>
      {problem && <Problem error={new Error(problem)} />}
      {list.error && !list.data && <Problem error={list.error} retry={list.reload} />}
      {list.loading && !list.data && <Loading />}
      {list.data && (
        <>
          <Card title="List">
            {items.length === 0 ? <Empty>No reminders here.</Empty> : (
              <Stack component="ul" spacing={1} sx={{ listStyle: 'none', p: 0, m: 0 }}>
                {items.map((r) => {
                  const u = urgency(r);
                  const leadTitle = r.refs?.lead?.title;
                  return (
                    <Stack component="li" key={r.id} direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <StatusChip label={u.label} tone={u.tone} />
                      <Typography variant="body2" sx={{ flexGrow: 1 }}>
                        {str(r.values.title)} · {str(r.values.dueAt) ? formatDateTime(str(r.values.dueAt)) : "—"}
                        {leadTitle && <> · <Link component={RouterLink} to={`/o/${encodeURIComponent(org.slug)}/pipeline?lead=${encodeURIComponent(str(r.values.lead))}`}>{leadTitle}</Link></>}
                      </Typography>
                      <Button size="small" color="inherit" onClick={() => void toggle(r)}>{r.values.status === 'done' ? 'Reopen' : 'Mark done'}</Button>
                    </Stack>
                  );
                })}
              </Stack>
            )}
          </Card>
          <Card title="Calendar">
            <MonthCalendar month={month} onMonth={setMonth} events={events} />
          </Card>
        </>
      )}
      {adding && (
        <AddReminder
          leadField={leadField}
          onClose={() => setAdding(false)}
          onSave={async (values) => {
            await request(moduleApi(org.slug, 'reminders'), { method: 'POST', body: { values: { ...values, status: 'pending' } } });
            setAdding(false);
            list.reload();
          }}
        />
      )}
    </Stack>
  );
}

function AddReminder({ leadField, onClose, onSave }: Readonly<{
  leadField: Field | undefined;
  onClose: () => void;
  onSave: (v: { title: string; dueAt: string; notes: string; lead: string | null }) => Promise<void>;
}>) {
  const [draft, setDraft] = useState({ title: '', dueAt: '', notes: '' });
  const [lead, setLead] = useState<string>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Add reminder"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(reminderSchema, draft);
        if (!c.ok) return { fields: c.errors };
        setErrors({});
        await onSave({ ...c.value, dueAt: new Date(c.value.dueAt).toISOString(), lead: lead || null });
      }}
    >
      <TextField size="small" label="What to do" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} error={Boolean(errors.title)} helperText={errors.title} />
      <TextField size="small" label="Due" type="datetime-local" value={draft.dueAt} onChange={(e) => setDraft({ ...draft, dueAt: e.target.value })} error={Boolean(errors.dueAt)} helperText={errors.dueAt} slotProps={{ inputLabel: { shrink: true } }} />
      {leadField && <FieldInput field={leadField} value={lead} onChange={(v) => setLead(typeof v === 'string' ? v : '')} module="reminders" />}
      <TextField size="small" label="Notes (optional)" multiline minRows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
    </FormDialog>
  );
}
