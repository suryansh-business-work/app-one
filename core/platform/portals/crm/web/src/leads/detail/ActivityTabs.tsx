/**
 * The lead page's Campaigns tab (the CRM's broadcasts and the Marketing portal's campaigns the lead was in: a summary
 * with opens, clicks, unsubscribes, conversions, revenue and the last one, a channel filter, then each campaign with
 * its outcome and message events, ten a page) and Reminders tab (the lead's reminders, due first).
 */
import { Card, Empty, formatDateTime, formatMoney, Loading, notifyError, notifySuccess, Problem, Stat, StatusChip, useApi, useConfirm, usePortal, type Tone } from '@dashapp/platform-ui';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import TablePagination from '@mui/material/TablePagination';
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
  clicked: { label: 'Clicked', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
};

/** "12% of sent" (none when nothing was sent, or the count is not tracked). */
export function ofSent(count: number | null | undefined, sent: number): string | undefined {
  if (count == null || sent <= 0) return undefined;
  return `${Math.round((count / sent) * 100)}% of sent`;
}

/** " · opened 3 times, clicked 2 times" where that is counted. */
export function times(e: Pick<CampaignEvent, 'opens' | 'clicks'>): string {
  const said = ([['opened', e.opens], ['clicked', e.clicks]] as const)
    .flatMap(([what, n]) => (n ? [`${what} ${n === 1 ? 'once' : `${n} times`}`] : []));
  return said.length ? ` · ${said.join(', ')}` : '';
}

const CHANNEL: Record<string, string> = { email: 'Email', whatsapp: 'WhatsApp', sms: 'SMS' };
export const channelLabel = (c: string) => CHANNEL[c.toLowerCase()] ?? c.charAt(0).toUpperCase() + c.slice(1);

const PAGE_SIZE = 10;

export function CampaignsTab({ leadId }: Readonly<{ leadId: string }>) {
  const { org } = usePortal();
  const [channel, setChannel] = useState('');
  const [page, setPage] = useState(0);
  const data = useApi<Campaigns>(campaignsPath(org.slug, leadId, { channel, page: page + 1, pageSize: PAGE_SIZE }));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const c = data.data!;
  const s = c.summary;
  if (s.campaigns === 0 || (!channel && page === 0 && c.items.length === 0)) return <Empty>No campaigns yet</Empty>;
  const pick = (next: string) => { setChannel(next); setPage(0); };
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)', lg: 'repeat(7, 1fr)' }, gap: 1.5 }}>
        <Stat label="Campaigns" value={s.campaigns} hint={`${s.sent} sent`} />
        <Stat label="Opened" value={s.opened} hint={ofSent(s.opened, s.sent)} />
        <Stat label="Clicked" value={s.clicked ?? '—'} hint={s.clicked == null ? 'Not tracked' : ofSent(s.clicked, s.sent)} />
        <Stat label="Unsubscribed" value={s.unsubscribed ?? 0} />
        <Stat label="Conversions" value={s.conversions ?? 0} />
        <Stat label="Revenue" value={formatMoney(s.revenue ?? 0)} />
        <Stat label="Last campaign" value={s.lastAt ? formatDateTime(s.lastAt) : '—'} />
      </Box>
      {(s.byChannel ?? []).length > 0 && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }} role="group" aria-label="Channel">
          <Chip label={`All (${s.campaigns})`} color={channel === '' ? 'primary' : 'default'} variant={channel === '' ? 'filled' : 'outlined'} onClick={() => pick('')} />
          {s.byChannel!.map((b) => (
            <Chip key={b.channel} label={`${channelLabel(b.channel)} (${b.count})`} color={channel === b.channel ? 'primary' : 'default'} variant={channel === b.channel ? 'filled' : 'outlined'} onClick={() => pick(b.channel)} />
          ))}
        </Stack>
      )}
      {c.items.length === 0 && <Empty>No campaigns on this channel</Empty>}
      {c.items.map((camp) => (
        <Card key={camp.id} title={camp.name} action={camp.status ? <StatusChip label={camp.status} /> : undefined}>
          <Stack spacing={0.75}>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              {camp.channel && <StatusChip label={channelLabel(camp.channel)} />}
              {camp.source === 'marketing' && <StatusChip label="Marketing campaign" tone="info" />}
              {camp.outcome === 'replied' && <StatusChip label="Replied" tone="good" />}
              {camp.outcome === 'opted-out' && <StatusChip label="Unsubscribed" tone="bad" />}
              {camp.converted && <StatusChip label="Converted" tone="good" />}
              {camp.lastAt && <Typography variant="caption" color="text.secondary">Last message {formatDateTime(camp.lastAt)}</Typography>}
            </Stack>
            {camp.deleted && <Typography variant="caption" color="text.secondary">This broadcast was deleted.</Typography>}
            {camp.events.map((e) => (
              <Stack key={e.id} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <StatusChip label={EVENT[e.event].label} tone={EVENT[e.event].tone} />
                <Typography variant="body2">{e.subject || e.recipient || e.channel}</Typography>
                <Typography variant="caption" color="text.secondary">{e.channel ? `${e.channel} · ` : ''}{formatDateTime(e.at)}{times(e)}</Typography>
                {e.error && <Typography variant="caption" color="error">{e.error}</Typography>}
              </Stack>
            ))}
          </Stack>
        </Card>
      ))}
      {(c.total ?? 0) > PAGE_SIZE && (
        <TablePagination component="div" count={c.total!} page={page} rowsPerPage={PAGE_SIZE} rowsPerPageOptions={[PAGE_SIZE]} onPageChange={(_, p) => setPage(p)} />
      )}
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
