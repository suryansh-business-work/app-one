/** The planner's dialogs: changing many posts, stopping publishing, the settings, and ideas from the AI. */
import { FormDialog, notifySuccess, notifyWarning, RepeatingRows, useChoices, usePortal } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord } from '../api.ts';
import { useRun } from '../common.tsx';
import { bulkPosts, findIdeas, savePlanner, setGuard, type BulkInput, type Idea, type Planner, type Slot, type TagGroup } from './api.ts';
import { bulkText, entries, WEEKDAYS } from './rules.ts';

type Close = Readonly<{ onClose: () => void; onDone: () => void }>;
const two = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } } as const;
const shrink = { inputLabel: { shrink: true } };

/** Planning, moving or labelling many posts at once. */
export function BulkDialog({ action, ids, labels, onClose, onDone }: Close & Readonly<{ action: 'schedule' | 'shift' | 'labels'; ids: string[]; labels: string[] }>) {
  const { org } = usePortal();
  const [at, setAt] = useState('');
  const [gap, setGap] = useState('24');
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('days');
  const [add, setAdd] = useState<string[]>([]);
  const [remove, setRemove] = useState<string[]>([]);
  const posts = `${ids.length} ${ids.length === 1 ? 'post' : 'posts'}`;
  const kinds: Record<typeof action, { title: string; ready: boolean; input: () => Partial<BulkInput> }> = {
    schedule: { title: `Plan ${posts}`, ready: at !== '' && gap !== '', input: () => ({ at: new Date(at).toISOString(), gap_hours: Number(gap) }) },
    shift: { title: `Move ${posts}`, ready: amount !== '' && Number(amount) !== 0, input: () => ({ amount: Math.trunc(Number(amount)), unit }) },
    labels: { title: `Label ${posts}`, ready: add.length + remove.length > 0, input: () => ({ add, remove }) },
  };
  const kind = kinds[action];
  const tags = (label: string, value: string[], onChange: (v: string[]) => void) => (
    <Autocomplete<string, true, false, true> multiple freeSolo options={labels} value={value} onChange={(_, v) => onChange(v)} renderInput={(p) => <TextField {...p} label={label} helperText="Pick one, or type one and press Enter." />} />
  );
  return (
    <FormDialog
      title={kind.title}
      submitLabel="Change them"
      disabled={!kind.ready}
      onClose={onClose}
      onSubmit={async () => {
        const r = await bulkPosts(org.slug, { ids, action, ...kind.input() });
        (r.failed > 0 ? notifyWarning : notifySuccess)(bulkText(r, 'changed'));
        onDone();
      }}
    >
      {action === 'schedule' && (
        <Box sx={two}>
          <TextField label="First one goes out" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} slotProps={shrink} />
          <TextField label="Hours between two posts" type="number" value={gap} onChange={(e) => setGap(e.target.value)} helperText="0 sends them all at once." />
        </Box>
      )}
      {action === 'shift' && (
        <Box sx={two}>
          <TextField label="How far" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} helperText="Below zero moves them earlier." />
          <TextField select label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)}>
            {['days', 'hours', 'minutes'].map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
          </TextField>
        </Box>
      )}
      {action === 'labels' && <>{tags('Add labels', add, setAdd)}{tags('Take labels off', remove, setRemove)}</>}
    </FormDialog>
  );
}

export function StopDialog({ onClose, onDone }: Close) {
  const { org } = usePortal();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Stop all publishing?"
      description="Nothing goes to any network until somebody starts it again. Planned posts wait."
      submitLabel="Stop publishing"
      danger
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        await setGuard(org.slug, true, reason);
        onDone();
      }}
    >
      <TextField label="Why" value={reason} onChange={(e) => setReason(e.target.value)} error={Boolean(errors.reason)} helperText={errors.reason ?? 'The team sees this.'} />
    </FormDialog>
  );
}

type GroupRow = { name: string; tags: string };

export function SettingsDialog({ planner, onClose, onDone }: Close & Readonly<{ planner: Planner }>) {
  const { org } = usePortal();
  const s = planner.settings;
  const [approval, setApproval] = useState(s.approvalRequired);
  const [voice, setVoice] = useState(s.voice);
  const [minScore, setMinScore] = useState(String(s.minScore));
  const [parameters, setParameters] = useState(s.parameters.join('\n'));
  const [labels, setLabels] = useState(s.labels.join('\n'));
  const [goals, setGoals] = useState<Record<string, string>>(Object.fromEntries(Object.entries(s.goals).map(([n, g]) => [n, String(g)])));
  const [times, setTimes] = useState<Slot[]>(s.times);
  const [groups, setGroups] = useState<GroupRow[]>(s.hashtagGroups.map((g) => ({ name: g.name, tags: g.tags.join(', ') })));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <FormDialog
      title="Planner settings"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        await savePlanner(org.slug, {
          ...s, approvalRequired: approval, voice, minScore: Math.trunc(Number(minScore)), parameters: lines(parameters), labels: entries(labels), times,
          goals: Object.fromEntries(Object.entries(goals).flatMap(([n, g]) => (g === '' ? [] : [[n, Math.trunc(Number(g))]]))),
          hashtagGroups: groups.map<TagGroup>((g) => ({ name: g.name, tags: entries(g.tags.replaceAll('#', ' ').replaceAll(' ', ',')) })),
        });
        onDone();
      }}
    >
      <FormControlLabel control={<Switch checked={approval} onChange={(e) => setApproval(e.target.checked)} />} label="Members send posts for approval; only owners and admins publish" />
      <TextField label="How your captions sound" value={voice} onChange={(e) => setVoice(e.target.value)} error={Boolean(errors.voice)} helperText={errors.voice ?? 'The AI writes like this: friendly, short, no slang.'} multiline />
      <TextField label="What the AI checks" value={parameters} onChange={(e) => setParameters(e.target.value)} error={Boolean(errors.parameters)} helperText={errors.parameters ?? 'One a line.'} multiline minRows={3} />
      <TextField label="Lowest good score" type="number" value={minScore} onChange={(e) => setMinScore(e.target.value)} error={Boolean(errors.minScore)} helperText={errors.minScore ?? 'From 0 to 100. Posts below it are marked.'} />
      <TextField label="Labels" value={labels} onChange={(e) => setLabels(e.target.value)} error={Boolean(errors.labels)} helperText={errors.labels ?? 'One a line. People can still type others.'} multiline />
      <Typography variant="h3" component="h3">Posts a week</Typography>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' } }}>
        {planner.rules.map((r) => <TextField key={r.id} label={r.name} type="number" value={goals[r.id] ?? ''} onChange={(e) => setGoals({ ...goals, [r.id]: e.target.value })} error={Boolean(errors.goals)} />)}
      </Box>
      {errors.goals && <Typography variant="body2" color="error">{errors.goals}</Typography>}
      <RepeatingRows<Slot>
        label="Posting times"
        prefix="times"
        rows={times}
        onChange={setTimes}
        newRow={() => ({ weekday: 1, time: '10:00', network: '' })}
        addLabel="Add a time"
        max={70}
        error={errors.times}
        renderRow={(t, { set, index }) => (
          <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
            <TextField select label={`Day ${index + 1}`} value={t.weekday} onChange={(e) => set('weekday', Number(e.target.value))}>
              {WEEKDAYS.map((d, i) => <MenuItem key={d} value={i + 1}>{d}</MenuItem>)}
            </TextField>
            <TextField label={`Time ${index + 1}`} type="time" value={t.time} onChange={(e) => set('time', e.target.value)} slotProps={shrink} />
            <TextField select label={`Network ${index + 1}`} value={t.network} onChange={(e) => set('network', e.target.value)} slotProps={{ select: { displayEmpty: true }, ...shrink }}>
              <MenuItem value="">Every network</MenuItem>
              {planner.rules.map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
            </TextField>
          </Box>
        )}
      />
      <RepeatingRows<GroupRow>
        label="Hashtag groups"
        prefix="hashtagGroups"
        rows={groups}
        onChange={setGroups}
        newRow={() => ({ name: '', tags: '' })}
        addLabel="Add a group"
        error={errors.hashtagGroups}
        renderRow={(g, { set, index }) => (
          <Box sx={two}>
            <TextField label={`Group name ${index + 1}`} value={g.name} onChange={(e) => set('name', e.target.value)} />
            <TextField label={`Hashtags ${index + 1}`} value={g.tags} onChange={(e) => set('tags', e.target.value)} />
          </Box>
        )}
      />
    </FormDialog>
  );
}

/** Ideas from the AI: keep one as content for later, or write the post right away. */
export function IdeasDialog({ onClose, onWrite }: Readonly<{ onClose: () => void; onWrite: (idea: Idea) => void }>) {
  const { org } = usePortal();
  const format = useChoices('content', 'format');
  const channel = useChoices('content', 'channel');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState('5');
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [kept, setKept] = useState<string[]>([]);
  const [busy, run] = useRun();
  const keep = (i: Idea) => run(async () => {
    await createRecord(org.slug, 'content', { title: i.title, brief: i.brief, status: 'idea', channel: i.channel || channel.initial('website'), format: format.initial('social-post') });
    setKept((k) => [...k, i.title]);
  }, 'Kept under Content.');
  return (
    <FormDialog
      title="Ideas from the AI"
      description="Say what you want to talk about. Ideas you already planned are left out."
      submitLabel={ideas ? 'Find others' : 'Find ideas'}
      busyLabel="Thinking…"
      maxWidth="md"
      disabled={topic.trim() === ''}
      onClose={onClose}
      onSubmit={async () => setIdeas((await findIdeas(org.slug, topic, Math.trunc(Number(count)))).ideas)}
    >
      <TextField label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} multiline />
      <TextField select label="How many" value={count} onChange={(e) => setCount(e.target.value)} sx={{ maxWidth: 160 }}>
        {['3', '5', '10'].map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
      </TextField>
      {ideas?.length === 0 && <Typography variant="body2">The AI found nothing new. Try another topic.</Typography>}
      {ideas?.map((i) => (
        <Paper key={i.title} variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1}>
            <Typography variant="h3" component="h3">{i.title}</Typography>
            <Typography variant="body2">{i.brief}</Typography>
            {i.channel && <Typography variant="body2" color="text.secondary">For {channel.label(i.channel)}</Typography>}
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Button onClick={() => onWrite(i)} aria-label={`Write the post: ${i.title}`}>Write the post</Button>
              <Button disabled={busy || kept.includes(i.title)} onClick={() => void keep(i)} aria-label={`${kept.includes(i.title) ? 'Kept' : 'Keep for later'}: ${i.title}`}>{kept.includes(i.title) ? 'Kept' : 'Keep for later'}</Button>
            </Box>
          </Stack>
        </Paper>
      ))}
    </FormDialog>
  );
}
