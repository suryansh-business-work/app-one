/** The publishing calendar: posts, content, campaigns and app messages by day, and moving a post to another time. */
import { canManage, check, formatDateTime, FormDialog, MonthCalendar, SectionHeader, useApi, usePortal, type CalendarEvent } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { calendarPath, movePost, submitPost, type CalendarAnswer, type CalendarItem } from './api.ts';
import { addDays, Empty, Loading, networkName, Problem, Status, today } from './common.tsx';
import { moveSchema } from './schemas.ts';

const TONE: Record<CalendarItem['module'], CalendarEvent['tone']> = { posts: 'accent', content: 'violet', campaigns: 'success', notifications: 'muted' };

export function monthRange(month: string): [string, string] {
  const first = `${month}-01`;
  const next = addDays(`${month}-28`, 4).slice(0, 7);
  return [first, addDays(`${next}-01`, -1)];
}

export function Calendar({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [from, to] = monthRange(month);
  const cal = useApi<CalendarAnswer>(calendarPath(org.slug, from, to));
  const [moving, setMoving] = useState<CalendarItem | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const manager = canManage(session, org);

  if (cal.loading && !cal.data) return <Loading />;
  if (cal.error && !cal.data) return <Problem error={cal.error} retry={cal.reload} />;
  const items = cal.data?.items ?? [];
  const events: CalendarEvent[] = items.map((i) => ({
    id: `${i.module}:${i.id}`,
    from: i.day,
    to: i.endDay ?? i.day,
    title: `${i.module === 'posts' ? `${networkName(i.network)} · ` : ''}${i.title ?? 'Untitled'}`,
    tone: i.status === 'failed' ? 'warning' : TONE[i.module],
  }));
  const posts = items.filter((i) => i.module === 'posts');

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Posts, content, campaigns and app messages, by day. Move a draft or a scheduled post to another time." />
      {cal.data?.connectedAccounts === 0 && (
        <Alert severity="info">No social account is connected yet. Add one under Social accounts so scheduled posts can go out.</Alert>
      )}
      {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <MonthCalendar month={month} onMonth={setMonth} events={events} />
      </Paper>
      {items.length === 0 && <Empty>Nothing planned or posted this month yet.</Empty>}
      {posts.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h3" component="h2" gutterBottom>Posts this month</Typography>
          <Stack spacing={1} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {posts.map((p) => (
              <Stack component="li" key={p.id} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2" sx={{ minWidth: 150 }}>{p.at ? formatDateTime(p.at) : p.day}</Typography>
                <Typography variant="body2" sx={{ flex: 1 }}>{networkName(p.network)} · {p.title ?? 'Untitled'}</Typography>
                <Status value={p.status} />
                {p.status === 'draft' && (
                  <Button size="small" onClick={() => submitPost(org.slug, p.id).then(cal.reload, (e: Error) => setProblem(e.message))}>Send for approval</Button>
                )}
                {p.movable && (p.status !== 'scheduled' || manager) && (
                  <Button size="small" onClick={() => setMoving(p)} aria-label={`Move ${p.title ?? 'post'}`}>Move</Button>
                )}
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
  const [how, setHow] = useState<'time' | 'shift'>('time');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('days');
  const [errors, setErrors] = useState<Record<string, string>>({});

  return (
    <FormDialog
      title="Move post"
      description={`${post.title ?? 'Untitled'}${post.at ? `, now ${formatDateTime(post.at)}` : ''}.`}
      submitLabel="Move"
      busyLabel="Moving…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const input = how === 'time' ? { how, to } : { how, amount: amount.trim() === '' ? Number.NaN : Number(amount), unit };
        const checked = check(moveSchema, input);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const v = checked.value;
        await movePost(org.slug, post.id, v.how === 'time' ? { to: new Date(v.to).toISOString() } : { amount: v.amount, unit: v.unit });
        onDone();
      }}
    >
      <ToggleButtonGroup exclusive size="small" value={how} onChange={(_, v: 'time' | 'shift' | null) => v && setHow(v)} aria-label="How to move">
        <ToggleButton value="time">New time</ToggleButton>
        <ToggleButton value="shift">Shift by</ToggleButton>
      </ToggleButtonGroup>
      {how === 'time' ? (
        <TextField label="New time" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} error={Boolean(errors.to)} helperText={errors.to} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }} />
      ) : (
        <Stack direction="row" spacing={1}>
          <TextField label="Amount" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} error={Boolean(errors.amount)} helperText={errors.amount ?? 'Negative moves it earlier.'} size="small" />
          <TextField select label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} size="small" sx={{ minWidth: 120 }}>
            <MenuItem value="days">Days</MenuItem>
            <MenuItem value="hours">Hours</MenuItem>
            <MenuItem value="minutes">Minutes</MenuItem>
          </TextField>
        </Stack>
      )}
    </FormDialog>
  );
}
