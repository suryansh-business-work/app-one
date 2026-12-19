/** The publishing calendar by day, week or month: posts, content, campaigns and app messages, and moving a post. */
import {
  canManage, EventCalendar, formatDateTime, FormDateTime, FormDialog, FormNumber, FormRadio, FormSelect, SectionHeader, sectionPath, useApi, usePortal, useSchemaForm, type CalEvent,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { calendarPath, movePost, submitPost, type CalendarAnswer, type CalendarItem } from './api.ts';
import { addDays, choices, Empty, instant, Loading, networkName, Problem, Status, today, useRun } from './common.tsx';
import { moveSchema } from './schemas.ts';

const KINDS: Record<CalendarItem['module'], string> = { posts: 'Social posts', content: 'Content', campaigns: 'Campaigns', notifications: 'App messages' };

/** The weeks around a month, so the days at its edges are filled too. */
export function monthRange(month: string): [string, string] {
  const next = addDays(`${month}-28`, 4).slice(0, 7);
  return [addDays(`${month}-01`, -7), addDays(`${next}-01`, 7)];
}

/** A campaign of several days is there on each of them, within the days on screen. */
export function eventsOf(items: CalendarItem[], from: string, to: string): CalEvent[] {
  return items.flatMap((i) => {
    const base = { title: `${i.module === 'posts' ? `${networkName(i.network)} · ` : ''}${i.title ?? 'Untitled'}`, subtitle: KINDS[i.module], done: ['published', 'completed', 'sent', 'ended'].includes(i.status ?? '') };
    const id = `${i.module}:${i.id}`;
    if (!i.endDay || i.endDay === i.day) return [{ ...base, id, start: i.at ?? i.day }];
    const days: CalEvent[] = [];
    for (let d = i.day > from ? i.day : from; d <= i.endDay && d <= to; d = addDays(d, 1)) days.push({ ...base, id: `${id}:${d}`, start: d });
    return days;
  });
}

export function Calendar({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const [[from, to], setRange] = useState(monthRange(today().slice(0, 7)));
  const cal = useApi<CalendarAnswer>(calendarPath(org.slug, from, to));
  const [filter, setFilter] = useState({ kind: '', network: '', label: '' });
  const [moving, setMoving] = useState<CalendarItem | null>(null);
  const [busy, run] = useRun();
  const manager = canManage(session, org);

  if (cal.loading && !cal.data) return <Loading />;
  if (cal.error && !cal.data) return <Problem error={cal.error} retry={cal.reload} />;
  const all = cal.data?.items ?? [];
  const networks = [...new Set(all.flatMap((i) => (i.network && i.module === 'posts' ? [i.network] : [])))].sort();
  const labels = [...new Set(all.flatMap((i) => i.labels ?? []))].sort();
  const items = all.filter((i) => (!filter.kind || i.module === filter.kind) && (!filter.network || i.network === filter.network) && (!filter.label || Boolean(i.labels?.includes(filter.label))));
  const posts = items.filter((i) => i.module === 'posts');
  const canMove = (i: CalendarItem) => i.movable && (i.status !== 'scheduled' || manager);
  const itemOf = (e: CalEvent) => {
    const [module, id] = e.id.split(':');
    return items.find((i) => i.module === module && i.id === id)!;
  };
  const change = async (work: () => Promise<unknown>, done: string) => {
    await run(work, done);
    cal.reload();
  };
  const dayOf = (e: DragEvent) => (e.target as Element).closest('[data-day]')?.getAttribute('data-day');
  const drop = (e: DragEvent) => {
    const day = dayOf(e);
    const id = e.dataTransfer.getData('text/plain');
    if (!day || !posts.some((p) => p.id === id)) return;
    e.preventDefault();
    void change(() => movePost(org.slug, id, { day }), 'Post moved.');
  };
  const pick = (label: string, key: keyof typeof filter, none: string, options: Array<[string, string]>) => (
    <TextField select label={label} value={options.some(([v]) => v === filter[key]) ? filter[key] : ''} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })} sx={{ minWidth: 160 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      <MenuItem value="">{none}</MenuItem>
      {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
  const buttons = (p: CalendarItem) => (
    <>
      <Button component={Link} to={`${sectionPath(org.slug, 'posts')}?post=${encodeURIComponent(p.id)}`} aria-label={`Open ${p.title ?? 'post'}`}>Open</Button>
      {p.status === 'draft' && <Button disabled={busy} onClick={() => void change(() => submitPost(org.slug, p.id), 'Sent for approval.')}>Send for approval</Button>}
      {canMove(p) && <Button onClick={() => setMoving(p)} aria-label={`Move ${p.title ?? 'post'}`}>Move</Button>}
    </>
  );

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Posts, content, campaigns and app messages, by day. Drag a post from the list onto a day, or press Move."
        actions={<Button variant="contained" component={Link} to={`${sectionPath(org.slug, 'posts')}?write=`}>New post</Button>}
      />
      {cal.data?.connectedAccounts === 0 && (
        <Alert severity="info">No social account is connected yet. Add one under Social accounts so scheduled posts can go out.</Alert>
      )}
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        {pick('Show', 'kind', 'Everything', Object.entries(KINDS))}
        {pick('Network', 'network', 'Every network', networks.map((n) => [n, networkName(n)]))}
        {labels.length > 0 && pick('Label', 'label', 'Every label', labels.map((l) => [l, l]))}
      </Box>
      <Box onDragOver={(e) => { if (dayOf(e)) e.preventDefault(); }} onDrop={drop}>
        <EventCalendar
          events={eventsOf(items, from, to)}
          views={['day', 'week', 'month']}
          loading={cal.loading}
          onRangeChange={(shown) => {
            // The middle of what is on screen says which month to load.
            const month = today(new Date((shown.from.getTime() + shown.to.getTime()) / 2)).slice(0, 7);
            setRange((now) => {
              const next = monthRange(month);
              return next[0] === now[0] ? now : next;
            });
          }}
          renderDetails={(e) => <div><Status value={itemOf(e).status} /></div>}
          renderActions={(e) => itemOf(e).module === 'posts' && buttons(itemOf(e))}
        />
      </Box>
      {items.length === 0 && <Empty>Nothing planned or posted in these weeks yet.</Empty>}
      {posts.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h3" component="h2" gutterBottom>Posts in these weeks</Typography>
          <Stack spacing={1} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {posts.map((p) => (
              <Stack
                component="li"
                key={p.id}
                direction="row"
                draggable={canMove(p)}
                onDragStart={(e) => e.dataTransfer.setData('text/plain', p.id)}
                sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap', cursor: canMove(p) ? 'grab' : undefined }}
              >
                <Typography variant="body2" sx={{ minWidth: 150 }}>{p.at ? formatDateTime(p.at) : p.day}</Typography>
                <Typography variant="body2" sx={{ flex: '1 1 200px' }}>{networkName(p.network)} · {p.title ?? 'Untitled'}</Typography>
                <Status value={p.status} />
                {buttons(p)}
              </Stack>
            ))}
          </Stack>
        </Paper>
      )}
      {moving && (
        <MoveDialog
          post={moving}
          onClose={() => setMoving(null)}
          onDone={() => {
            setMoving(null);
            cal.reload();
          }}
        />
      )}
    </Stack>
  );
}

export function MoveDialog({ post, onClose, onDone }: Readonly<{ post: CalendarItem; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(moveSchema, {
    defaultValues: { how: 'time', to: '', amount: '1', unit: 'days' },
    onSubmit: async ({ how, to, amount, unit }) => {
      await movePost(org.slug, post.id, how === 'time' ? { to: instant(to) } : { amount, unit });
      onDone();
    },
  });
  return (
    <FormDialog title="Move post" description={`${post.title ?? 'Untitled'}${post.at ? `, now ${formatDateTime(post.at)}` : ''}.`} submitLabel="Move" busyLabel="Moving…" onClose={onClose} form={form}>
      <FormRadio name="how" label="How to move" row options={[{ value: 'time', label: 'New time' }, { value: 'shift', label: 'Shift by' }]} />
      {form.watch('how') === 'time' ? <FormDateTime name="to" label="Day and time" /> : (
        <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: '1fr 1fr' }}>
          <FormNumber name="amount" label="Amount" hint="Negative moves it earlier." />
          <FormSelect name="unit" label="Unit" options={choices({ days: 'Days', hours: 'Hours', minutes: 'Minutes' })} />
        </Box>
      )}
    </FormDialog>
  );
}
