/**
 * The lead page's Campaigns tab (the broadcasts the lead was in: a summary, then each campaign with its message
 * events) and Reminders tab (the lead's reminders, due first).
 */
import { Card, Empty, formatDateTime, Loading, notifyError, notifySuccess, Problem, Stat, StatusChip, useApi, useConfirm, usePortal, type Tone } from '@dashapp/platform-ui';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ReminderFormDialog } from '../reminders/ReminderForm.tsx';
import { campaignsPath, type CampaignEvent, type Campaigns } from './api.ts';
import { addReminder, changeReminder, deleteReminder, remindersPath, toggleReminder, type Reminder } from './tabsApi.ts';

const EVENT: Record<CampaignEvent['event'], { label: string; tone: Tone }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  sent: { label: 'Sent', tone: 'info' },
  delivered: { label: 'Delivered', tone: 'good' },
  opened: { label: 'Opened', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
};

export function CampaignsTab({ leadId }: Readonly<{ leadId: string }>) {
  const { org } = usePortal();
  const data = useApi<Campaigns>(campaignsPath(org.slug, leadId));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const c = data.data!;
  if (c.items.length === 0) return <Empty>This lead has not been part of a broadcast yet.</Empty>;
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, 1fr)' }, gap: 1.5 }}>
        <Stat label="Campaigns" value={c.summary.campaigns} />
        <Stat label="Sent" value={c.summary.sent} />
        <Stat label="Delivered" value={c.summary.delivered} />
        <Stat label="Opened" value={c.summary.opened} />
        <Stat label="Failed" value={c.summary.failed} />
      </Box>
      {c.items.map((camp) => (
        <Card key={camp.id} title={camp.name} action={camp.status ? <StatusChip label={camp.status} /> : undefined}>
          <Stack spacing={0.75}>
            {camp.deleted && <Typography variant="caption" color="text.secondary">This broadcast was deleted.</Typography>}
            {camp.events.map((e) => (
              <Stack key={e.id} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <StatusChip label={EVENT[e.event].label} tone={EVENT[e.event].tone} />
                <Typography variant="body2">{e.subject || e.recipient || e.channel}</Typography>
                <Typography variant="caption" color="text.secondary">{e.channel ? `${e.channel} · ` : ''}{formatDateTime(e.at)}</Typography>
                {e.error && <Typography variant="caption" color="error">{e.error}</Typography>}
              </Stack>
            ))}
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}

const DAY = 86_400_000;

/** Overdue (red), due within a day (amber) or later (green); done reminders are neutral. */
export function reminderUrgency(r: Pick<Reminder, 'status' | 'dueAt'>, now = Date.now()): { label: string; tone: Tone } {
  if (r.status === 'done') return { label: 'Done', tone: 'neutral' };
  const due = Date.parse(r.dueAt);
  if (Number.isNaN(due)) return { label: 'No date', tone: 'neutral' };
  if (due < now) return { label: 'Overdue', tone: 'bad' };
  if (due - now <= DAY) return { label: 'Due soon', tone: 'warn' };
  return { label: 'Upcoming', tone: 'good' };
}

export function RemindersTab({ leadId }: Readonly<{ leadId: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const list = useApi<{ items: Reminder[] }>(remindersPath(org.slug, { lead: leadId }));
  const [editing, setEditing] = useState<Reminder | 'new' | null>(null);

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      notifySuccess(done);
      list.reload();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    }
  };
  const remove = async (r: Reminder) => {
    if (!(await confirm({ title: 'Delete reminder?', message: `"${r.title}" will be removed.`, confirmLabel: 'Delete', destructive: true }))) return;
    await run(() => deleteReminder(org.slug, r.id), 'Reminder deleted.');
  };

  if (list.loading && !list.data) return <Loading />;
  if (list.error && !list.data) return <Problem error={list.error} retry={list.reload} />;
  const items = list.data!.items;
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>Reminders for this lead, due first.</Typography>
        <Button variant="contained" color="inherit" onClick={() => setEditing('new')}>Add reminder</Button>
      </Stack>
      {items.length === 0 && <Empty>No reminders for this lead yet.</Empty>}
      {items.map((r) => {
        const u = reminderUrgency(r);
        const done = r.status === 'done';
        return (
          <Card key={r.id}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
              <Checkbox
                checked={done}
                onChange={() => void run(() => toggleReminder(org.slug, r.id), done ? 'Marked pending.' : 'Marked done.')}
                slotProps={{ input: { 'aria-label': done ? `Mark "${r.title}" pending` : `Mark "${r.title}" done` } }}
              />
              <Stack sx={{ flexGrow: 1, minWidth: 0 }} spacing={0.25}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography variant="subtitle2" sx={{ textDecoration: done ? 'line-through' : 'none', color: done ? 'text.secondary' : 'text.primary' }}>{r.title}</Typography>
                  <StatusChip label={u.label} tone={u.tone} />
                </Stack>
                <Typography variant="caption" color="text.secondary">{r.dueAt ? formatDateTime(r.dueAt) : ''}{r.assignedTo ? ` · ${r.assignedTo}` : ''}</Typography>
                {r.notes && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{r.notes}</Typography>}
              </Stack>
              <Tooltip title="Edit"><IconButton aria-label={`Edit "${r.title}"`} onClick={() => setEditing(r)}><EditOutlined fontSize="small" /></IconButton></Tooltip>
              <Tooltip title="Delete"><IconButton aria-label={`Delete "${r.title}"`} onClick={() => void remove(r)}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
            </Stack>
          </Card>
        );
      })}
      {editing && (
        <ReminderFormDialog
          title={editing === 'new' ? 'Add reminder' : 'Edit reminder'}
          initial={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            if (editing === 'new') await addReminder(org.slug, { ...input, lead: leadId });
            else await changeReminder(org.slug, editing.id, input);
            notifySuccess(editing === 'new' ? 'Reminder added.' : 'Reminder saved.');
            setEditing(null);
            list.reload();
          }}
        />
      )}
    </Stack>
  );
}
