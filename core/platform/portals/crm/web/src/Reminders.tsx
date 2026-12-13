/**
 * Reminders (Duncit's CRM calendar): day, week, month, year and upcoming views with Prev / Today / Next; filters for
 * the lead type (every type, or general reminders without a lead) and status; reminders (editable) and every lead's
 * next follow-up date (read-only) coloured by urgency (overdue red, within a day amber, later green, done grey); a
 * month cell shows three and "+N more". An event opens a drawer: date, lead type, status, the lead, notes, and Open
 * lead / Mark done or pending / Edit / Delete.
 */
import {
  EventCalendar, EventDrawer, formatDateTime, notifyError, notifySuccess, SectionHeader, StatusChip, useApi, useConfirm, usePortal,
  type CalEvent, type PortalRecord, type Tone,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { str } from './api.ts';
import { Problem } from './common.tsx';
import { addReminder, calendarPath, changeReminder, deleteReminder, toggleReminder, type CalendarItem, type Reminder, type ReminderFilter } from './leads/detail/tabsApi.ts';
import { ReminderFormDialog } from './leads/reminders/ReminderForm.tsx';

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

/** A calendar answer as the calendar's events. */
export function toEvents(items: readonly CalendarItem[]): CalEvent[] {
  return items.map((i) => ({
    id: i.id,
    title: i.title,
    start: i.dueAt,
    done: i.status === 'done',
    subtitle: i.kind === 'followup' ? 'Lead follow-up' : i.leadName ?? 'General',
  }));
}

export const leadPath = (org: string, lead: string) => `/o/${encodeURIComponent(org)}/leads/${encodeURIComponent(lead)}`;

export function Reminders({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const confirm = useConfirm();
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('all');
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [open, setOpen] = useState<CalendarItem | null>(null);
  const [editing, setEditing] = useState<Reminder | 'new' | null>(null);
  const leadField = definition.modules.find((m) => m.id === 'reminders')?.fields.find((f) => f.key === 'lead');
  const types = definition.modules.find((m) => m.id === 'leads')?.fields.find((f) => f.key === 'leadType')?.options ?? [];

  const filter: ReminderFilter | null = range ? { from: range.from, to: range.to, status, entityType: type } : null;
  const data = useApi<{ items: CalendarItem[] }>(filter ? calendarPath(org.slug, filter) : null);
  const items = useMemo(() => data.data?.items ?? [], [data.data]);
  const events = useMemo(() => toEvents(items), [items]);
  const onRange = useCallback((r: { from: Date; to: Date }) => setRange({ from: r.from.toISOString(), to: r.to.toISOString() }), []);
  const typeLabel = (t: string) => (t === 'general' ? 'General' : types.find((o) => o.value === t)?.label ?? t);

  const act = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      notifySuccess(done);
      setOpen(null);
      data.reload();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    }
  };

  const remove = async (r: Reminder) => {
    if (!(await confirm({ title: 'Delete reminder?', message: `"${r.title}" will be removed.`, confirmLabel: 'Delete', destructive: true }))) return;
    await act(() => deleteReminder(org.slug, r.id), 'Reminder deleted.');
  };

  const event = open ? events.find((e) => e.id === open.id) ?? null : null;

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Reminders and every lead's next follow-up, by day, week, month, year or what is coming up."
        actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>Add reminder</Button>}
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField select size="small" label="Type" value={type} onChange={(e) => setType(e.target.value)} sx={{ minWidth: 180 }}>
          <MenuItem value="all">All types</MenuItem>
          {types.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          <MenuItem value="general">General</MenuItem>
        </TextField>
        <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 160 }}>
          <MenuItem value="all">All</MenuItem>
          <MenuItem value="pending">Pending</MenuItem>
          <MenuItem value="done">Done</MenuItem>
        </TextField>
      </Stack>
      {data.error && !data.data && <Problem error={data.error} retry={data.reload} />}
      <EventCalendar events={events} onRangeChange={onRange} loading={data.loading} onEventClick={(e) => setOpen(items.find((i) => i.id === e.id) ?? null)} />
      <EventDrawer
        event={event}
        onClose={() => setOpen(null)}
        actions={open && (
          <>
            {open.lead && <Button component={RouterLink} to={leadPath(org.slug, open.lead)} variant="outlined" color="inherit">Open lead</Button>}
            {open.kind === 'reminder' && (
              <>
                <Button variant="outlined" color="inherit" onClick={() => void act(() => toggleReminder(org.slug, open.id), open.status === 'done' ? 'Marked pending.' : 'Marked done.')}>
                  {open.status === 'done' ? 'Mark pending' : 'Mark done'}
                </Button>
                <Button variant="outlined" color="inherit" onClick={() => { setEditing(open); setOpen(null); }}>Edit</Button>
                <Button variant="outlined" color="error" onClick={() => void remove(open)}>Delete</Button>
              </>
            )}
          </>
        )}
      >
        {open && (
          <Stack spacing={1}>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              <StatusChip label={typeLabel(open.entityType)} />
              <StatusChip label={open.status === 'done' ? 'Done' : 'Pending'} tone={open.status === 'done' ? 'neutral' : 'info'} />
              {open.kind === 'followup' && <StatusChip label="Follow-up date (read-only)" tone="info" />}
            </Stack>
            {open.lead && (
              <Typography variant="body2">From <Link component={RouterLink} to={leadPath(org.slug, open.lead)}>{open.leadName || 'a lead'}</Link></Typography>
            )}
            {open.kind === 'reminder' && open.notes && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{open.notes}</Typography>}
            {open.kind === 'reminder' && open.assignedTo && <Typography variant="caption" color="text.secondary">For {open.assignedTo}</Typography>}
            <Typography variant="caption" color="text.secondary">Due {formatDateTime(open.dueAt)}</Typography>
          </Stack>
        )}
      </EventDrawer>
      {editing && (
        <ReminderFormDialog
          title={editing === 'new' ? 'Add reminder' : 'Edit reminder'}
          initial={editing === 'new' ? undefined : editing}
          leadField={editing === 'new' ? leadField : undefined}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            if (editing === 'new') await addReminder(org.slug, input);
            else await changeReminder(org.slug, editing.id, input);
            notifySuccess(editing === 'new' ? 'Reminder added.' : 'Reminder saved.');
            setEditing(null);
            data.reload();
          }}
        />
      )}
    </Stack>
  );
}
